// Types and helpers for a leash's live state.
import type { IdlAccounts } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Leash } from "@/lib/idl/leash";
import { DAY_SECONDS, lamportsToSol, solToLamports } from "@/lib/leash";

export const HOUR_SECONDS = 3600;
export const WINDOW_HOURS = 25; // hourly slots on-chain: the current hour and the 24 before it

export type LeashState = {
  address: PublicKey;
  account: IdlAccounts<Leash>["leash"];
  balance: number;  // lamports
  rentMin: number;  // rent-exempt minimum, lamports
  now: number;      // read time (unix seconds)
  legacy?: boolean; // created with the previous layout; must be upgraded before the agent can pay
};

/** Hour index of each slot, given the hour of the latest update (slot index = hour % 25). */
function slotHour(lastHour: number, slot: number): number {
  return lastHour - (((lastHour - slot) % WINDOW_HOURS) + WINDOW_HOURS) % WINDOW_HOURS;
}

/**
 * Lamports counted against the rolling 24-hour limit right now: every hourly slot from the
 * last 24 hours (and the current hour), exactly as the program counts it at the next payment.
 */
export function spentLast24h(state: LeashState): BN {
  const a = state.account;
  if (state.legacy) {
    return state.now - a.windowStart.toNumber() >= DAY_SECONDS ? new BN(0) : a.spentToday;
  }
  const current = Math.floor(state.now / HOUR_SECONDS);
  const last = a.lastHour.toNumber();
  return a.hourlySpent.reduce((sum: BN, v: BN, i: number) => (slotHour(last, i) >= current - 24 ? sum.add(v) : sum), new BN(0));
}

/** When the oldest counted spend leaves the window, and how much frees up then. */
export function nextRelease(state: LeashState): { at: Date; amount: BN } | null {
  if (state.legacy) return null;
  const a = state.account;
  const current = Math.floor(state.now / HOUR_SECONDS);
  const last = a.lastHour.toNumber();
  let oldest: number | null = null;
  a.hourlySpent.forEach((v: BN, i: number) => {
    const h = slotHour(last, i);
    if (!v.isZero() && h >= current - 24 && (oldest === null || h < oldest)) oldest = h;
  });
  if (oldest === null) return null;
  const hour = oldest;
  const amount = a.hourlySpent.reduce((sum: BN, v: BN, i: number) => (slotHour(last, i) === hour ? sum.add(v) : sum), new BN(0));
  return { at: new Date((hour + WINDOW_HOURS) * HOUR_SECONDS * 1000), amount };
}

/** Spendable lamports (balance above the rent-exempt minimum). */
export function spendable(state: LeashState): number {
  return Math.max(0, state.balance - state.rentMin);
}

/** 0 = nothing spent in the last 24 hours, 1 = daily limit used up (drives the rope tension). */
export function tension(state: LeashState): number {
  const daily = state.account.dailyLimit;
  if (daily.isZero()) return 1;
  return Math.min(1, spentLast24h(state).muln(1000).div(daily).toNumber() / 1000);
}

/** Lamports still allowed in the rolling 24-hour window (never negative). */
export function remaining24h(state: LeashState): BN {
  return BN.max(new BN(0), state.account.dailyLimit.sub(spentLast24h(state)));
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
  const left = remaining24h(state);
  if (state.legacy) warnings.push("This leash must be upgraded before the agent can pay.");
  if (account.paused) warnings.push("The agent is paused.");
  if (!account.allowlist.some((a) => a.toBase58() === recipient)) warnings.push("This address isn't on your allowlist.");
  if (amount && amount.gt(account.perTxLimit)) warnings.push(`It's above the per-payment limit of ${lamportsToSol(account.perTxLimit)} SOL.`);
  else if (amount && amount.gt(left)) warnings.push(`Only ${lamportsToSol(left)} SOL is left in the last 24 hours.`);
  else if (amount && amount.gt(new BN(spendable(state)))) warnings.push("The leash doesn't hold enough SOL.");
  return warnings;
}
