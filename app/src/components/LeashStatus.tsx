"use client";
// Shows the live state of a Leash: money, limits, today's spending, paused, allowlist.
import type { IdlAccounts } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Leash } from "@/lib/idl/leash";
import { DAY_SECONDS, explorerAddress, lamportsToSol } from "@/lib/leash";
import { Address, Stat } from "./ui";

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

export default function LeashStatus({ state }: { state: LeashState }) {
  const { account } = state;
  const spent = effectiveSpent(state);
  // Percentage of today's limit already used (for the progress bar).
  const pct = account.dailyLimit.isZero() ? 0 : Math.min(100, spent.muln(100).div(account.dailyLimit).toNumber());
  const resetAt = new Date((account.windowStart.toNumber() + DAY_SECONDS) * 1000);
  const windowExpired = resetAt.getTime() <= state.now * 1000;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        <span>Leash account:</span>
        <a href={explorerAddress(state.address.toBase58())} target="_blank" rel="noreferrer"
          className="font-mono text-emerald-400 underline decoration-emerald-400/40">
          {state.address.toBase58()} ↗
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Agent can spend" value={`${lamportsToSol(spendable(state))} SOL`} />
        <Stat label="Status" value={account.paused ? "⏸ Paused" : "● Active"} tone={account.paused ? "bad" : "good"} />
        <Stat label="Daily limit" value={`${lamportsToSol(account.dailyLimit)} SOL`} />
        <Stat label="Per-tx limit" value={`${lamportsToSol(account.perTxLimit)} SOL`} />
      </div>

      <div>
        <div className="flex justify-between text-xs text-zinc-400">
          <span>Spent today: <b className="text-zinc-100">{lamportsToSol(spent)} SOL</b> of {lamportsToSol(account.dailyLimit)} SOL</span>
          <span>{windowExpired ? "new window starts with next payment" : `resets ${resetAt.toLocaleTimeString()}`}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
          <div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div>
        <div className="text-xs uppercase tracking-wide text-zinc-500">Allowlist ({account.allowlist.length}/10)</div>
        {account.allowlist.length === 0 ? (
          <p className="mt-1 text-sm text-zinc-500">Empty: the agent cannot pay anyone.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {account.allowlist.map((a) => (
              <li key={a.toBase58()} className="rounded-lg bg-zinc-950/60 px-3 py-1.5"><Address value={a.toBase58()} /></li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-zinc-500">Balance total {lamportsToSol(state.balance)} SOL, of which {lamportsToSol(state.rentMin)} SOL must stay as Solana rent.</p>
    </div>
  );
}
