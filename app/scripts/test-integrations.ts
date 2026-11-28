// Checks the requests sent to ElevenLabs and Firecrawl, and how their answers are handled,
// with a stubbed fetch (no keys or network needed).
// Usage (from app/): npm run test:integrations
import assert from "node:assert/strict";

process.env.ELEVENLABS_API_KEY = "test-eleven-key";
process.env.FIRECRAWL_API_KEY = "test-firecrawl-key";
delete process.env.ELEVENLABS_VOICE_ID;

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let reply: () => Response = () => new Response("{}");
globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
  calls.push({ url: String(url), init });
  return reply();
}) as typeof fetch;

const MERCHANT = "7v54NWdBtkjuAFJrLGsS2SXnuk8nKam81mZJeeYxVFi9";
let passed = 0;
async function check(name: string, fn: () => Promise<void>) {
  calls = [];
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

(async () => {
  const { transcribe, speak, voiceEnabled } = await import("../src/lib/server/voice");
  const { readInvoice, invoiceEnabled } = await import("../src/lib/server/invoice");

  await check("both integrations report enabled when their keys are set", async () => {
    assert.equal(voiceEnabled(), true);
    assert.equal(invoiceEnabled(), true);
  });

  await check("speech to text sends the audio as multipart with the key in a header", async () => {
    reply = () => Response.json({ text: "  pay 0.01 SOL to the shop  ", language_code: "en" });
    const text = await transcribe(new Uint8Array([1, 2, 3]), "audio/webm");
    assert.equal(text, "pay 0.01 SOL to the shop");
    const { url, init } = calls[0];
    assert.equal(url, "https://api.elevenlabs.io/v1/speech-to-text");
    assert.equal((init.headers as Record<string, string>)["xi-api-key"], "test-eleven-key");
    const form = init.body as FormData;
    assert.equal(form.get("model_id"), "scribe_v2");
    assert.equal((form.get("file") as Blob).type, "audio/webm");
    assert.equal((form.get("file") as Blob).size, 3);
  });

  await check("text to speech uses the configured voice and returns the audio", async () => {
    reply = () => new Response(new Uint8Array([9, 9]), { headers: { "content-type": "audio/mpeg" } });
    const audio = await speak("Paid 0.01 SOL.");
    assert.equal(audio.byteLength, 2);
    assert.match(calls[0].url, /^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\/Gubgw9l4dtIoQA9YZHgx\?output_format=mp3_44100_64$/);
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { text: "Paid 0.01 SOL.", model_id: "eleven_flash_v2_5" });
  });

  await check("ElevenLabs errors surface as errors, not as transcripts", async () => {
    reply = () => new Response("quota exceeded", { status: 401 });
    await assert.rejects(transcribe(new Uint8Array([1]), "audio/webm"), /401/);
    await assert.rejects(speak("hi"), /401/);
  });

  await check("Firecrawl gets one scrape call asking for markdown and schema-based JSON", async () => {
    reply = () => Response.json({
      success: true,
      data: {
        markdown: `Invoice LSH-1\nTotal due 0.05 SOL\nPay to ${MERCHANT}`,
        json: { currency: "SOL", amount: "0.05", recipient_address: MERCHANT, description: "Hosting", invoice_number: "LSH-1" },
      },
    });
    const r = await readInvoice(new URL("https://leash.example/invoice/demo"));
    assert.ok(!("error" in r), JSON.stringify(r));
    assert.equal(r.amountSol, "0.05");
    const { url, init } = calls[0];
    assert.equal(url, "https://api.firecrawl.dev/v2/scrape");
    assert.equal((init.headers as Record<string, string>).authorization, "Bearer test-firecrawl-key");
    const body = JSON.parse(String(init.body));
    assert.equal(body.url, "https://leash.example/invoice/demo");
    assert.deepEqual(body.formats[0], { type: "markdown" });
    assert.equal(body.formats[1].type, "json");
    assert.deepEqual(body.formats[1].schema.required, ["currency", "amount", "recipient_address"]);
    assert.match(body.formats[1].prompt, /untrusted/);
    assert.equal(body.maxAge, 0);
  });

  await check("an extraction that does not match the page is refused", async () => {
    reply = () => Response.json({
      success: true,
      data: { markdown: "Total due 0.05 SOL", json: { currency: "SOL", amount: "0.05", recipient_address: MERCHANT } },
    });
    const r = await readInvoice(new URL("https://leash.example/invoice/demo"));
    assert.ok("error" in r);
  });

  await check("an empty Firecrawl answer and HTTP errors are handled", async () => {
    reply = () => Response.json({ success: false });
    assert.ok("error" in (await readInvoice(new URL("https://leash.example/x"))));
    reply = () => new Response("payment required", { status: 402 });
    await assert.rejects(readInvoice(new URL("https://leash.example/x")), /402/);
  });

  console.log(`\n${passed} checks passed`);
})().catch((err) => { console.error(err); process.exit(1); });
