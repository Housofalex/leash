// POST /api/voice/transcribe  (raw audio body, Content-Type audio/webm etc.; Authorization: Bearer <session>)
// Turns a spoken request into text with ElevenLabs. The audio is forwarded, never stored.
import { AUDIO_TYPES, MAX_AUDIO_BYTES, transcribe, voiceEnabled } from "@/lib/server/voice";
import { clientIp, consumeBudget, jsonError, rateLimit, readBytes, sessionOwner } from "@/lib/server/security";

// Upper bound for this function on serverless hosts (seconds).
export const maxDuration = 45;

export async function POST(request: Request) {
  const limited = await rateLimit(`voice:stt:ip:${clientIp(request)}`, 20, 60_000);
  if (limited) return limited;
  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  if (!voiceEnabled()) return jsonError(503, "Voice is not set up on this server.");
  const ownerLimited = await rateLimit(`voice:stt:owner:${owner.toBase58()}`, 12, 60_000);
  if (ownerLimited) return ownerLimited;

  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.includes(type)) return jsonError(415, "Unsupported audio format.");
  const audio = await readBytes(request, MAX_AUDIO_BYTES);
  if (!audio) return jsonError(413, "That recording is too long. Keep it under a minute.");
  if (audio.byteLength < 1000) return jsonError(400, "The recording is empty. Hold the button and speak.");
  if (!(await consumeBudget("voice", owner))) return jsonError(429, "Today's voice limit is reached. Type your request instead.");

  try {
    const text = await transcribe(audio, type);
    if (!text) return jsonError(422, "I didn't catch that. Please try again.");
    return Response.json({ text: text.slice(0, 2000) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("transcription failed", err instanceof Error ? err.message : err);
    return jsonError(502, "Voice recognition failed. Please try again or type your request.");
  }
}
