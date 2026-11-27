"use client";
import type { ReactNode } from "react";
import Leash3D from "./Leash3D";
import type { LeashEvent } from "./LeashVisual";
import { TxLink } from "./ui";

export type StageProps = {
  mode: "live" | "loose" | "none";
  tension: number;
  paused?: boolean;
  event?: LeashEvent | null;
  vault: { title: string; value: ReactNode };
  agent: { title: string; value: ReactNode };
  cordText: ReactNode;        // e.g. "0.03 of 0.10 SOL spent in the last 24 hours"
  caption?: ReactNode;        // last thing that happened
  notice?: ReactNode;         // e.g. <BlockedNotice/>
  topRight?: ReactNode;       // e.g. the pause button
  label: string;              // screen-reader description of the picture
};

export default function LeashStage(p: StageProps) {
  return (
    <div data-tour="leash" className="relative overflow-hidden rounded-3xl border border-line bg-panel px-4 pb-5 pt-4 sm:px-8 sm:pb-7 sm:pt-6">
      <div className="aurora grid-texture pointer-events-none absolute inset-0 opacity-80" />
      {p.topRight && <div className="relative z-10 flex justify-end sm:absolute sm:right-6 sm:top-5">{p.topRight}</div>}
      <Leash3D className="relative -mx-4 h-[230px] sm:-mx-8 sm:h-[330px]" mode={p.mode} tension={p.mode === "loose" ? 0 : p.tension}
        paused={p.paused} event={p.event} label={p.label} shot={{ pos: [0, 0.7, 6.2], look: [0, -0.05, 0] }} />

      {/* Labels under the picture: vault (left), cord (middle), agent (right). */}
      <div className="relative mt-1 grid grid-cols-2 gap-x-4 gap-y-3 px-[4%] sm:grid-cols-3 sm:px-[14%]">
        <div className="sm:col-start-1 sm:row-start-1">
          <div className="text-sm text-muted">{p.vault.title}</div>
          <div className="tabular font-mono text-lg text-fg sm:text-xl">{p.vault.value}</div>
        </div>
        <div className="col-span-2 row-start-2 text-center sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:self-end">
          <div className="tabular font-mono text-sm text-fg">{p.cordText}</div>
        </div>
        <div className="text-right sm:col-start-3 sm:row-start-1">
          <div className="text-sm text-muted">{p.agent.title}</div>
          <div className="font-mono text-lg text-fg sm:text-xl">{p.agent.value}</div>
        </div>
      </div>

      {/* aria-live: screen readers announce new captions and blocks */}
      <div aria-live="polite" className="relative">
        {p.notice}
        {!p.notice && p.caption && <p className="mt-4 text-center text-sm text-muted">{p.caption}</p>}
      </div>
    </div>
  );
}

// Rule explanations, using actual values when available.
export function blockSentence(name: string, ctx: { amount?: string; perTx?: string; remaining?: string; recipient?: string }) {
  switch (name) {
    case "OverTxLimit":
      return `One payment can be at most ${ctx.perTx ?? "the per-payment limit"} SOL${ctx.amount ? `, and the agent tried to send ${ctx.amount} SOL` : ""}.`;
    case "OverDailyLimit":
      return `Only ${ctx.remaining ?? "a little"} SOL is left in the last 24 hours${ctx.amount ? `, and the agent tried to send ${ctx.amount} SOL` : ""}.`;
    case "RecipientNotAllowed":
      return `${ctx.recipient ?? "That address"} is not on your allowlist, so the agent can't pay it.`;
    case "Paused":
      return "You paused the agent. It can't pay anyone until you unpause it.";
    case "InsufficientFunds":
      return "The leash doesn't hold enough SOL for this payment.";
    default:
      return "The Solana program refused this payment.";
  }
}

// The red notice that drops from the cord when a rule stops the agent.
export function BlockedNotice({ reason, sentence, signature, onClose }: {
  reason: string; sentence: string; signature?: string; onClose?: () => void;
}) {
  return (
    <div role="alert" className="banner-drop mt-5 border-l-4 border-danger bg-danger/10 px-4 py-4 sm:px-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-display text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">Blocked by Leash</p>
          <p className="mt-1 text-base text-fg">{sentence}</p>
          <p className="mt-2 text-sm text-muted">
            Solana rejected the agent&apos;s transaction, so no SOL left the leash.{" "}
            <span className="font-mono text-xs">Rule: {reason}</span>
          </p>
          {signature && <p className="mt-2 text-sm"><TxLink signature={signature} label="See the rejected transaction" /></p>}
        </div>
        {onClose && (
          <button onClick={onClose} className="shrink-0 rounded px-2 text-sm text-muted underline underline-offset-2 hover:text-fg">
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}
