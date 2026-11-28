import "server-only";
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { db, dbEnabled, q, rpc } from "./supabase";

// ---------------------------------------------------------------------------------------
// Session secret. Set SESSION_SECRET (>= 32 chars) in production; otherwise a random secret
// is generated per process, which simply signs everyone out on restart. With several server
// instances (e.g. on Vercel) SESSION_SECRET is required, or a token works on one instance only.
// ---------------------------------------------------------------------------------------
const SECRET: Buffer = (() => {
  const env = process.env.SESSION_SECRET?.trim();
  if (env && env.length >= 32) return Buffer.from(env, "utf8");
  if (process.env.NODE_ENV === "production" || dbEnabled()) {
    console.warn("SESSION_SECRET missing or short; using a random per-process secret (sessions will not work across instances).");
  }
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
// Rate limiting (fixed window). Shared across server instances through Supabase when it is
// configured; otherwise, or if the database is unreachable, counted in this process.
// ---------------------------------------------------------------------------------------
const buckets = new Map<string, { count: number; reset: number }>();

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("x-real-ip") ?? "local").slice(0, 64);
}

/** Keys are hashed before they are stored, so no IP address or wallet is kept in the database. */
const hashKey = (key: string) => createHmac("sha256", SECRET).update(`rl:${key}`).digest("hex");

let lastDbWarning = 0;
function warnDb(what: string, err: unknown) {
  if (Date.now() - lastDbWarning < 60_000) return;
  lastDbWarning = Date.now();
  console.error(`storage unavailable (${what}), using in-memory fallback:`, err instanceof Error ? err.message : err);
}

function memoryHit(key: string, limit: number, windowMs: number): number | null {
  const now = Date.now();
  if (buckets.size > MAX_ENTRIES) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return null;
  }
  b.count += 1;
  return b.count <= limit ? null : b.reset - now;
}

/** Returns a 429 response when `key` exceeded `limit` requests per `windowMs`, otherwise null. */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<Response | null> {
  let retryMs: number | null;
  if (dbEnabled()) {
    try {
      const [row] = await rpc<{ allowed: boolean; retry_after_ms: number }[]>("leash_rate_limit", {
        p_key: hashKey(key), p_limit: limit, p_window_ms: windowMs,
      });
      retryMs = row?.allowed === false ? row.retry_after_ms : null;
    } catch (err) {
      warnDb("rate limit", err);
      retryMs = memoryHit(key, limit, windowMs);
    }
  } else {
    retryMs = memoryHit(key, limit, windowMs);
  }
  if (retryMs === null) return null;
  return jsonError(429, "Too many requests. Please wait a moment.", { "Retry-After": String(Math.max(1, Math.ceil(retryMs / 1000))) });
}

// ---------------------------------------------------------------------------------------
// Wallet sign-in: one-time challenge, Ed25519 signature check, HMAC-signed session token.
// With Supabase, challenges and sessions live in the database so any server instance can
// verify them (and sessions can be revoked); otherwise they live in this process.
// ---------------------------------------------------------------------------------------
const challenges = new Map<string, { owner: string; message: string; expires: number }>();
const sessionCache = new Map<string, { owner: string; checked: number }>();
const SESSION_CACHE_MS = 30_000;

export class StorageUnavailable extends Error {}

export async function createChallenge(owner: PublicKey) {
  const now = Date.now();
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
  const expires = now + CHALLENGE_TTL_MS;
  if (dbEnabled()) {
    try {
      await db("auth_challenges", {
        method: "POST", prefer: "return=minimal",
        body: { nonce, owner: owner.toBase58(), message, expires_at: new Date(expires).toISOString() },
      });
      if (Math.random() < 0.02) rpc("leash_cleanup", {}).catch(() => {});
    } catch (err) {
      console.error("challenge store failed", err);
      throw new StorageUnavailable();
    }
  } else {
    if (challenges.size > MAX_ENTRIES) for (const [k, c] of challenges) if (c.expires <= now) challenges.delete(k);
    challenges.set(nonce, { owner: owner.toBase58(), message, expires });
  }
  return { nonce, message };
}

/** Removes the challenge and returns it (single use). */
async function takeChallenge(nonce: string): Promise<{ owner: string; message: string; expires: number } | null> {
  if (!dbEnabled()) {
    const c = challenges.get(nonce) ?? null;
    challenges.delete(nonce);
    return c;
  }
  try {
    const rows = await db<{ owner: string; message: string; expires_at: string }[]>(
      `auth_challenges?nonce=eq.${q(nonce)}`, { method: "DELETE", prefer: "return=representation" });
    const row = rows[0];
    return row ? { owner: row.owner, message: row.message, expires: Date.parse(row.expires_at) } : null;
  } catch (err) {
    console.error("challenge lookup failed", err);
    throw new StorageUnavailable();
  }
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
export async function verifyChallenge(owner: PublicKey, nonce: string, signatureB64: string) {
  const c = await takeChallenge(nonce);
  if (!c) return null;
  if (c.expires <= Date.now() || c.owner !== owner.toBase58()) return null;
  const signature = Buffer.from(signatureB64, "base64");
  if (!ed25519Verify(owner, Buffer.from(c.message, "utf8"), signature)) return null;

  const expiresAt = Date.now() + SESSION_TTL_MS;
  const sid = randomBytes(16).toString("hex");
  if (dbEnabled()) {
    try {
      await db("sessions", {
        method: "POST", prefer: "return=minimal",
        body: { id: sid, owner: owner.toBase58(), expires_at: new Date(expiresAt).toISOString() },
      });
    } catch (err) {
      console.error("session store failed", err);
      throw new StorageUnavailable();
    }
  }
  const payload = b64url(Buffer.from(JSON.stringify({ o: owner.toBase58(), e: expiresAt, s: sid })));
  return { token: `${payload}.${b64url(sign(payload))}`, expiresAt };
}

/** Checks that a stored session exists and has not expired (cached briefly per instance). */
async function sessionActive(sid: string, owner: string): Promise<boolean> {
  const cached = sessionCache.get(sid);
  if (cached && cached.owner === owner && Date.now() - cached.checked < SESSION_CACHE_MS) return true;
  try {
    const rows = await db<{ id: string }[]>(
      `sessions?select=id&id=eq.${q(sid)}&owner=eq.${q(owner)}&expires_at=gt.${q(new Date().toISOString())}`);
    if (rows.length === 0) return false;
    if (sessionCache.size > MAX_ENTRIES) sessionCache.clear();
    sessionCache.set(sid, { owner, checked: Date.now() });
    return true;
  } catch (err) {
    console.error("session lookup failed", err);
    return false;
  }
}

/** Returns the wallet that owns a valid session token from the Authorization header. */
export async function sessionOwner(req: Request): Promise<PublicKey | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const [payload, mac] = token.split(".");
  if (!payload || !mac || token.length > 400) return null;
  const expected = sign(payload);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let claims: { o: string; e: number; s?: string };
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof claims.e !== "number" || claims.e <= Date.now()) return null;
  const owner = parsePublicKey(claims.o);
  if (!owner) return null;
  if (dbEnabled()) {
    if (typeof claims.s !== "string" || !/^[0-9a-f]{32}$/.test(claims.s)) return null;
    if (!(await sessionActive(claims.s, owner.toBase58()))) return null;
  }
  return owner;
}

// ---------------------------------------------------------------------------------------
// Daily budgets for paid APIs (Anthropic, ElevenLabs, Firecrawl): hard caps per UTC day,
// globally and per wallet. Shared through Supabase when configured, otherwise in memory.
// ---------------------------------------------------------------------------------------
const limitFrom = (value: string | undefined, fallback: number) => {
  const n = Number(value || fallback);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
};

export const BUDGETS = {
  ai: { global: limitFrom(process.env.ANTHROPIC_DAILY_LIMIT, 200), owner: limitFrom(process.env.ANTHROPIC_DAILY_LIMIT_PER_WALLET, 40) },
  voice: { global: limitFrom(process.env.ELEVENLABS_DAILY_LIMIT, 300), owner: limitFrom(process.env.ELEVENLABS_DAILY_LIMIT_PER_WALLET, 60) },
  invoice: { global: limitFrom(process.env.FIRECRAWL_DAILY_LIMIT, 100), owner: limitFrom(process.env.FIRECRAWL_DAILY_LIMIT_PER_WALLET, 20) },
} as const;
export type BudgetName = keyof typeof BUDGETS;

const usage = new Map<BudgetName, { day: string; total: number; perOwner: Map<string, number> }>();

function memoryBudget(name: BudgetName, key: string, day: string): boolean {
  let u = usage.get(name);
  if (!u || u.day !== day) {
    u = { day, total: 0, perOwner: new Map() };
    usage.set(name, u);
  }
  const mine = u.perOwner.get(key) ?? 0;
  if (u.total >= BUDGETS[name].global || mine >= BUDGETS[name].owner) return false;
  u.total += 1;
  u.perOwner.set(key, mine + 1);
  return true;
}

/** Reserves one call of a paid API. Returns false once today's global or per-wallet cap is reached. */
export async function consumeBudget(name: BudgetName, owner: PublicKey): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const key = owner.toBase58();
  // "ai" keeps its original key names so counters survive this refactor.
  const prefix = name === "ai" ? "ai" : `budget:${name}`;
  if (dbEnabled()) {
    try {
      return await rpc<boolean>("leash_take_budget", {
        p_keys: [hashKey(`${prefix}:global:${day}`), hashKey(`${prefix}:owner:${key}:${day}`)],
        p_limits: [BUDGETS[name].global, BUDGETS[name].owner],
        p_window_ms: 86_400_000,
      });
    } catch (err) {
      warnDb(`${name} budget`, err);
    }
  }
  return memoryBudget(name, key, day);
}

/** Reads a raw request body with a hard size limit. Returns null when it is too large. */
export async function readBytes(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out;
}
