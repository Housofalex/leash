// POST /api/auth/verify { owner, nonce, signature (base64) } -> { token, expiresAt }
import { clientIp, jsonError, parsePublicKey, rateLimit, readJson, verifyChallenge } from "@/lib/server/security";

export async function POST(request: Request) {
  const limited = rateLimit(`auth:ip:${clientIp(request)}`, 20, 60_000);
  if (limited) return limited;
  const body = await readJson<{ owner?: unknown; nonce?: unknown; signature?: unknown }>(request, 2048);
  const owner = parsePublicKey(body?.owner);
  const nonce = typeof body?.nonce === "string" && /^[0-9a-f]{32}$/.test(body.nonce) ? body.nonce : null;
  const signature = typeof body?.signature === "string" && body.signature.length <= 200 ? body.signature : null;
  if (!owner || !nonce || !signature) return jsonError(400, "Invalid sign-in request.");
  const session = verifyChallenge(owner, nonce, signature);
  if (!session) return jsonError(401, "Signature check failed. Please try again.");
  return Response.json(session, { headers: { "Cache-Control": "no-store" } });
}
