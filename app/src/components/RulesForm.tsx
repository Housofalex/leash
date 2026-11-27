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
        <Field label="Daily limit in SOL" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)}
          hint="The most the agent can spend in 24 hours." required />
        <Field label="Limit per payment in SOL" inputMode="decimal" value={perTx} onChange={(e) => setPerTx(e.target.value)}
          hint="The most for one single payment." required />
      </div>
      <label className="block">
        <span className="text-sm text-stone">
          Who the agent may pay ({count} of {MAX_ALLOWLIST})
        </span>
        <textarea value={allowText} onChange={(e) => setAllowText(e.target.value)} rows={4}
          placeholder={"One Solana address per line"}
          className="mt-1 block w-full rounded-lg border border-line bg-soot p-3 font-mono text-xs leading-5 text-bone
            placeholder:text-stone/60 focus:border-brass focus:outline-none" />
        <span className="mt-1 block text-xs text-stone">
          One address per line. A brand-new, empty address needs at least about 0.001 SOL the first time (a Solana rent rule).
        </span>
      </label>
      {error && <p role="alert" className="border-l-4 border-signal bg-signal/10 px-3 py-2 text-sm text-bone">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? "Waiting for your wallet…" : submitLabel}</Button>
    </form>
  );
}
