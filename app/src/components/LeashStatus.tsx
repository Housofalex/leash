// Types and small helpers about a Leash's live state.
// (The visual part is now the leash stage and the rules list in the dashboard.)
import type { IdlAccounts } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Leash } from "@/lib/idl/leash";
import { DAY_SECONDS } from "@/lib/leash";

// The decoded Leash account, plus a few numbers we read next to it.
export type LeashState = {
  address: PublicKey;
  account: IdlAccounts<Leash>["leash"];
  balance: number;  // all lamports in the account
  rentMin: number;  // lamports that must stay (rent-exempt minimum)
  now: number;      // when we read it (unix seconds), used for the 24h window
};

// "spent today" as the program will see it: if 24h passed, it is really 0 again.
export function effectiveSpent(state: LeashState): BN {
  const windowAge = state.now - state.account.windowStart.toNumber();
  return windowAge >= DAY_SECONDS ? new BN(0) : state.account.spentToday;
}

// How much SOL the agent can actually use (everything above the rent minimum).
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
