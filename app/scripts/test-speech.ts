// Checks the text sent to the voice: no addresses or codes, numbers in words (no network).
// Usage (from app/): npm run test:speech
import assert from "node:assert/strict";
import { CHECK_ADDRESS, numberWords, toSpeech } from "../src/lib/speech";

const ADDRESS = "7v54NWdBtkjuAFJrLGsS2SXnuk8nKam81mZJeeYxVFi9";
const SIGNATURE = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

check("amounts are written out in words", () => {
  assert.equal(numberWords("0.01"), "zero point zero one");
  assert.equal(numberWords("1.25"), "one point two five");
  assert.equal(numberWords("1,250"), "one thousand two hundred fifty");
  assert.equal(numberWords("0.10"), "zero point one");
  assert.equal(toSpeech("Paid 0.01 SOL."), "Paid zero point zero one SOL.");
  assert.equal(toSpeech("Pay 0.5 SOL now."), "Pay half a SOL now.");
});

check("limits, hours and percentages sound natural", () => {
  assert.equal(
    toSpeech("Only 0.2 SOL is left in the last 24 hours, and the agent tried to send 3 SOL."),
    "Only zero point two SOL is left in the last twenty-four hours, and the agent tried to send three SOL.",
  );
  assert.equal(toSpeech("That is 50% of the 24h limit."), "That is fifty percent of the twenty-four hours limit.");
});

check("a Claude or simple-reader proposal leaves out the address and asks to check it", () => {
  for (const shown of [ADDRESS, "7v54…VFi9"]) {
    const spoken = toSpeech(`Pay 0.01 SOL to ${shown} for coffee. Confirm to pay.`);
    assert.equal(spoken, `Pay zero point zero one SOL to this wallet for coffee. ${CHECK_ADDRESS}`);
  }
});

check("an invoice answer leaves out the address and the invoice number", () => {
  const spoken = toSpeech("Invoice from leash.example: pay 0.05 SOL to 7v54…VFi9 for Cloud hosting, invoice LSH-2026-0042. Compare it with the invoice before you confirm.");
  assert.equal(spoken, `Invoice from leash.example: pay zero point zero five SOL to this wallet for Cloud hosting. ${CHECK_ADDRESS}`);
});

check("signatures, links and other long codes are never read", () => {
  const spoken = toSpeech(`Sent. Signature ${SIGNATURE}. See https://explorer.solana.com/tx/${SIGNATURE} or order AB12-CD34-EF56.`);
  assert.doesNotMatch(spoken, /5VER|AB12|explorer/);
  assert.doesNotMatch(spoken, /\d/);
});

check("plain sentences are unchanged", () => {
  assert.equal(toSpeech("You paused the agent. It can't pay anyone until you unpause it."), "You paused the agent. It can't pay anyone until you unpause it.");
});

console.log(`\n${passed} speech checks passed`);
