// GET  /api/agents -> the shared default agent, plus the caller's managed agents when signed in.
// POST /api/agents -> creates a new app-managed agent for the signed-in wallet.
import { PublicKey } from "@solana/web3.js";
import { connection } from "next/server";
import {
  aiEnabled, createManagedAgent, listManagedAgents, loadDefaultAgent, serverConnection,
} from "@/lib/agent.server";
import { clientIp, jsonError, rateLimit, sessionOwner } from "@/lib/server/security";

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  await connection();
  const limited = rateLimit(`agents:ip:${clientIp(request)}`, 60, 60_000);
  if (limited) return limited;
  try {
    const owner = sessionOwner(request);
    const def = await loadDefaultAgent();
    const managed = owner ? await listManagedAgents(owner) : [];
    const addresses = [def.publicKey.toBase58(), ...managed];
    const balances = await Promise.all(addresses.map((a) => serverConnection.getBalance(new PublicKey(a)).catch(() => 0)));
    return Response.json({
      aiEnabled: aiEnabled(),
      agents: addresses.map((address, i) => ({ address, balance: balances[i], kind: i === 0 ? "default" : "managed" })),
    }, noStore);
  } catch (err) {
    console.error("agents list failed", err);
    return jsonError(500, "Could not load agents.");
  }
}

export async function POST(request: Request) {
  const limited = rateLimit(`agents:create:ip:${clientIp(request)}`, 30, 60 * 60_000);
  if (limited) return limited;
  const owner = sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  const walletLimited = rateLimit(`agents:create:owner:${owner.toBase58()}`, 5, 60 * 60_000);
  if (walletLimited) return walletLimited;
  try {
    const result = await createManagedAgent(owner);
    if ("error" in result) return jsonError(409, result.error);
    return Response.json({ address: result.address, balance: 0, kind: "managed" }, noStore);
  } catch (err) {
    console.error("agent create failed", err);
    return jsonError(500, "Could not create the agent.");
  }
}
