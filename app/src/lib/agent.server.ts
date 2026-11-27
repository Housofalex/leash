// Server only: `server-only` fails the build if client code imports this module,
// so the agent's secret key cannot reach the browser.
import "server-only";
import { readFile } from "node:fs/promises";
import { Connection, Keypair } from "@solana/web3.js";
import { RPC_URL } from "./leash";

let cachedAgent: Keypair | null = null;

// AGENT_KEYPAIR_PATH points to a solana-keygen JSON keypair (64-number array).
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
  // The secret is never logged or returned.
  cachedAgent = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  return cachedAgent;
}

export const serverConnection = new Connection(RPC_URL, "confirmed");

// Without ANTHROPIC_API_KEY the regex parser is used instead of the AI.
export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}
