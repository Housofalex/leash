// GET /api/agent -> the agent's PUBLIC address and SOL balance (never the secret key).
import { connection } from "next/server";
import { aiEnabled, loadAgentKeypair, serverConnection } from "@/lib/agent.server";

export async function GET() {
  // Tell Next.js to run this on every request (it reads a file and the network).
  await connection();
  try {
    const agent = await loadAgentKeypair();
    const balance = await serverConnection.getBalance(agent.publicKey);
    return Response.json({ address: agent.publicKey.toBase58(), balance, aiEnabled: aiEnabled() });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 500 });
  }
}
