// Server only: `server-only` fails the build if client code imports this module,
// so agent secret keys cannot reach the browser.
import "server-only";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { RPC_URL } from "./leash";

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

/** The shared default agent from AGENT_KEYPAIR_PATH (solana-keygen JSON keypair). */
export async function loadDefaultAgent(): Promise<Keypair> {
  if (defaultAgent) return defaultAgent;
  const path = process.env.AGENT_KEYPAIR_PATH?.trim();
  if (!path) throw new Error("AGENT_KEYPAIR_PATH is not set in app/.env.local");
  try {
    defaultAgent = await readKeypair(path);
  } catch {
    throw new Error("Could not read the agent keypair file (check AGENT_KEYPAIR_PATH)");
  }
  return defaultAgent;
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
  const out: string[] = [];
  for (const address of await managedAddresses()) {
    if ((await readMeta(address))?.owner === owner.toBase58()) out.push(address);
  }
  return out;
}

/** Creates a new agent keypair outside the repository, readable only by this user. */
export async function createManagedAgent(owner: PublicKey): Promise<{ address: string } | { error: string }> {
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
