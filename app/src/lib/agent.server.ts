// Server only: `server-only` fails the build if client code imports this module,
// so agent secret keys cannot reach the browser.
import "server-only";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { utils } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { RPC_URL } from "./leash";
import { decryptSecret, encryptionKey, encryptSecret } from "./server/keyVault";
import { db, dbEnabled, q } from "./server/supabase";

export const serverConnection = new Connection(RPC_URL, "confirmed");

// Without ANTHROPIC_API_KEY the regex parser is used instead of the AI.
export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

const MAX_AGENTS_PER_WALLET = 8;
const MAX_AGENTS_TOTAL = 50;

// Key files live outside the project and are only read at runtime; the turbopackIgnore
// hints keep the bundler from tracing (and shipping) the whole project for these calls.
function keysDir(): string {
  return process.env.AGENT_KEYS_DIR?.trim() || join(homedir(), ".config", "leash", "agents");
}

async function readKeypair(path: string): Promise<Keypair> {
  const raw = await readFile(/*turbopackIgnore: true*/ path, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

let defaultAgent: Keypair | null = null;

/** Parses a secret key given as a JSON byte array (solana-keygen) or a base58 string (wallet export). */
export function parseSecretKey(value: string): Keypair {
  const v = value.trim();
  const bytes = v.startsWith("[") ? Uint8Array.from(JSON.parse(v) as number[]) : utils.bytes.bs58.decode(v);
  if (bytes.length !== 64) throw new Error("secret key must be 64 bytes");
  return Keypair.fromSecretKey(bytes);
}

/**
 * The shared default agent: AGENT_SECRET_KEY (for hosts without a disk, e.g. Vercel), or the
 * keypair file at AGENT_KEYPAIR_PATH.
 */
export async function loadDefaultAgent(): Promise<Keypair> {
  if (defaultAgent) return defaultAgent;
  const inline = process.env.AGENT_SECRET_KEY?.trim();
  if (inline) {
    try {
      defaultAgent = parseSecretKey(inline);
    } catch {
      throw new Error("AGENT_SECRET_KEY is not a valid secret key");
    }
    return defaultAgent;
  }
  const path = process.env.AGENT_KEYPAIR_PATH?.trim();
  if (!path) throw new Error("Set AGENT_SECRET_KEY or AGENT_KEYPAIR_PATH in app/.env.local");
  try {
    defaultAgent = await readKeypair(path);
  } catch {
    throw new Error("Could not read the agent keypair file (check AGENT_KEYPAIR_PATH)");
  }
  return defaultAgent;
}

// ---------------------------------------------------------------------------------------
// App-managed agents. With Supabase and AGENT_KEYS_ENCRYPTION_KEY set, secret keys are stored
// encrypted in the database; otherwise as private files in AGENT_KEYS_DIR.
// ---------------------------------------------------------------------------------------

/** Where managed agent keys are kept on this server. */
export function keyStore(): "database" | "files" {
  return dbEnabled() && encryptionKey() ? "database" : "files";
}

if (dbEnabled() && process.env.AGENT_KEYS_ENCRYPTION_KEY && !encryptionKey()) {
  console.warn("AGENT_KEYS_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64); managed agent keys stay in files.");
}

type AgentRow = { address: string; owner: string; secret_enc: string };

async function dbList(owner: string): Promise<string[]> {
  const rows = await db<{ address: string }[]>(`managed_agents?select=address&owner=eq.${q(owner)}&order=created_at.asc&limit=${MAX_AGENTS_PER_WALLET}`);
  return rows.map((r) => r.address);
}

async function dbCountAll(): Promise<number> {
  return (await db<{ address: string }[]>(`managed_agents?select=address&limit=${MAX_AGENTS_TOTAL + 1}`)).length;
}

async function dbCreate(owner: PublicKey): Promise<{ address: string } | { error: string }> {
  if ((await dbCountAll()) >= MAX_AGENTS_TOTAL) return { error: "This server cannot create more agents." };
  if ((await dbList(owner.toBase58())).length >= MAX_AGENTS_PER_WALLET) {
    return { error: `You can have at most ${MAX_AGENTS_PER_WALLET} app-managed agents.` };
  }
  const kp = Keypair.generate();
  const address = kp.publicKey.toBase58();
  const secret_enc = encryptSecret(kp.secretKey, address, owner.toBase58(), encryptionKey()!);
  await db("managed_agents", { method: "POST", prefer: "return=minimal", body: { address, owner: owner.toBase58(), secret_enc } });
  return { address };
}

async function dbKeypair(owner: PublicKey, agent: PublicKey): Promise<Keypair | null> {
  const address = agent.toBase58();
  const rows = await db<AgentRow[]>(`managed_agents?select=address,owner,secret_enc&address=eq.${q(address)}&owner=eq.${q(owner.toBase58())}`);
  if (!rows[0]) return null;
  const kp = Keypair.fromSecretKey(decryptSecret(rows[0].secret_enc, address, owner.toBase58(), encryptionKey()!));
  return kp.publicKey.equals(agent) ? kp : null;
}

type ManagedMeta = { owner: string; createdAt: string };

async function readMeta(address: string): Promise<ManagedMeta | null> {
  try {
    return JSON.parse(await readFile(/*turbopackIgnore: true*/ join(keysDir(), `${address}.meta.json`), "utf8")) as ManagedMeta;
  } catch {
    return null;
  }
}

async function managedAddresses(): Promise<string[]> {
  try {
    return (await readdir(/*turbopackIgnore: true*/ keysDir())).filter((f) => f.endsWith(".meta.json")).map((f) => f.slice(0, -".meta.json".length));
  } catch {
    return [];
  }
}

/** Public addresses of the app-managed agents created by `owner`. */
export async function listManagedAgents(owner: PublicKey): Promise<string[]> {
  if (keyStore() === "database") return dbList(owner.toBase58());
  const out: string[] = [];
  for (const address of await managedAddresses()) {
    if ((await readMeta(address))?.owner === owner.toBase58()) out.push(address);
  }
  return out;
}

/** Creates a new agent keypair: encrypted in the database, or a private file outside the repository. */
export async function createManagedAgent(owner: PublicKey): Promise<{ address: string } | { error: string }> {
  if (keyStore() === "database") return dbCreate(owner);
  // Serverless disks are temporary: a key written there would be lost and its SOL stranded.
  if (process.env.VERCEL) return { error: "Agent storage is not configured on this server (set AGENT_KEYS_ENCRYPTION_KEY and Supabase)." };
  const all = await managedAddresses();
  if (all.length >= MAX_AGENTS_TOTAL) return { error: "This server cannot create more agents." };
  if ((await listManagedAgents(owner)).length >= MAX_AGENTS_PER_WALLET) {
    return { error: `You can have at most ${MAX_AGENTS_PER_WALLET} app-managed agents.` };
  }
  const dir = keysDir();
  await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true, mode: 0o700 });
  await chmod(/*turbopackIgnore: true*/ dir, 0o700);
  const kp = Keypair.generate();
  const address = kp.publicKey.toBase58();
  await writeFile(/*turbopackIgnore: true*/ join(dir, `${address}.json`), JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600, flag: "wx" });
  const meta: ManagedMeta = { owner: owner.toBase58(), createdAt: new Date().toISOString() };
  await writeFile(/*turbopackIgnore: true*/ join(dir, `${address}.meta.json`), JSON.stringify(meta), { mode: 0o600, flag: "wx" });
  return { address };
}

/**
 * Keypair for an agent the given wallet may use: the shared default agent, or a managed
 * agent created by that wallet. Returns null for anything else.
 */
export async function agentKeypairFor(owner: PublicKey, agent: PublicKey): Promise<Keypair | null> {
  const def = await loadDefaultAgent().catch(() => null);
  if (def && def.publicKey.equals(agent)) return def;
  if (keyStore() === "database") return dbKeypair(owner, agent);
  const address = agent.toBase58();
  const meta = await readMeta(address);
  if (!meta || meta.owner !== owner.toBase58()) return null;
  try {
    const kp = await readKeypair(join(keysDir(), `${address}.json`));
    return kp.publicKey.equals(agent) ? kp : null;
  } catch {
    return null;
  }
}
