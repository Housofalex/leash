// SERVER ONLY: loads the agent's secret key. The "server-only" line below makes the
// build fail if a browser component ever imports this file, so the key cannot leak.
import "server-only";
import { readFile } from "node:fs/promises";
import { Connection, Keypair } from "@solana/web3.js";
import { RPC_URL } from "./leash";

let cachedAgent: Keypair | null = null;

// Read the agent keypair from the file named in AGENT_KEYPAIR_PATH (.env.local).
// The file is a JSON list of 64 numbers (the format `solana-keygen` writes).
export async function loadAgentKeypair(): Promise<Keypair> {
  if (cachedAgent) return cachedAgent;
  const path = process.env.AGENT_KEYPAIR_PATH?.trim();
  if (!path) throw new Error("AGENT_KEYPAIR_PATH is not set in app/.env.local");
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    throw new Error("Could not read the agent keypair file (check AGENT_KEYPAIR_PATH)");
  }
  // We never log or return the secret: only the Keypair object is kept in memory.
  cachedAgent = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  return cachedAgent;
}

// One shared devnet connection for the server.
export const serverConnection = new Connection(RPC_URL, "confirmed");

// Is an Anthropic API key set? If not, we use the simple non-AI fallback.
export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}
