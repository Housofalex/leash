// End-to-end checks of the Supabase-backed storage against the running app.
// 1. npx tsx scripts/mock-supabase.ts
// 2. SUPABASE_URL=http://127.0.0.1:54329 SUPABASE_SECRET_KEY=sb_secret_local_test npm run dev
// 3. npm run test:storage
// Against the real project configured in .env.local (app started with it): npm run test:storage -- --real
// Test rows are deleted at the end; key values are never printed.
import { Keypair } from "@solana/web3.js";
import assert from "node:assert/strict";
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const REAL = process.argv.includes("--real");

function envLocal(name: string): string {
  const text = readFileSync(join(__dirname, "..", ".env.local"), "utf8");
  return text.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1]?.trim() ?? "";
}
const MOCK = REAL ? envLocal("SUPABASE_URL").replace(/\/+$/, "") : process.env.MOCK_SUPABASE_URL ?? "http://127.0.0.1:54329";
const MOCK_KEY = REAL ? envLocal("SUPABASE_SECRET_KEY") : "sb_secret_local_test";

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(`${APP}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function mock<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${MOCK}/rest/v1/${path}`, {
    method,
    headers: { apikey: MOCK_KEY, "content-type": "application/json", ...(MOCK_KEY.startsWith("eyJ") ? { authorization: `Bearer ${MOCK_KEY}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`storage ${method} ${path.split("?")[0]} failed: ${res.status}`);
  return (text ? JSON.parse(text) : null) as T;
}

function signWith(kp: Keypair, message: string): string {
  const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.slice(0, 32))]);
  return sign(null, Buffer.from(message, "utf8"), createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" })).toString("base64");
}

async function signIn(kp: Keypair) {
  const owner = kp.publicKey.toBase58();
  const ch = await call("POST", "/api/auth/challenge", { owner });
  assert.equal(ch.status, 200, JSON.stringify(ch.data));
  const v = await call("POST", "/api/auth/verify", { owner, nonce: ch.data.nonce, signature: signWith(kp, ch.data.message) });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  return { token: v.data.token as string, challenge: ch.data as { nonce: string; message: string } };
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
  const agentA = Keypair.generate().publicKey.toBase58();
  const agentB = Keypair.generate().publicKey.toBase58();

  await check("the app reports that storage is on", async () => {
    const r = await call("GET", "/api/agents");
    assert.equal(r.data.storage, true, "start the app with the mock Supabase env vars");
  });

  try {
    await run(alice, bob, agentA, agentB);
  } finally {
    // Remove everything the test wallets left behind (rate-limit rows are hashed and expire).
    for (const kp of [alice, bob]) {
      const owner = kp.publicKey.toBase58();
      for (const table of ["activity", "agent_names", "sessions", "auth_challenges", "managed_agents"]) {
        await mock("DELETE", `${table}?owner=eq.${owner}`).catch((err) => {
          if (!/ 404$/.test(err.message)) console.error("cleanup:", err.message);
        });
      }
    }
  }
  console.log(`\n${passed} checks passed${REAL ? " (real Supabase project, test rows removed)" : ""}`);
}

async function run(alice: Keypair, bob: Keypair, agentA: string, agentB: string) {
  const a = await signIn(alice);
  const b = await signIn(bob);

  await check("sign-in challenges are stored, used once and then deleted", async () => {
    const replay = await call("POST", "/api/auth/verify", {
      owner: alice.publicKey.toBase58(), nonce: a.challenge.nonce, signature: signWith(alice, a.challenge.message),
    });
    assert.equal(replay.status, 401);
    const left = await mock<unknown[]>("GET", `auth_challenges?nonce=eq.${a.challenge.nonce}`);
    assert.equal(left.length, 0);
  });

  await check("sessions are stored server-side and checked on every request", async () => {
    const rows = await mock<{ owner: string }[]>("GET", `sessions?owner=eq.${alice.publicKey.toBase58()}`);
    assert.equal(rows.length, 1);
    assert.equal((await call("GET", "/api/activity", undefined, a.token)).status, 200);
    assert.equal((await call("GET", "/api/activity")).status, 401);
    assert.equal((await call("GET", "/api/activity", undefined, `${a.token}x`)).status, 401);
  });

  await check("agent names are saved per wallet and validated", async () => {
    assert.equal((await call("PUT", "/api/agent-names", { agent: agentA, name: "Shopper", color: "#14f195", kind: "managed" })).status, 401);
    assert.equal((await call("PUT", "/api/agent-names", { agent: agentA, name: "  Shopper  ", color: "#14f195", kind: "managed" }, a.token)).status, 200);
    assert.equal((await call("PUT", "/api/agent-names", { agent: agentA, name: "Renamed", color: "#00d4ff", kind: "managed" }, a.token)).status, 200);
    assert.equal((await call("PUT", "/api/agent-names", { agent: agentA, name: "x".repeat(33), color: "#00d4ff", kind: "managed" }, a.token)).status, 400);
    assert.equal((await call("PUT", "/api/agent-names", { agent: agentA, name: "ok", color: "red", kind: "managed" }, a.token)).status, 400);
    assert.equal((await call("PUT", "/api/agent-names", { agent: "nope", name: "ok", color: "#000000", kind: "managed" }, a.token)).status, 400);
    const mine = await call("GET", "/api/agent-names", undefined, a.token);
    assert.deepEqual(mine.data.names, [{ agent: agentA, name: "Renamed", color: "#00d4ff", kind: "managed" }]);
    const theirs = await call("GET", "/api/agent-names", undefined, b.token);
    assert.deepEqual(theirs.data.names, []);
    assert.equal((await call("DELETE", `/api/agent-names?agent=${agentA}`, undefined, b.token)).status, 200);
    assert.equal((await call("GET", "/api/agent-names", undefined, a.token)).data.names.length, 1, "bob cannot delete alice's name");
    assert.equal((await call("DELETE", `/api/agent-names?agent=${agentA}`, undefined, a.token)).status, 200);
    assert.equal((await call("GET", "/api/agent-names", undefined, a.token)).data.names.length, 0);
  });

  await check("each wallet only sees its own activity, filterable by agent", async () => {
    const owner = alice.publicKey.toBase58();
    await mock("POST", "activity", [
      { owner, agent: agentA, kind: "payment", result: "ok", amount_lamports: 100000000, recipient: agentB, reason: null, signature: "2".repeat(88) },
      { owner, agent: agentB, kind: "payment", result: "blocked", amount_lamports: 900000000, recipient: agentA, reason: "OverTxLimit", signature: "3".repeat(88) },
      { owner: bob.publicKey.toBase58(), agent: agentA, kind: "deposit", result: "ok", amount_lamports: 1, recipient: null, reason: null, signature: "4".repeat(88) },
    ]);
    const all = await call("GET", "/api/activity", undefined, a.token);
    assert.equal(all.data.enabled, true);
    assert.equal(all.data.entries.length, 2);
    const onlyA = await call("GET", `/api/activity?agent=${agentA}`, undefined, a.token);
    assert.deepEqual(onlyA.data.entries.map((e: { signature: string }) => e.signature), ["2".repeat(88)]);
    assert.equal(onlyA.data.entries[0].amountLamports, "100000000");
    const bobs = await call("GET", "/api/activity", undefined, b.token);
    assert.deepEqual(bobs.data.entries.map((e: { kind: string }) => e.kind), ["deposit"]);
    assert.equal((await call("GET", "/api/activity?agent=bad", undefined, a.token)).status, 400);
  });

  await check("managed agent keys are stored encrypted and only usable by their owner", async () => {
    const created = await call("POST", "/api/agents", {}, a.token);
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const address = created.data.address as string;
    // A missing table (second migration not run yet) means the app uses the file key store.
    const rows = await mock<{ owner: string; secret_enc: string }[]>("GET", `managed_agents?select=owner,secret_enc&address=eq.${address}`).catch(() => []);
    if (rows.length === 0) {
      // File key store (no AGENT_KEYS_ENCRYPTION_KEY): remove the test key files.
      const dir = process.env.AGENT_KEYS_DIR || join(homedir(), ".config", "leash", "agents");
      await rm(join(dir, `${address}.json`), { force: true });
      await rm(join(dir, `${address}.meta.json`), { force: true });
      console.log("    (file key store in use; set AGENT_KEYS_ENCRYPTION_KEY to test the database key store)");
      return;
    }
    assert.equal(rows[0].owner, alice.publicKey.toBase58());
    assert.match(rows[0].secret_enc, /^v1:[A-Za-z0-9_-]+$/);
    assert.ok(!rows[0].secret_enc.includes("["), "no plain key array");
    const list = async (token: string) => ((await call("GET", "/api/agents", undefined, token)).data.agents as { address: string }[]).map((x) => x.address);
    assert.ok((await list(a.token)).includes(address));
    assert.ok(!(await list(b.token)).includes(address));
    const pay = (token: string) => call("POST", "/api/agent/pay", { agent: address, recipient: agentB, amountSol: "0.01" }, token);
    assert.equal((await pay(b.token)).status, 403, "another wallet cannot use the key");
    assert.equal((await pay(a.token)).status, 404, "owner's key decrypts; no leash yet");
  });

  await check("made-up transactions are not logged as owner actions", async () => {
    const fake = await call("POST", "/api/activity", { agent: agentA, signature: "5".repeat(88) }, a.token);
    assert.equal(fake.status, 422);
    assert.equal((await call("POST", "/api/activity", { agent: agentA, signature: "short" }, a.token)).status, 400);
    assert.equal((await call("POST", "/api/activity", { agent: agentA, signature: "5".repeat(88) })).status, 401);
  });

  await check("rate limits are counted in the database, under hashed keys only", async () => {
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) {
      limited = (await call("POST", "/api/auth/challenge", { owner: alice.publicKey.toBase58() })).status === 429;
    }
    assert.ok(limited, "auth endpoint should hit its limit");
    const keys = await mock<{ key: string }[]>("GET", "rate_limits?select=key");
    assert.ok(keys.length > 0);
    for (const { key } of keys) assert.match(key, /^[0-9a-f]{64}$/);
  });

  await check("no IP addresses are stored anywhere", async () => {
    const dump = JSON.stringify(await Promise.all(
      ["activity", "agent_names", "auth_challenges", "sessions", "rate_limits"].map((t) => mock("GET", `${t}?select=*`))));
    assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b|::1|local\b/.test(dump), "found something that looks like an IP");
  });
}

main().catch((err) => { console.error(err); process.exit(1); });
