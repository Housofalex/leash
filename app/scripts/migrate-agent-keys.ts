// Copies app-managed agent keys from files (AGENT_KEYS_DIR) into Supabase, encrypted with
// AGENT_KEYS_ENCRYPTION_KEY. Reads app/.env.local; prints addresses only, never key material.
// The files are left in place: delete them yourself once the app works with the database.
// Usage (from app/): npm run migrate-agent-keys            (add -- --dry-run to only list)
import { readdir, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

for (const line of readFileSync(join(__dirname, "..", ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  const { Keypair } = await import("@solana/web3.js");
  const { encryptionKey, encryptSecret, decryptSecret } = await import("../src/lib/server/keyVault");
  const { db, dbEnabled } = await import("../src/lib/server/supabase");
  const key = encryptionKey();
  if (!dbEnabled()) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set in app/.env.local");
  if (!key) throw new Error("AGENT_KEYS_ENCRYPTION_KEY must be set (64 hex characters, e.g. `openssl rand -hex 32`)");

  const dir = process.env.AGENT_KEYS_DIR?.trim() || join(homedir(), ".config", "leash", "agents");
  const metas = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".meta.json"));
  console.log(`${metas.length} managed agent(s) in ${dir}`);
  let moved = 0;
  for (const metaFile of metas) {
    const address = metaFile.slice(0, -".meta.json".length);
    const { owner } = JSON.parse(await readFile(join(dir, metaFile), "utf8")) as { owner: string };
    const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(join(dir, `${address}.json`), "utf8"))));
    if (kp.publicKey.toBase58() !== address) throw new Error(`key file for ${address} does not match its address`);
    const secret_enc = encryptSecret(kp.secretKey, address, owner, key);
    // Round trip before writing, so a bad key can never be stored.
    if (!Keypair.fromSecretKey(decryptSecret(secret_enc, address, owner, key)).publicKey.equals(kp.publicKey)) throw new Error("round trip failed");
    if (dry) {
      console.log(`would move ${address} (owner ${owner})`);
      continue;
    }
    await db("managed_agents?on_conflict=address", { method: "POST", prefer: "return=minimal,resolution=ignore-duplicates", body: { address, owner, secret_enc } });
    console.log(`moved ${address} (owner ${owner})`);
    moved++;
  }
  console.log(dry ? "dry run, nothing written" : `${moved} key(s) stored encrypted in Supabase`);
}

main().catch((err) => { console.error("FAILED:", err.message); process.exit(1); });
