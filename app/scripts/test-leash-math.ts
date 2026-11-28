// Checks the dashboard's leash math with realistic and large balances (no network needed).
// Usage (from app/): npm test
import { Keypair } from "@solana/web3.js";
import BN from "bn.js";
import assert from "node:assert/strict";
import {
  HOUR_SECONDS, nextRelease, paymentWarnings, remaining24h, spendable, spentLast24h, tension, WINDOW_HOURS, type LeashState,
} from "../src/components/LeashStatus";
import { decodeLeash, lamportsToSol, LEASH_ACCOUNT_SIZE, readOnlyProgram, solToLamports } from "../src/lib/leash";
import { Connection } from "@solana/web3.js";
import { formatWhen, whenPhrase } from "../src/lib/time";

const RENT = 1_670_000;
const NOW = 1_800_000_000;
const HOUR = Math.floor(NOW / HOUR_SECONDS);
const shop = Keypair.generate().publicKey;
const stranger = Keypair.generate().publicKey.toBase58();

/** `spends`: [hours ago, SOL] recorded in the rolling-limit slots. */
function leash(o: { daily: string; perTx: string; balance: string; spends?: [number, string][]; paused?: boolean }): LeashState {
  const slots = Array.from({ length: WINDOW_HOURS }, () => new BN(0));
  for (const [ago, sol] of o.spends ?? []) {
    const i = (HOUR - ago) % WINDOW_HOURS;
    slots[i] = slots[i].add(solToLamports(sol));
  }
  return {
    address: Keypair.generate().publicKey,
    account: {
      owner: Keypair.generate().publicKey,
      agent: Keypair.generate().publicKey,
      dailyLimit: solToLamports(o.daily),
      perTxLimit: solToLamports(o.perTx),
      spentToday: new BN(0),
      windowStart: new BN(NOW),
      paused: o.paused ?? false,
      allowlist: [shop],
      bump: 255,
      hourlySpent: slots,
      lastHour: new BN(HOUR),
    },
    balance: Number(solToLamports(o.balance).toString()) + RENT,
    rentMin: RENT,
    now: NOW,
  };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

check("bn.js gtn() throws on a 0.3 SOL balance (why BN-to-BN comparisons are required)", () => {
  assert.throws(() => new BN(1).gtn(300_000_000), /Number is too big/);
});

const real = leash({ daily: "0.5", perTx: "0.1", balance: "0.3", spends: [[3, "0.15"], [20, "0.05"]] });

check("realistic leash: rolling 24h values", () => {
  assert.equal(lamportsToSol(spentLast24h(real)), "0.2");
  assert.equal(lamportsToSol(remaining24h(real)), "0.3");
  assert.equal(spendable(real), 300_000_000);
  assert.equal(tension(real), 0.4);
  const r = nextRelease(real)!;
  assert.equal(lamportsToSol(r.amount), "0.05");
  assert.equal(r.at.getTime(), (HOUR - 20 + WINDOW_HOURS) * HOUR_SECONDS * 1000);
});

check("window boundary matches the program: 24 hours back counts, older does not", () => {
  const s = leash({ daily: "0.5", perTx: "0.1", balance: "0.3", spends: [[24, "0.1"], [0, "0.05"]] });
  assert.equal(lamportsToSol(spentLast24h(s)), "0.15");
  // Same slots read one hour later: the slot from 24 hours back has left the window.
  assert.equal(lamportsToSol(spentLast24h({ ...s, now: s.now + HOUR_SECONDS })), "0.05");
});

check("realistic leash: warnings for every case, no exceptions", () => {
  assert.deepEqual(paymentWarnings(real, "0.05", shop.toBase58()), []);
  assert.deepEqual(paymentWarnings(real, "0.05", stranger), ["This address isn't on your allowlist."]);
  assert.match(paymentWarnings(real, "0.2", shop.toBase58())[0], /per-payment limit of 0.1 SOL/);
  assert.deepEqual(paymentWarnings(leash({ daily: "0.5", perTx: "0.1", balance: "0.3", spends: [[1, "0.45"]] }), "0.1", shop.toBase58()),
    ["Only 0.05 SOL is left in the last 24 hours."]);
  assert.deepEqual(paymentWarnings(leash({ daily: "0.5", perTx: "0.4", balance: "0.3" }), "0.35", shop.toBase58()),
    ["The leash doesn't hold enough SOL."]);
  assert.deepEqual(paymentWarnings(leash({ daily: "0.5", perTx: "0.1", balance: "0.3", paused: true }), "0.05", shop.toBase58()),
    ["The agent is paused."]);
  assert.deepEqual(paymentWarnings(real, "not a number", shop.toBase58()), []);
});

check("large leash (5,000 SOL balance, 1,000 SOL daily): no overflow", () => {
  const big = leash({ daily: "1000", perTx: "250", balance: "5000", spends: [[2, "999.5"]] });
  assert.equal(spendable(big), 5_000_000_000_000);
  assert.equal(lamportsToSol(remaining24h(big)), "0.5");
  assert.equal(tension(big), 0.999);
  assert.deepEqual(paymentWarnings(big, "1", shop.toBase58()), ["Only 0.5 SOL is left in the last 24 hours."]);
});

check("an idle leash (no spend in the window) is fully available", () => {
  const idle = leash({ daily: "0.5", perTx: "0.1", balance: "0.3" });
  assert.equal(spentLast24h(idle).toString(), "0");
  assert.equal(tension(idle), 0);
  assert.equal(nextRelease(idle), null);
});

check("accounts in the previous layout are decoded and flagged legacy", () => {
  const program = readOnlyProgram(new Connection("http://127.0.0.1:1"));
  const legacyLen = LEASH_ACCOUNT_SIZE - 25 * 8 - 8;
  const data = new Uint8Array(legacyLen);
  const v = new DataView(data.buffer);
  data.set(Keypair.generate().publicKey.toBytes(), 8);
  data.set(Keypair.generate().publicKey.toBytes(), 40);
  v.setBigUint64(72, BigInt(500_000_000), true);
  v.setBigUint64(80, BigInt(100_000_000), true);
  v.setUint32(105, 1, true);
  data.set(shop.toBytes(), 109);
  const { account, legacy } = decodeLeash(program, data);
  assert.equal(legacy, true);
  assert.equal(lamportsToSol(account.dailyLimit), "0.5");
  assert.equal(account.allowlist[0].toBase58(), shop.toBase58());
});

check("release times name the day when it is not today", () => {
  const now = new Date(2026, 10, 28, 15, 0);
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);
  assert.equal(formatWhen(at(28, 23), now, "en-US"), "11:00 PM");
  assert.equal(formatWhen(at(29, 23), now, "en-US"), "tomorrow at 11:00 PM");
  assert.equal(formatWhen(at(27, 9, 5), now, "en-US"), "yesterday at 9:05 AM");
  assert.equal(formatWhen(at(30, 8), now, "en-US"), "Mon, Nov 30 at 8:00 AM");
  assert.equal(formatWhen(new Date(2027, 0, 2, 8), now, "en-US"), "Sat, Jan 2, 2027 at 8:00 AM");
  assert.equal(whenPhrase(at(28, 23), now, "en-US"), "at 11:00 PM");
  assert.equal(whenPhrase(at(29, 0, 30), now, "en-US"), "tomorrow at 12:30 AM");
  assert.equal(whenPhrase(at(30, 8), now, "en-US"), "on Mon, Nov 30 at 8:00 AM");
});

console.log(`\n${passed} checks passed`);
