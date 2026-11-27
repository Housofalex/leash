// Checks the dashboard's leash math with realistic and large balances (no network needed).
// Usage (from app/): npm test
import { Keypair } from "@solana/web3.js";
import BN from "bn.js";
import assert from "node:assert/strict";
import {
  effectiveSpent, paymentWarnings, remainingToday, resetTime, spendable, tension, type LeashState,
} from "../src/components/LeashStatus";
import { lamportsToSol, solToLamports } from "../src/lib/leash";

const RENT = 1_670_000;
const shop = Keypair.generate().publicKey;
const stranger = Keypair.generate().publicKey.toBase58();

function leash(o: { daily: string; perTx: string; spent: string; balance: string; paused?: boolean; ageSec?: number }): LeashState {
  const now = 1_800_000_000;
  return {
    address: Keypair.generate().publicKey,
    account: {
      owner: Keypair.generate().publicKey,
      agent: Keypair.generate().publicKey,
      dailyLimit: solToLamports(o.daily),
      perTxLimit: solToLamports(o.perTx),
      spentToday: solToLamports(o.spent),
      windowStart: new BN(now - (o.ageSec ?? 3600)),
      paused: o.paused ?? false,
      allowlist: [shop],
      bump: 255,
    },
    balance: Number(solToLamports(o.balance).toString()) + RENT,
    rentMin: RENT,
    now,
  };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

// The original bug: bn.js gtn() rejects numbers >= 2^26, i.e. any balance above ~0.067 SOL.
check("bn.js gtn() throws on a 0.3 SOL balance (why BN-to-BN comparisons are required)", () => {
  assert.throws(() => new BN(1).gtn(300_000_000), /Number is too big/);
});

const real = leash({ daily: "0.5", perTx: "0.1", spent: "0.2", balance: "0.3" });

check("realistic leash: helpers return correct values", () => {
  assert.equal(lamportsToSol(effectiveSpent(real)), "0.2");
  assert.equal(lamportsToSol(remainingToday(real)), "0.3");
  assert.equal(spendable(real), 300_000_000);
  assert.equal(tension(real), 0.4);
  assert.ok(resetTime(real) instanceof Date);
});

check("realistic leash: warnings for every case, no exceptions", () => {
  assert.deepEqual(paymentWarnings(real, "0.05", shop.toBase58()), []);
  assert.deepEqual(paymentWarnings(real, "0.05", stranger), ["This address isn't on your allowlist."]);
  assert.match(paymentWarnings(real, "0.2", shop.toBase58())[0], /per-payment limit of 0.1 SOL/);
  assert.deepEqual(paymentWarnings(leash({ daily: "0.5", perTx: "0.1", spent: "0.45", balance: "0.3" }), "0.1", shop.toBase58()),
    ["Only 0.05 SOL is left for today."]);
  assert.deepEqual(paymentWarnings(leash({ daily: "0.5", perTx: "0.4", spent: "0", balance: "0.3" }), "0.35", shop.toBase58()),
    ["The leash doesn't hold enough SOL."]);
  assert.deepEqual(paymentWarnings(leash({ daily: "0.5", perTx: "0.1", spent: "0", balance: "0.3", paused: true }), "0.05", shop.toBase58()),
    ["The agent is paused."]);
  assert.deepEqual(paymentWarnings(real, "not a number", shop.toBase58()), []);
});

check("large leash (5,000 SOL balance, 1,000 SOL daily): no overflow", () => {
  const big = leash({ daily: "1000", perTx: "250", spent: "999.5", balance: "5000" });
  assert.equal(spendable(big), 5_000_000_000_000);
  assert.equal(lamportsToSol(remainingToday(big)), "0.5");
  assert.equal(tension(big), 0.999);
  assert.deepEqual(paymentWarnings(big, "1", shop.toBase58()), ["Only 0.5 SOL is left for today."]);
  assert.deepEqual(paymentWarnings(leash({ daily: "1000", perTx: "1000", spent: "0", balance: "5000" }), "900", shop.toBase58()), []);
});

check("daily window older than 24 h counts as nothing spent", () => {
  const old = leash({ daily: "0.5", perTx: "0.1", spent: "0.5", balance: "0.3", ageSec: 25 * 3600 });
  assert.equal(effectiveSpent(old).toString(), "0");
  assert.equal(tension(old), 0);
  assert.equal(resetTime(old), null);
});

console.log(`\n${passed} checks passed`);
