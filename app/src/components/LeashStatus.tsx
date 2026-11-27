// Leash state type and derived values.
import type { IdlAccounts } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Leash } from "@/lib/idl/leash";
import { DAY_SECONDS } from "@/lib/leash";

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
