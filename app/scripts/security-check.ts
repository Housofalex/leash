// Security checks against the running app's API (npm run dev). Uses two throwaway wallets.
// Usage (from app/): npm run test:security
import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const KEYS_DIR = process.env.AGENT_KEYS_DIR || join(homedir(), ".config", "leash", "agents");

async function post(path: string, body: unknown, token?: string) {
  const res = await fetch(`${APP}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

function signWith(kp: Keypair, message: string): string {
  const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.slice(0, 32))]);
  return sign(null, Buffer.from(message, "utf8"), createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" })).toString("base64");
}

async function signIn(kp: Keypair) {
  const ch = await post("/api/auth/challenge", { owner: kp.publicKey.toBase58() });
  const v = await post("/api/auth/verify", { owner: kp.publicKey.toBase58(), nonce: ch.data.nonce, signature: signWith(kp, ch.data.message) });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  return { token: v.data.token as string, challenge: ch.data as { nonce: string; message: string } };
}

/** Database key store: removes the test agent's row (needs the Supabase values in .env.local). */
async function removeStoredAgent(address: string) {
  let env = "";
  try { env = readFileSync(join(__dirname, "..", ".env.local"), "utf8"); } catch { return; }
  const get = (k: string) => env.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.trim() ?? "";
  const url = get("SUPABASE_URL").replace(/\/+$/, "");
  const key = get("SUPABASE_SECRET_KEY");
  if (!url || !key) return;
  await fetch(`${url}/rest/v1/managed_agents?address=eq.${address}`, { method: "DELETE", headers: { apikey: key } }).catch(() => {});
}

let passed = 0;
async function check(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

async function main() {
  const alice = Keypair.generate();
  const bob = Keypair.generate();
  let created = "";

  try {
    await check("anonymous users cannot create agents", async () => {
      assert.equal((await post("/api/agents", {})).status, 401);
    });

    const a = await signIn(alice);
    const b = await signIn(bob);

    await check("a sign-in challenge cannot be replayed", async () => {
      const replay = await post("/api/auth/verify", {
        owner: alice.publicKey.toBase58(), nonce: a.challenge.nonce, signature: signWith(alice, a.challenge.message),
      });
      assert.equal(replay.status, 401);
    });

    await check("a signature from another wallet is rejected", async () => {
      const ch = await post("/api/auth/challenge", { owner: alice.publicKey.toBase58() });
      const v = await post("/api/auth/verify", { owner: alice.publicKey.toBase58(), nonce: ch.data.nonce, signature: signWith(bob, ch.data.message) });
      assert.equal(v.status, 401);
    });

    await check("a tampered session token is rejected", async () => {
      const [payload, mac] = a.token.split(".");
      const forged = Buffer.from(JSON.stringify({ o: bob.publicKey.toBase58(), e: Date.now() + 3600_000 })).toString("base64url");
      const r = await post("/api/agent/pay", { agent: alice.publicKey.toBase58(), recipient: bob.publicKey.toBase58(), amountSol: "0.01" }, `${forged}.${mac}`);
      assert.equal(r.status, 401);
      assert.ok(payload);
    });

    await check("a signed-in wallet can create a managed agent", async () => {
      const r = await post("/api/agents", {}, a.token);
      assert.equal(r.status, 200, JSON.stringify(r.data));
      created = r.data.address;
    });

    await check("the agent key is stored privately (file 0600 in a 0700 folder, or encrypted in the database)", async () => {
      const file = await stat(join(KEYS_DIR, `${created}.json`)).catch(() => null);
      if (!file) return; // database key store: covered by npm run test:storage
      assert.equal(file.mode & 0o777, 0o600);
      assert.equal((await stat(KEYS_DIR)).mode & 0o777, 0o700);
    });

    await check("only the creator sees the managed agent", async () => {
      const list = async (token?: string) => (await (await fetch(`${APP}/api/agents`, { headers: token ? { authorization: `Bearer ${token}` } : {} })).json()).agents
        .map((x: { address: string }) => x.address);
      assert.ok((await list(a.token)).includes(created));
      assert.ok(!(await list(b.token)).includes(created));
      assert.ok(!(await list()).includes(created));
    });

    await check("another wallet cannot make the agent pay", async () => {
      const r = await post("/api/agent/pay", { agent: created, recipient: bob.publicKey.toBase58(), amountSol: "0.01" }, b.token);
      assert.equal(r.status, 403);
    });

    await check("the creator gets 'no leash' (not access denied) for its own agent", async () => {
      const r = await post("/api/agent/pay", { agent: created, recipient: bob.publicKey.toBase58(), amountSol: "0.01" }, a.token);
      assert.equal(r.status, 404);
    });

    await check("malformed input is rejected", async () => {
      for (const body of [
        { agent: "../../etc/passwd", recipient: bob.publicKey.toBase58(), amountSol: "0.01" },
        { agent: created, recipient: "not-a-key", amountSol: "0.01" },
        { agent: created, recipient: bob.publicKey.toBase58(), amountSol: "1e9" },
        { agent: created, recipient: bob.publicKey.toBase58(), amountSol: "99999999999" },
        { agent: created, recipient: bob.publicKey.toBase58(), amountSol: "0" },
      ]) {
        assert.equal((await post("/api/agent/pay", body, a.token)).status, 400, JSON.stringify(body));
      }
    });

    await check("the AI route requires a session", async () => {
      assert.equal((await post("/api/agent/understand", { text: "pay 0.01 SOL" })).status, 401);
    });

    await check("activity and agent names require a session and only return the caller's data", async () => {
      const get = async (path: string, token?: string) => {
        const res = await fetch(`${APP}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
        return { status: res.status, data: await res.json().catch(() => ({})) };
      };
      assert.equal((await get("/api/activity")).status, 401);
      assert.equal((await get("/api/agent-names")).status, 401);
      assert.equal((await post("/api/activity", { agent: created, signature: "5".repeat(88) })).status, 401);
      const mine = await get("/api/activity", a.token);
      assert.equal(mine.status, 200);
      // Without Supabase configured the app keeps working and simply reports storage as off.
      if (mine.data.enabled === false) assert.deepEqual(mine.data.entries, []);
    });

    await check("voice and invoice routes require a session and validate input", async () => {
      const raw = (path: string, body: BodyInit, type: string, token?: string) => fetch(`${APP}${path}`, {
        method: "POST", headers: { "content-type": type, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body,
      }).then((r) => r.status);
      assert.equal(await raw("/api/voice/transcribe", new Uint8Array(2000), "audio/webm"), 401);
      assert.equal((await post("/api/voice/speak", { text: "hello" })).status, 401);
      assert.equal((await post("/api/agent/invoice", { url: "https://example.com/invoice" })).status, 401);
      const agents = await (await fetch(`${APP}/api/agents`)).json();
      if (agents.voiceEnabled) {
        assert.equal(await raw("/api/voice/transcribe", new Uint8Array(2000), "text/plain", a.token), 415);
        assert.equal(await raw("/api/voice/transcribe", new Uint8Array(3 * 1024 * 1024), "audio/webm", a.token), 413);
        assert.equal((await post("/api/voice/speak", { text: "x".repeat(401) }, a.token)).status, 400);
      } else {
        assert.equal((await post("/api/voice/speak", { text: "hello" }, a.token)).status, 503);
      }
      if (agents.invoiceEnabled) {
        for (const url of ["http://localhost:3000/invoice/demo", "file:///etc/passwd", "https://u:p@example.com/"]) {
          assert.equal((await post("/api/agent/invoice", { url }, a.token)).status, 400, url);
        }
      } else {
        assert.equal((await post("/api/agent/invoice", { url: "https://example.com/" }, a.token)).status, 503);
      }
    });
  } finally {
    if (created) {
      await rm(join(KEYS_DIR, `${created}.json`), { force: true });
      await rm(join(KEYS_DIR, `${created}.meta.json`), { force: true });
      await removeStoredAgent(created);
    }
  }
  console.log(`\n${passed} security checks passed`);
}

main().catch((err) => { console.error("FAILED:", err.message); process.exit(1); });
