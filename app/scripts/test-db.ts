// Runs the Supabase migration in an in-memory Postgres (PGlite) and checks the rate limiter,
// the AI budget, the table constraints and that the public roles cannot touch anything.
// Usage (from app/): npm run test:db
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(__dirname, "..", "..", "supabase", "migrations");
export const MIGRATIONS = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort().map((f) => join(DIR, f));
const runAll = async (db: PGlite) => { for (const m of MIGRATIONS) await db.exec(readFileSync(m, "utf8")); };

/** A fresh database with Supabase's roles and every Leash migration applied in order. */
export async function migratedDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await runAll(db);
  return db;
}

let passed = 0;
async function check(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

async function main() {
  const db = await migratedDb();
  const owner = "11111111111111111111111111111111";
  const k1 = "a".repeat(64), k2 = "b".repeat(64), k3 = "c".repeat(64);

  await check("the migrations can be run twice", async () => {
    await runAll(db);
  });

  await db.exec("set role service_role");

  await check("the rate limiter allows `limit` hits per window, then reports the wait", async () => {
    const hits = [];
    for (let i = 0; i < 4; i++) hits.push((await db.query<{ allowed: boolean; retry_after_ms: number }>("select * from public.leash_rate_limit($1, 3, 60000)", [k1])).rows[0]);
    assert.deepEqual(hits.map((h) => h.allowed), [true, true, true, false]);
    assert.ok(hits[3].retry_after_ms > 58_000 && hits[3].retry_after_ms <= 60_000);
    await db.query("update public.rate_limits set reset_at = now() - interval '1 second' where key = $1", [k1]);
    assert.equal((await db.query<{ allowed: boolean }>("select * from public.leash_rate_limit($1, 3, 60000)", [k1])).rows[0].allowed, true);
  });

  await check("the AI budget takes from every key or from none", async () => {
    const take = async () => (await db.query<{ ok: boolean }>("select public.leash_take_budget($1, $2, 86400000) as ok", [[k2, k3], [5, 2]])).rows[0].ok;
    assert.deepEqual([await take(), await take(), await take()], [true, true, false]);
    const rows = (await db.query<{ count: number }>("select count from public.rate_limits where key in ($1, $2) order by key", [k2, k3])).rows;
    assert.deepEqual(rows.map((r) => r.count), [2, 2]);
  });

  await check("activity rows are validated and signatures are unique", async () => {
    const sig = "5".repeat(88);
    await db.query("insert into public.activity (owner, agent, kind, result, amount_lamports, signature) values ($1, $1, 'payment', 'ok', 100, $2)", [owner, sig]);
    await assert.rejects(db.query("insert into public.activity (owner, kind, result, signature) values ($1, 'payment', 'ok', $2)", [owner, sig]));
    await assert.rejects(db.query("insert into public.activity (owner, kind, result) values ('not-an-address', 'payment', 'ok')"));
    await assert.rejects(db.query("insert into public.activity (owner, kind, result) values ($1, 'steal', 'ok')", [owner]));
    await assert.rejects(db.query("insert into public.activity (owner, kind, result, amount_lamports) values ($1, 'deposit', 'ok', -1)", [owner]));
    await db.query("insert into public.activity (owner, kind, result) values ($1, 'agent_created', 'ok'), ($1, 'agent_created', 'ok')", [owner]);
  });

  await check("agent names are limited to 32 characters and hex colors", async () => {
    await db.query("insert into public.agent_names (owner, agent, name, color, kind) values ($1, $1, 'Shopper', '#14f195', 'managed')", [owner]);
    await assert.rejects(db.query("insert into public.agent_names (owner, agent, name, color, kind) values ($1, $1, $2, '#14f195', 'managed')", [owner, "x".repeat(33)]));
    await assert.rejects(db.query("insert into public.agent_names (owner, agent, name, color, kind) values ($1, $1, 'a', 'red', 'managed')", [owner]));
  });

  await check("managed agent keys must be in the encrypted format", async () => {
    await db.query("insert into public.managed_agents (address, owner, secret_enc) values ($1, $1, $2)", [owner, `v1:${"A".repeat(123)}`]);
    await assert.rejects(db.query("insert into public.managed_agents (address, owner, secret_enc) values ($1, $2, $3)",
      ["22222222222222222222222222222222", owner, JSON.stringify(Array(64).fill(1))]), /check/);
  });

  await check("cleanup removes expired sign-in state", async () => {
    await db.query("insert into public.sessions (id, owner, expires_at) values ($1, $2, now() - interval '1 minute'), ($3, $2, now() + interval '1 hour')", ["0".repeat(32), owner, "1".repeat(32)]);
    await db.query("select public.leash_cleanup()");
    assert.deepEqual((await db.query<{ id: string }>("select id from public.sessions")).rows.map((r) => r.id), ["1".repeat(32)]);
  });

  await check("the anon and authenticated roles can read, write and call nothing", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`reset role; set role ${role}`);
      for (const table of ["activity", "agent_names", "auth_challenges", "sessions", "rate_limits", "managed_agents"]) {
        await assert.rejects(db.query(`select * from public.${table}`), /permission denied/, `${role} read ${table}`);
      }
      await assert.rejects(db.query("insert into public.sessions (id, owner, expires_at) values ($1, $2, now())", ["2".repeat(32), owner]), /permission denied/);
      await assert.rejects(db.query("select * from public.leash_rate_limit($1, 3, 60000)", [k1]), /permission denied/);
      await assert.rejects(db.query("select public.leash_take_budget($1, $2, 1000)", [[k1], [1]]), /permission denied/);
      await assert.rejects(db.query("select public.leash_cleanup()"), /permission denied/);
    }
    await db.exec("reset role");
  });

  await check("row level security is enabled on every table", async () => {
    const rows = (await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'")).rows;
    assert.equal(rows.length, 6);
    for (const r of rows) assert.ok(r.relrowsecurity, `${r.relname} has RLS off`);
  });

  console.log(`\n${passed} checks passed`);
}

if (require.main === module) main().catch((err) => { console.error(err); process.exit(1); });
