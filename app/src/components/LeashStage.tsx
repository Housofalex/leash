"use client";
// The stage: the one raised surface on the page. It holds the leash visual, the labels
// under the vault / cord / agent, a caption line, and the "Blocked by Leash" notice.
import type { ReactNode } from "react";
import LeashVisual, { type LeashEvent } from "./LeashVisual";
import { TxLink } from "./ui";

export type StageProps = {
  mode: "live" | "loose" | "none";
  tension: number;
  paused?: boolean;
  event?: LeashEvent | null;
  vault: { title: string; value: ReactNode };
  agent: { title: string; value: ReactNode };
  cordText: ReactNode;        // e.g. "0.03 of 0.10 SOL spent today"
  caption?: ReactNode;        // last thing that happened
  notice?: ReactNode;         // e.g. <BlockedNotice/>
  topRight?: ReactNode;       // e.g. the pause button
  label: string;              // screen-reader description of the picture
};

export default function LeashStage(p: StageProps) {
  return (
    <div className="relative rounded-2xl border border-line bg-soot px-4 pb-5 pt-4 sm:px-8 sm:pb-7 sm:pt-6">
      {/* On phones the button sits above the picture; on bigger screens in the corner. */}
      {p.topRight && <div className="flex justify-end sm:absolute sm:right-6 sm:top-5">{p.topRight}</div>}
      <LeashVisual mode={p.mode} tension={p.tension} paused={p.paused} event={p.event} label={p.label} />

      {/* Labels under the picture: vault (left), cord (middle), agent (right). */}
      <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-3 px-[4%] sm:grid-cols-3 sm:px-[14%]">
        <div className="sm:col-start-1 sm:row-start-1">
          <div className="text-sm text-stone">{p.vault.title}</div>
          <div className="tabular font-mono text-lg text-bone sm:text-xl">{p.vault.value}</div>
        </div>
        <div className="col-span-2 row-start-2 text-center sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:self-end">
          <div className="tabular font-mono text-sm text-bone">{p.cordText}</div>
        </div>
        <div className="text-right sm:col-start-3 sm:row-start-1">
          <div className="text-sm text-stone">{p.agent.title}</div>
          <div className="font-mono text-lg text-bone sm:text-xl">{p.agent.value}</div>
        </div>
      </div>

      {/* aria-live: screen readers announce new captions and blocks */}
      <div aria-live="polite">
        {p.notice}
        {!p.notice && p.caption && <p className="mt-4 text-center text-sm text-stone">{p.caption}</p>}
      </div>
    </div>
  );
}

// Plain-words explanation for each rule, using the real numbers when we have them.
export function blockSentence(name: string, ctx: { amount?: string; perTx?: string; remaining?: string; recipient?: string }) {
  switch (name) {
    case "OverTxLimit":
      return `One payment can be at most ${ctx.perTx ?? "the per-payment limit"} SOL${ctx.amount ? `, and the agent tried to send ${ctx.amount} SOL` : ""}.`;
    case "OverDailyLimit":
      return `Only ${ctx.remaining ?? "a little"} SOL is left for today${ctx.amount ? `, and the agent tried to send ${ctx.amount} SOL` : ""}.`;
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
    <div role="alert" className="banner-drop mt-5 border-l-4 border-signal bg-signal/10 px-4 py-4 sm:px-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-display text-2xl font-extrabold tracking-tight text-bone sm:text-3xl">Blocked by Leash</p>
          <p className="mt-1 text-base text-bone">{sentence}</p>
          <p className="mt-2 text-sm text-stone">
            Solana rejected the agent&apos;s transaction, so no SOL left the leash.{" "}
            <span className="font-mono text-xs">Rule: {reason}</span>
          </p>
          {signature && <p className="mt-2 text-sm"><TxLink signature={signature} label="See the rejected transaction" /></p>}
        </div>
        {onClose && (
          <button onClick={onClose} className="shrink-0 rounded px-2 text-sm text-stone underline underline-offset-2 hover:text-bone">
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}
