// POST /api/auth/challenge { owner } -> { nonce, message } for the wallet to sign.
import { clientIp, createChallenge, jsonError, parsePublicKey, rateLimit, readJson } from "@/lib/server/security";

export async function POST(request: Request) {
  const limited = rateLimit(`auth:ip:${clientIp(request)}`, 20, 60_000);
  if (limited) return limited;
  const body = await readJson<{ owner?: unknown }>(request, 1024);
  const owner = parsePublicKey(body?.owner);
  if (!owner) return jsonError(400, "Invalid wallet address.");
  return Response.json(createChallenge(owner), { headers: { "Cache-Control": "no-store" } });
}
