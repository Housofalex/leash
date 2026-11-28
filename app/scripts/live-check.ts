// Live check of the voice and invoice integrations through the running app (uses real credits:
// two voice calls and one invoice read). Signs in with a throwaway wallet.
// Usage (from app/): npm run test:live            (INVOICE_URL=https://<domain>/invoice/demo for an invoice)
import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import { createPrivateKey, sign } from "node:crypto";

const APP = process.env.APP_URL ?? "http://localhost:3000";
// Without a deployed invoice, a public page with no invoice proves the Firecrawl round trip.
const INVOICE_URL = process.env.INVOICE_URL ?? "https://example.com/";

async function post(path: string, body: unknown, token?: string) {
  const res = await fetch(`${APP}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return res;
}

async function signIn(kp: Keypair): Promise<string> {
  const owner = kp.publicKey.toBase58();
  const ch = await (await post("/api/auth/challenge", { owner })).json();
  const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.slice(0, 32))]);
  const signature = sign(null, Buffer.from(ch.message, "utf8"), createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" })).toString("base64");
  const v = await (await post("/api/auth/verify", { owner, nonce: ch.nonce, signature })).json();
  assert.ok(v.token, "sign-in failed");
  return v.token;
}

async function main() {
  const flags = await (await fetch(`${APP}/api/agents`)).json();
  assert.equal(flags.voiceEnabled, true, "ELEVENLABS_API_KEY is not set");
  assert.equal(flags.invoiceEnabled, true, "FIRECRAWL_API_KEY is not set");
  const token = await signIn(Keypair.generate());

  // Voice round trip: the agent says a sentence, then speech to text must hear it back.
  const sentence = "Blocked by Leash. One payment can be at most zero point one SOL.";
  const spoken = await post("/api/voice/speak", { text: sentence }, token);
  assert.equal(spoken.status, 200, await spoken.clone().text());
  assert.equal(spoken.headers.get("content-type"), "audio/mpeg");
  const audio = new Uint8Array(await spoken.arrayBuffer());
  assert.ok(audio.byteLength > 5000, "audio too short");
  console.log(`ok  text to speech: ${audio.byteLength} bytes of MP3`);

  const heard = await fetch(`${APP}/api/voice/transcribe`, {
    method: "POST", headers: { "content-type": "audio/mpeg", authorization: `Bearer ${token}` }, body: audio,
  });
  const transcript = await heard.json();
  assert.equal(heard.status, 200, JSON.stringify(transcript));
  assert.match(transcript.text, /blocked by leash/i, transcript.text);
  console.log(`ok  speech to text heard it back: "${transcript.text}"`);

  const invoice = await post("/api/agent/invoice", { url: INVOICE_URL }, token);
  const result = await invoice.json();
  assert.equal(invoice.status, 200, JSON.stringify(result));
  if (result.error) console.log(`ok  Firecrawl read ${INVOICE_URL}; Leash answered: "${result.error}"`);
  else console.log(`ok  Firecrawl read the invoice: ${result.amountSol} SOL to ${result.recipient} (${result.purpose}); warnings: ${result.warnings.length}`);
  console.log("\nLIVE CHECK PASSED");
}

main().catch((err) => { console.error("FAILED:", err.message); process.exit(1); });
