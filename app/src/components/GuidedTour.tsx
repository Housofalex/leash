"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const STORAGE_KEY = "leash-tour-seen-v2";

const STEPS = [
  { target: "wallet", title: "Connect Phantom", text: "Use Phantom set to Solana Devnet. The app never sees your keys; Phantom signs each owner action." },
  { target: "leash", title: "One vault, one rope per agent", text: "Each agent hangs on its own rope in its own color. A rope tightens as that agent's daily budget is used, and snaps on its own when that agent breaks a rule." },
  { target: "agents", title: "Pick an agent", text: "Every agent has a name and a color. The panel below always shows the selected agent's rules, money, pause button and activity, under its name." },
  { target: "agent-actions", title: "Add agents, stop them all", text: "Add an agent: a new key kept by this app, or an external agent's address. Pause all agents stops every rope with one wallet approval; Resume all agents starts them again." },
  { target: "rules", title: "Rules per agent", text: "Each agent has its own daily limit, limit per payment and allowlist. Change them any time; only you can." },
  { target: "ask", title: "Ask your agent to pay", text: "Type a request in plain words. The agent explains it, and nothing is paid until you confirm." },
  { target: "test", title: "Try to overspend", text: "Make the agent break a rule and watch Solana refuse. The leash snaps tight and shows the reason." },
];

export function readTourSeen(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    /* storage unavailable: the tour may show again next time */
  }
}

type Rect = { top: number; left: number; width: number; height: number };

export default function GuidedTour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const card = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    markSeen();
    setStep(0);
    onClose();
  }, [onClose]);

  // Find the step's element, bring it into view and measure it.
  useLayoutEffect(() => {
    if (!open) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${STEPS[step].target}"]`);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    const measure = () => {
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ top: r.top - 8, left: r.left - 8, width: r.width + 16, height: r.height + 16 });
    };
    const raf = requestAnimationFrame(measure);
    const t = setTimeout(measure, 450);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, close]);

  if (!open) return null;
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  // Card goes below the target when there is room, otherwise above; centered without a target.
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const below = rect ? rect.top + rect.height + 220 < vh : true;
  const cardStyle: React.CSSProperties = rect
    ? { top: below ? rect.top + rect.height + 12 : Math.max(12, rect.top - 12), transform: below ? undefined : "translateY(-100%)" }
    : { top: "50%", transform: "translateY(-50%)" };

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div className="pointer-events-none absolute rounded-2xl border border-green/70 transition-all duration-300"
          style={{ ...rect, boxShadow: "0 0 0 9999px rgb(5 5 7 / 0.78), 0 0 40px rgb(20 241 149 / 0.25)" }} />
      ) : (
        <div className="absolute inset-0 bg-night/80" />
      )}
      <div ref={card} tabIndex={-1} style={cardStyle}
        className="absolute inset-x-4 mx-auto max-w-md rounded-3xl border border-line bg-panel p-6 shadow-2xl outline-none">
        <p className="font-mono text-xs text-green">Step {step + 1} of {STEPS.length}</p>
        <h2 id="tour-title" className="mt-2 text-xl font-semibold">{s.title}</h2>
        <p className="mt-2 text-sm text-muted">{s.text}</p>
        <div className="mt-5 flex items-center justify-between gap-3">
          <button onClick={close} className="text-sm text-muted underline underline-offset-2 hover:text-fg">Skip tour</button>
          <div className="flex gap-2">
            {step > 0 && (
              <button onClick={() => setStep(step - 1)} className="h-10 rounded-full border border-line px-4 text-sm hover:border-muted">Back</button>
            )}
            <button onClick={() => (last ? close() : setStep(step + 1))} className="h-10 rounded-full bg-gradient-sol px-5 text-sm font-medium text-night">
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
