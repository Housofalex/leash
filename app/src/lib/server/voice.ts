import "server-only";

// ElevenLabs Speech to Text and Text to Speech. The API key stays on the server.
const API = "https://api.elevenlabs.io/v1";
const KEY = () => process.env.ELEVENLABS_API_KEY?.trim() ?? "";
const VOICE_ID = () => process.env.ELEVENLABS_VOICE_ID?.trim() || "QngvLQR8bsLR5bzoa6Vv";
const STT_MODEL = () => process.env.ELEVENLABS_STT_MODEL?.trim() || "scribe_v2";
const TTS_MODEL = () => process.env.ELEVENLABS_TTS_MODEL?.trim() || "eleven_flash_v2_5";

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // about two minutes of compressed speech
export const MAX_SPEECH_CHARS = 400;
export const AUDIO_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"];

export function voiceEnabled(): boolean {
  return Boolean(KEY());
}

export class VoiceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Speech to text. Returns the transcript (may be empty if nothing was said). */
export async function transcribe(audio: Uint8Array, type: string): Promise<string> {
  const form = new FormData();
  form.append("model_id", STT_MODEL());
  form.append("tag_audio_events", "false");
  form.append("file", new Blob([audio as BlobPart], { type }), `request.${type.split("/")[1] ?? "webm"}`);
  const res = await fetch(`${API}/speech-to-text`, {
    method: "POST", headers: { "xi-api-key": KEY() }, body: form, signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new VoiceError(`speech to text failed (${res.status}): ${(await res.text()).slice(0, 200)}`, res.status);
  const data = (await res.json()) as { text?: unknown };
  return typeof data.text === "string" ? data.text.trim() : "";
}

/** Text to speech with the configured voice. Returns MP3 bytes. */
export async function speak(text: string): Promise<ArrayBuffer> {
  const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(VOICE_ID())}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": KEY(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: TTS_MODEL() }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new VoiceError(`text to speech failed (${res.status}): ${(await res.text()).slice(0, 200)}`, res.status);
  return res.arrayBuffer();
}
