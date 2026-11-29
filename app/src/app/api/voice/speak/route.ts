// POST /api/voice/speak { text }  (Authorization: Bearer <session>) -> audio/mpeg
// Reads the agent's short answers out loud with ElevenLabs.
import { MAX_SPEECH_CHARS, speak, voiceEnabled } from "@/lib/server/voice";
import { toSpeech } from "@/lib/speech";
import { clientIp, consumeBudget, jsonError, rateLimit, readJson, sessionOwner } from "@/lib/server/security";

// Upper bound for this function on serverless hosts (seconds).
export const maxDuration = 45;

export async function POST(request: Request) {
  const limited = await rateLimit(`voice:tts:ip:${clientIp(request)}`, 30, 60_000);
  if (limited) return limited;
  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  if (!voiceEnabled()) return jsonError(503, "Voice is not set up on this server.");
  const ownerLimited = await rateLimit(`voice:tts:owner:${owner.toBase58()}`, 20, 60_000);
  if (ownerLimited) return ownerLimited;

  const body = await readJson<{ text?: unknown }>(request, 2048);
  // Control characters are dropped; the text is only ever read aloud, never interpreted.
  const text = typeof body?.text === "string" ? body.text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : "";
  if (!text) return jsonError(400, "Nothing to say.");
  if (text.length > MAX_SPEECH_CHARS) return jsonError(400, "That text is too long to read aloud.");
  if (!(await consumeBudget("voice", owner))) return jsonError(429, "Today's voice limit is reached.");

  try {
    // Addresses, signatures and invoice numbers are left out; numbers are read as words.
    const audio = await speak(toSpeech(text));
    return new Response(audio, { headers: { "content-type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("speech failed", err instanceof Error ? err.message : err);
    return jsonError(502, "The voice could not be generated.");
  }
}
