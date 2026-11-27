import "server-only";
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from "node:crypto";
import { PublicKey } from "@solana/web3.js";

// ---------------------------------------------------------------------------------------
// Session secret. Set SESSION_SECRET (>= 32 chars) in production; otherwise a random secret
// is generated per process, which simply signs everyone out on restart.
// ---------------------------------------------------------------------------------------
const SECRET: Buffer = (() => {
  const env = process.env.SESSION_SECRET?.trim();
  if (env && env.length >= 32) return Buffer.from(env, "utf8");
  if (process.env.NODE_ENV === "production") console.warn("SESSION_SECRET missing or short; using a random per-process secret.");
  return randomBytes(32);
})();

const CHALLENGE_TTL_MS = 5 * 60_000;
const SESSION_TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 10_000;

export function jsonError(status: number, error: string, headers?: Record<string, string>) {
  return Response.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function parsePublicKey(value: unknown): PublicKey | null {
  if (typeof value !== "string" || value.length < 32 || value.length > 44) return null;
  try {
    return new PublicKey(value);
  } catch {
    return null;
  }
}

/** Reads a JSON body with a hard size limit. Returns null for oversized or malformed bodies. */
export async function readJson<T = Record<string, unknown>>(req: Request, maxBytes = 8192): Promise<T | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return null;
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------
// Rate limiting (fixed window, in memory; per server instance).
// ---------------------------------------------------------------------------------------
const buckets = new Map<string, { count: number; reset: number }>();

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("x-real-ip") ?? "local").slice(0, 64);
}

/** Returns a 429 response when `key` exceeded `limit` requests per `windowMs`, otherwise null. */
export function rateLimit(key: string, limit: number, windowMs: number): Response | null {
  const now = Date.now();
  if (buckets.size > MAX_ENTRIES) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return null;
  }
  b.count += 1;
  if (b.count <= limit) return null;
  const retry = Math.ceil((b.reset - now) / 1000);
  return jsonError(429, "Too many requests. Please wait a moment.", { "Retry-After": String(retry) });
}

// ---------------------------------------------------------------------------------------
// Wallet sign-in: one-time challenge, Ed25519 signature check, HMAC session token.
// ---------------------------------------------------------------------------------------
const challenges = new Map<string, { owner: string; message: string; expires: number }>();

export function createChallenge(owner: PublicKey) {
  const now = Date.now();
  if (challenges.size > MAX_ENTRIES) for (const [k, c] of challenges) if (c.expires <= now) challenges.delete(k);
  const nonce = randomBytes(16).toString("hex");
  const message = [
    "Leash: sign in to control your agents.",
    "",
    `Wallet: ${owner.toBase58()}`,
    `Nonce: ${nonce}`,
    `Issued: ${new Date(now).toISOString()}`,
    "",
    "This only proves you own this wallet. It is not a transaction and costs nothing.",
  ].join("\n");
  challenges.set(nonce, { owner: owner.toBase58(), message, expires: now + CHALLENGE_TTL_MS });
  return { nonce, message };
}

function ed25519Verify(publicKey: PublicKey, message: Buffer, signature: Buffer): boolean {
  if (signature.length !== 64) return false;
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), publicKey.toBuffer()]);
  const key = createPublicKey({ key: spki, format: "der", type: "spki" });
  return verifySignature(null, message, key, signature);
}

const b64url = (b: Buffer) => b.toString("base64url");
const sign = (payload: string) => createHmac("sha256", SECRET).update(payload).digest();

/** Consumes the challenge and returns a session token if the wallet signed it. */
export function verifyChallenge(owner: PublicKey, nonce: string, signatureB64: string) {
  const c = challenges.get(nonce);
  if (!c) return null;
  challenges.delete(nonce); // single use
  if (c.expires <= Date.now() || c.owner !== owner.toBase58()) return null;
  let signature: Buffer;
  try {
    signature = Buffer.from(signatureB64, "base64");
  } catch {
    return null;
  }
  if (!ed25519Verify(owner, Buffer.from(c.message, "utf8"), signature)) return null;
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = b64url(Buffer.from(JSON.stringify({ o: owner.toBase58(), e: expiresAt })));
  return { token: `${payload}.${b64url(sign(payload))}`, expiresAt };
}

/** Returns the wallet that owns a valid session token from the Authorization header. */
export function sessionOwner(req: Request): PublicKey | null {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const [payload, mac] = token.split(".");
  if (!payload || !mac || token.length > 400) return null;
  const expected = sign(payload);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const { o, e } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { o: string; e: number };
    if (typeof e !== "number" || e <= Date.now()) return null;
    return parsePublicKey(o);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------
// Anthropic budget: hard daily caps, globally and per wallet (UTC day, in memory).
// ---------------------------------------------------------------------------------------
const GLOBAL_AI_LIMIT = Math.max(0, Number(process.env.ANTHROPIC_DAILY_LIMIT ?? 200));
const OWNER_AI_LIMIT = Math.max(0, Number(process.env.ANTHROPIC_DAILY_LIMIT_PER_WALLET ?? 40));
const aiUsage = { day: "", total: 0, perOwner: new Map<string, number>() };

/** Reserves one AI call. Returns false once today's global or per-wallet cap is reached. */
export function consumeAiBudget(owner: PublicKey): boolean {
  const day = new Date().toISOString().slice(0, 10);
  if (aiUsage.day !== day) {
    aiUsage.day = day;
    aiUsage.total = 0;
    aiUsage.perOwner.clear();
  }
  const key = owner.toBase58();
  const mine = aiUsage.perOwner.get(key) ?? 0;
  if (aiUsage.total >= GLOBAL_AI_LIMIT || mine >= OWNER_AI_LIMIT) return false;
  aiUsage.total += 1;
  aiUsage.perOwner.set(key, mine + 1);
  return true;
}
