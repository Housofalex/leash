"use client";
// The form for the spending rules: daily limit, per-transaction limit and allowlist.
// Used both to CREATE a Leash and to UPDATE its rules.
import { PublicKey } from "@solana/web3.js";
import type BN from "bn.js";
import { useState, type FormEvent } from "react";
import { MAX_ALLOWLIST, isAddress, solToLamports } from "@/lib/leash";
import { Button, Field } from "./ui";

export type Rules = { dailyLimit: BN; perTxLimit: BN; allowlist: PublicKey[] };

export default function RulesForm({ initialDaily, initialPerTx, initialAllowlist, submitLabel, busy, onSubmit }: {
  initialDaily: string; initialPerTx: string; initialAllowlist: string[];
  submitLabel: string; busy: boolean; onSubmit: (rules: Rules) => void;
}) {
  const [daily, setDaily] = useState(initialDaily);
  const [perTx, setPerTx] = useState(initialPerTx);
  // The allowlist is typed as text: one address per line.
  const [allowText, setAllowText] = useState(initialAllowlist.join("\n"));
  const [error, setError] = useState("");

  function handleSubmit(e: FormEvent) {
    e.preventDefault(); // stop the browser from reloading the page
    setError("");
    try {
      const dailyLimit = solToLamports(daily);
      const perTxLimit = solToLamports(perTx);
      // Same check as the program does, so we can show a clear message early.
      if (perTxLimit.gt(dailyLimit)) throw new Error("The per-transaction limit cannot be bigger than the daily limit.");

      // Split the text into lines, drop empty lines and duplicates.
      const lines = [...new Set(allowText.split(/[\s,]+/).map((l) => l.trim()).filter(Boolean))];
      const bad = lines.find((l) => !isAddress(l));
      if (bad) throw new Error(`"${bad}" is not a valid Solana address.`);
      if (lines.length > MAX_ALLOWLIST) throw new Error(`The allowlist can have at most ${MAX_ALLOWLIST} addresses.`);

      onSubmit({ dailyLimit, perTxLimit, allowlist: lines.map((l) => new PublicKey(l)) });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const count = allowText.split(/[\s,]+/).filter(Boolean).length;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Daily limit (SOL)" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)}
          hint="Max the agent can spend per 24 hours" required />
        <Field label="Per-transaction limit (SOL)" inputMode="decimal" value={perTx} onChange={(e) => setPerTx(e.target.value)}
          hint="Max for one single payment" required />
      </div>
      <label className="block">
        <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">
          Allowlist: who the agent may pay ({count}/{MAX_ALLOWLIST})
        </span>
        <textarea value={allowText} onChange={(e) => setAllowText(e.target.value)} rows={4}
          placeholder={"One Solana address per line"}
          className="mt-1 block w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-100
            placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none" />
        <span className="mt-1 block text-xs text-zinc-500">
          Tip: a brand-new (empty) address must receive at least ~0.001 SOL the first time (Solana rent rule).
        </span>
      </label>
      {error && <p className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? "Waiting for wallet…" : submitLabel}</Button>
    </form>
  );
}
