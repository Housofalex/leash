import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM encryption for agent secret keys at rest. The 32-byte key comes only from the
// AGENT_KEYS_ENCRYPTION_KEY env var (64 hex characters or base64). Each ciphertext is bound to
// its agent address and owner as associated data, so swapping rows makes decryption fail.

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class KeyVaultError extends Error {}

/** Parses a 32-byte key from hex or base64. Returns null for anything else. */
export function parseEncryptionKey(value: string | undefined): Buffer | null {
  const v = value?.trim() ?? "";
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, "hex");
  if (/^[A-Za-z0-9+/_-]{43}=?$/.test(v)) {
    const b = Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (b.length === 32) return b;
  }
  return null;
}

export function encryptionKey(): Buffer | null {
  return parseEncryptionKey(process.env.AGENT_KEYS_ENCRYPTION_KEY);
}

const aad = (address: string, owner: string) => Buffer.from(`leash-agent:${VERSION}:${address}:${owner}`, "utf8");

export function encryptSecret(secret: Uint8Array, address: string, owner: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(address, owner));
  const ct = Buffer.concat([cipher.update(secret), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64url")}`;
}

export function decryptSecret(blob: string, address: string, owner: string, key: Buffer): Uint8Array {
  const [version, data] = blob.split(":");
  if (version !== VERSION || !data) throw new KeyVaultError("unknown key format");
  const raw = Buffer.from(data, "base64url");
  if (raw.length <= IV_BYTES + TAG_BYTES) throw new KeyVaultError("key data too short");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_BYTES));
    decipher.setAAD(aad(address, owner));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return new Uint8Array(Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]));
  } catch {
    throw new KeyVaultError("key could not be decrypted (wrong encryption key or tampered data)");
  }
}
