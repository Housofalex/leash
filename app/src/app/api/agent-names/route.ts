// GET    /api/agent-names                         -> names and colors saved for the signed-in wallet.
// PUT    /api/agent-names { agent, name, color, kind } -> saves one.
// DELETE /api/agent-names?agent=<address>          -> removes one.
// Display data only: which agents exist and their rules always come from the chain.
import { connection } from "next/server";
import {
  countAgentNames, deleteAgentName, hasAgentName, listAgentNames, MAX_NAMES_PER_OWNER, saveAgentName,
} from "@/lib/server/agentNames";
import { clientIp, jsonError, parsePublicKey, rateLimit, readJson, sessionOwner } from "@/lib/server/security";
import { dbEnabled } from "@/lib/server/supabase";

const noStore = { headers: { "Cache-Control": "no-store" } };
const KINDS = ["default", "managed", "external"] as const;

async function guard(request: Request, bucket: string, limit: number) {
  const limited = await rateLimit(`names:${bucket}:ip:${clientIp(request)}`, limit, 60_000);
  if (limited) return { error: limited };
  const owner = await sessionOwner(request);
  if (!owner) return { error: jsonError(401, "Sign in with your wallet first.") };
  return { owner: owner.toBase58() };
}

const unavailable = (err: unknown) => {
  console.error("agent names failed", err instanceof Error ? err.message : err);
  return jsonError(503, "Saved names are temporarily unavailable.");
};

export async function GET(request: Request) {
  await connection();
  const g = await guard(request, "get", 60);
  if (g.error) return g.error;
  if (!dbEnabled()) return Response.json({ enabled: false, names: [] }, noStore);
  try {
    return Response.json({ enabled: true, names: await listAgentNames(g.owner) }, noStore);
  } catch (err) {
    return unavailable(err);
  }
}

export async function PUT(request: Request) {
  const g = await guard(request, "put", 60);
  if (g.error) return g.error;
  if (!dbEnabled()) return Response.json({ ok: false, enabled: false }, noStore);

  const body = await readJson<{ agent?: unknown; name?: unknown; color?: unknown; kind?: unknown }>(request, 1024);
  const agent = parsePublicKey(body?.agent);
  const name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  const color = typeof body?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : null;
  const kind = KINDS.find((k) => k === body?.kind);
  if (!agent || !name || name.length > 32 || !color || !kind) return jsonError(400, "Invalid agent name.");
  try {
    const address = agent.toBase58();
    if (!(await hasAgentName(g.owner, address)) && (await countAgentNames(g.owner)) >= MAX_NAMES_PER_OWNER) {
      return jsonError(409, `You can save at most ${MAX_NAMES_PER_OWNER} agent names.`);
    }
    await saveAgentName(g.owner, { agent: address, name, color, kind });
    return Response.json({ ok: true }, noStore);
  } catch (err) {
    return unavailable(err);
  }
}

export async function DELETE(request: Request) {
  const g = await guard(request, "delete", 30);
  if (g.error) return g.error;
  if (!dbEnabled()) return Response.json({ ok: false, enabled: false }, noStore);
  const agent = parsePublicKey(new URL(request.url).searchParams.get("agent"));
  if (!agent) return jsonError(400, "Invalid agent address.");
  try {
    await deleteAgentName(g.owner, agent.toBase58());
    return Response.json({ ok: true }, noStore);
  } catch (err) {
    return unavailable(err);
  }
}
