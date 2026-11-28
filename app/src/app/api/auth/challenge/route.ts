// POST /api/auth/challenge { owner } -> { nonce, message } for the wallet to sign.
import { clientIp, createChallenge, jsonError, parsePublicKey, rateLimit, readJson, StorageUnavailable } from "@/lib/server/security";

export async function POST(request: Request) {
  const limited = await rateLimit(`auth:ip:${clientIp(request)}`, 20, 60_000);
  if (limited) return limited;
  const body = await readJson<{ owner?: unknown }>(request, 1024);
  const owner = parsePublicKey(body?.owner);
  if (!owner) return jsonError(400, "Invalid wallet address.");
  try {
    return Response.json(await createChallenge(owner), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof StorageUnavailable) return jsonError(503, "Sign-in is temporarily unavailable. Please try again.");
    throw err;
  }
}
