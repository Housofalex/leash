"use client";
// The short demo loop on the first screen. It is a SCRIPT (no blockchain involved):
// three payments tighten the cord, then the agent tries to overspend and gets blocked.
import { useEffect, useState } from "react";
import type { LeashEvent } from "./LeashVisual";
import LeashStage, { BlockedNotice, blockSentence } from "./LeashStage";

const DAILY = 0.1;
const PER_TX = 0.04;

// Each step: how much has been spent after it, what happened, and how long to show it.
const STEPS: { spent: number; kind?: "pay" | "block"; text: string; ms: number }[] = [
  { spent: 0, text: "A new day. The agent may spend up to 0.10 SOL.", ms: 2200 },
  { spent: 0.03, kind: "pay", text: "Paid 0.03 SOL for server hosting.", ms: 2000 },
  { spent: 0.06, kind: "pay", text: "Paid 0.03 SOL for an API subscription.", ms: 2000 },
  { spent: 0.08, kind: "pay", text: "Paid 0.02 SOL for a data feed.", ms: 2400 },
  { spent: 0.08, kind: "block", text: "", ms: 4600 },
];

export default function LandingDemo() {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [event, setEvent] = useState<LeashEvent | null>(null);

  // Move to the next step after the current one's time is up.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const next = (step + 1) % STEPS.length;
      setStep(next);
      const kind = STEPS[next].kind;
      if (kind) setEvent({ id: Date.now(), kind });
    }, STEPS[step].ms);
    return () => clearTimeout(timer);
  }, [step, playing]);

  const s = STEPS[step];
  const blocked = s.kind === "block";
  const left = Math.max(0, DAILY - s.spent);

  return (
    <div>
      <LeashStage
        mode="live"
        tension={s.spent / DAILY}
        event={event}
        label={`Demo: the agent has spent ${s.spent.toFixed(2)} of ${DAILY.toFixed(2)} SOL today.`}
        vault={{ title: "Your vault", value: `${(0.5 - s.spent).toFixed(2)} SOL` }}
        agent={{ title: "AI agent", value: blocked ? "Pulled back" : "Shopping" }}
        cordText={`${s.spent.toFixed(2)} of ${DAILY.toFixed(2)} SOL spent today`}
        caption={s.text}
        notice={blocked ? (
          <BlockedNotice reason="OverTxLimit"
            sentence={`The agent tried to send 0.05 SOL. ${blockSentence("OverTxLimit", { perTx: PER_TX.toFixed(2) })}`} />
        ) : undefined}
        topRight={
          <button onClick={() => setPlaying((p) => !p)}
            className="rounded px-2 text-xs text-stone underline underline-offset-2 hover:text-bone">
            {playing ? "Pause demo" : "Play demo"}
          </button>
        }
      />
      <p className="mt-2 text-center text-xs text-stone">Demo with sample numbers: {left.toFixed(2)} SOL left today, max {PER_TX.toFixed(2)} SOL per payment.</p>
    </div>
  );
}
