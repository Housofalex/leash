// Checks the encryption of agent keys at rest and secret-key parsing (no network).
// Usage (from app/): npm run test:keys
import { utils } from "@anchor-lang/core";
import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { parseSecretKey } from "../src/lib/agent.server";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "../src/lib/server/keyVault";

const key = randomBytes(32);
const agent = Keypair.generate();
const address = agent.publicKey.toBase58();
const owner = Keypair.generate().publicKey.toBase58();
const other = Keypair.generate().publicKey.toBase58();

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

check("a secret key survives the round trip and fits the database format", () => {
  const blob = encryptSecret(agent.secretKey, address, owner, key);
  assert.match(blob, /^v1:[A-Za-z0-9_-]{100,400}$/);
  assert.deepEqual(decryptSecret(blob, address, owner, key), agent.secretKey);
});

check("the ciphertext reveals nothing and is different every time", () => {
  const a = encryptSecret(agent.secretKey, address, owner, key);
  const b = encryptSecret(agent.secretKey, address, owner, key);
  assert.notEqual(a, b);
  const raw = Buffer.from(a.slice(3), "base64url");
  assert.ok(!raw.includes(Buffer.from(agent.secretKey.slice(0, 16))));
  assert.ok(!a.includes(utils.bytes.bs58.encode(agent.secretKey)));
});

check("a wrong encryption key, tampering or a swapped row fails to decrypt", () => {
  const blob = encryptSecret(agent.secretKey, address, owner, key);
  assert.throws(() => decryptSecret(blob, address, owner, randomBytes(32)), /could not be decrypted/);
  const raw = Buffer.from(blob.slice(3), "base64url");
  raw[raw.length - 1] ^= 1;
  assert.throws(() => decryptSecret(`v1:${raw.toString("base64url")}`, address, owner, key), /could not be decrypted/);
  assert.throws(() => decryptSecret(blob, address, other, key), /could not be decrypted/, "row moved to another owner");
  assert.throws(() => decryptSecret(blob, other, owner, key), /could not be decrypted/, "row moved to another address");
  assert.throws(() => decryptSecret("v2:abc", address, owner, key), /unknown key format/);
});

check("only 32-byte encryption keys are accepted", () => {
  assert.equal(parseEncryptionKey("ab".repeat(32))?.length, 32);
  assert.equal(parseEncryptionKey(randomBytes(32).toString("base64"))?.length, 32);
  assert.equal(parseEncryptionKey(randomBytes(32).toString("base64url"))?.length, 32);
  for (const bad of [undefined, "", "short", "ab".repeat(31), "zz".repeat(32), randomBytes(16).toString("base64")]) {
    assert.equal(parseEncryptionKey(bad), null, String(bad));
  }
});

check("the default agent key can be given as a JSON array or a base58 string", () => {
  assert.equal(parseSecretKey(JSON.stringify(Array.from(agent.secretKey))).publicKey.toBase58(), address);
  assert.equal(parseSecretKey(utils.bytes.bs58.encode(agent.secretKey)).publicKey.toBase58(), address);
  assert.throws(() => parseSecretKey("[1,2,3]"));
  assert.throws(() => parseSecretKey("notbase58!"));
});

console.log(`\n${passed} checks passed`);
