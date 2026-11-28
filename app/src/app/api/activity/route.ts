// GET  /api/activity?agent=<address>&limit=50  -> the signed-in wallet's saved activity.
// POST /api/activity { agent, signature }       -> logs an owner transaction after checking it on-chain.
// Both need a wallet session; the owner always comes from the session, never from the request.
import { connection } from "next/server";
import { listActivity, recordOwnerTransaction } from "@/lib/server/activity";
import { clientIp, jsonError, parsePublicKey, rateLimit, readJson, sessionOwner } from "@/lib/server/security";
import { dbEnabled } from "@/lib/server/supabase";

// Upper bound for this function on serverless hosts (seconds).
export const maxDuration = 30;

const noStore = { headers: { "Cache-Control": "no-store" } };
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export async function GET(request: Request) {
  await connection();
  const limited = await rateLimit(`activity:ip:${clientIp(request)}`, 60, 60_000);
  if (limited) return limited;
  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  if (!dbEnabled()) return Response.json({ enabled: false, entries: [] }, noStore);

  const params = new URL(request.url).searchParams;
  const agentParam = params.get("agent");
  const agent = agentParam ? parsePublicKey(agentParam) : null;
  if (agentParam && !agent) return jsonError(400, "Invalid agent address.");
  const limit = Number(params.get("limit") ?? 50);
  try {
    const entries = await listActivity(owner.toBase58(), agent?.toBase58() ?? null, Number.isFinite(limit) ? limit : 50);
    return Response.json({ enabled: true, entries }, noStore);
  } catch (err) {
    console.error("activity list failed", err instanceof Error ? err.message : err);
    return jsonError(503, "Saved activity is temporarily unavailable.");
  }
}

export async function POST(request: Request) {
  const limited = await rateLimit(`activity:post:ip:${clientIp(request)}`, 30, 60_000);
  if (limited) return limited;
  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  if (!dbEnabled()) return Response.json({ ok: false, enabled: false }, noStore);

  const body = await readJson<{ agent?: unknown; signature?: unknown }>(request, 1024);
  const agent = parsePublicKey(body?.agent);
  const signature = typeof body?.signature === "string" && SIGNATURE.test(body.signature) ? body.signature : null;
  if (!agent || !signature) return jsonError(400, "Invalid activity entry.");
  try {
    const ok = await recordOwnerTransaction(owner, agent, signature);
    if (!ok) return jsonError(422, "That transaction is not an owner action on this agent's leash.");
    return Response.json({ ok: true }, noStore);
  } catch (err) {
    console.error("activity record failed", err instanceof Error ? err.message : err);
    return jsonError(503, "Could not save this activity right now.");
  }
}
