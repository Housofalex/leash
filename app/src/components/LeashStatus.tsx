// Leash state type and derived values.
import type { IdlAccounts } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Leash } from "@/lib/idl/leash";
import { DAY_SECONDS, lamportsToSol, solToLamports } from "@/lib/leash";

// Decoded Leash account plus values read alongside it.
export type LeashState = {
  address: PublicKey;
  account: IdlAccounts<Leash>["leash"];
  balance: number;  // lamports
  rentMin: number;  // rent-exempt minimum, lamports
  now: number;      // read time (unix seconds)
};

// spent_today as the program sees it: 0 once the 24h window has elapsed.
export function effectiveSpent(state: LeashState): BN {
  const windowAge = state.now - state.account.windowStart.toNumber();
  return windowAge >= DAY_SECONDS ? new BN(0) : state.account.spentToday;
}

// Lamports above the rent-exempt minimum.
export function spendable(state: LeashState): number {
  return Math.max(0, state.balance - state.rentMin);
}

// When today's window ends (or null if it already ended and restarts with the next payment).
export function resetTime(state: LeashState): Date | null {
  const end = (state.account.windowStart.toNumber() + DAY_SECONDS) * 1000;
  return end <= state.now * 1000 ? null : new Date(end);
}

// 0 = nothing spent today, 1 = daily limit used up (drives how tight the cord is).
export function tension(state: LeashState): number {
  const daily = state.account.dailyLimit;
  if (daily.isZero()) return 1;
  return Math.min(1, effectiveSpent(state).muln(1000).div(daily).toNumber() / 1000);
}

/** Lamports still allowed today (never negative). */
export function remainingToday(state: LeashState): BN {
  return BN.max(new BN(0), state.account.dailyLimit.sub(effectiveSpent(state)));
}

/**
 * Client-side hints shown before the owner confirms a payment. Enforcement happens on-chain.
 * All comparisons are BN-to-BN: bn.js `*n` helpers (gtn, ltn, ...) only accept values
 * below 2^26 lamports (~0.067 SOL) and throw on real balances.
 */
export function paymentWarnings(state: LeashState, amountSol: string, recipient: string): string[] {
  const warnings: string[] = [];
  let amount: BN | null = null;
  try { amount = solToLamports(amountSol); } catch { /* reported by the server */ }
  const { account } = state;
  const left = remainingToday(state);
  if (account.paused) warnings.push("The agent is paused.");
  if (!account.allowlist.some((a) => a.toBase58() === recipient)) warnings.push("This address isn't on your allowlist.");
  if (amount && amount.gt(account.perTxLimit)) warnings.push(`It's above the per-payment limit of ${lamportsToSol(account.perTxLimit)} SOL.`);
  else if (amount && amount.gt(left)) warnings.push(`Only ${lamportsToSol(left)} SOL is left for today.`);
  else if (amount && amount.gt(new BN(spendable(state)))) warnings.push("The leash doesn't hold enough SOL.");
  return warnings;
}
