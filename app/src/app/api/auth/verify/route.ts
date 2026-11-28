// POST /api/auth/verify { owner, nonce, signature (base64) } -> { token, expiresAt }
import { clientIp, jsonError, parsePublicKey, rateLimit, readJson, StorageUnavailable, verifyChallenge } from "@/lib/server/security";

export async function POST(request: Request) {
  const limited = await rateLimit(`auth:ip:${clientIp(request)}`, 20, 60_000);
  if (limited) return limited;
  const body = await readJson<{ owner?: unknown; nonce?: unknown; signature?: unknown }>(request, 2048);
  const owner = parsePublicKey(body?.owner);
  const nonce = typeof body?.nonce === "string" && /^[0-9a-f]{32}$/.test(body.nonce) ? body.nonce : null;
  const signature = typeof body?.signature === "string" && body.signature.length <= 200 ? body.signature : null;
  if (!owner || !nonce || !signature) return jsonError(400, "Invalid sign-in request.");
  let session: Awaited<ReturnType<typeof verifyChallenge>>;
  try {
    session = await verifyChallenge(owner, nonce, signature);
  } catch (err) {
    if (err instanceof StorageUnavailable) return jsonError(503, "Sign-in is temporarily unavailable. Please try again.");
    throw err;
  }
  if (!session) return jsonError(401, "Signature check failed. Please try again.");
  return Response.json(session, { headers: { "Cache-Control": "no-store" } });
}
