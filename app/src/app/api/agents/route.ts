// GET  /api/agents -> the shared default agent, plus the caller's managed agents when signed in.
// POST /api/agents -> creates a new app-managed agent for the signed-in wallet.
import { PublicKey } from "@solana/web3.js";
import { after, connection } from "next/server";
import {
  aiEnabled, createManagedAgent, listManagedAgents, loadDefaultAgent, serverConnection,
} from "@/lib/agent.server";
import { logActivity } from "@/lib/server/activity";
import { clientIp, jsonError, rateLimit, sessionOwner } from "@/lib/server/security";
import { invoiceEnabled } from "@/lib/server/invoice";
import { dbEnabled } from "@/lib/server/supabase";
import { voiceEnabled } from "@/lib/server/voice";

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  await connection();
  const limited = await rateLimit(`agents:ip:${clientIp(request)}`, 60, 60_000);
  if (limited) return limited;
  try {
    const owner = await sessionOwner(request);
    const def = await loadDefaultAgent();
    const managed = owner ? await listManagedAgents(owner) : [];
    const addresses = [def.publicKey.toBase58(), ...managed];
    const balances = await Promise.all(addresses.map((a) => serverConnection.getBalance(new PublicKey(a)).catch(() => 0)));
    return Response.json({
      aiEnabled: aiEnabled(),
      storage: dbEnabled(),
      voiceEnabled: voiceEnabled(),
      invoiceEnabled: invoiceEnabled(),
      agents: addresses.map((address, i) => ({ address, balance: balances[i], kind: i === 0 ? "default" : "managed" })),
    }, noStore);
  } catch (err) {
    console.error("agents list failed", err);
    return jsonError(500, "Could not load agents.");
  }
}

export async function POST(request: Request) {
  const limited = await rateLimit(`agents:create:ip:${clientIp(request)}`, 30, 60 * 60_000);
  if (limited) return limited;
  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  const walletLimited = await rateLimit(`agents:create:owner:${owner.toBase58()}`, 5, 60 * 60_000);
  if (walletLimited) return walletLimited;
  try {
    const result = await createManagedAgent(owner);
    if ("error" in result) return jsonError(409, result.error);
    after(() => logActivity({ owner: owner.toBase58(), agent: result.address, kind: "agent_created", result: "ok" }));
    return Response.json({ address: result.address, balance: 0, kind: "managed" }, noStore);
  } catch (err) {
    console.error("agent create failed", err);
    return jsonError(500, "Could not create the agent.");
  }
}
