"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Full-screen loader with a 0-100% counter. `target` is the real progress;
 * the counter eases toward it and never finishes faster than `minMs`.
 */
export default function Loader({ target, minMs = 1500, onDone }: { target: number; minMs?: number; onDone: () => void }) {
  const [shown, setShown] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const state = useRef({ value: 0, start: 0 });
  const targetRef = useRef(target);
  const doneRef = useRef(onDone);

  useEffect(() => { targetRef.current = target; }, [target]);
  useEffect(() => { doneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    let raf = 0;
    let finished = false;
    const tick = (now: number) => {
      const s = state.current;
      if (!s.start) s.start = now;
      const timeCap = Math.min(100, ((now - s.start) / minMs) * 100);
      const goal = Math.min(targetRef.current, timeCap);
      s.value += (goal - s.value) * 0.08 + (goal > s.value ? 0.15 : 0);
      s.value = Math.min(goal, s.value);
      setShown(Math.floor(s.value));
      if (s.value >= 99.9 && !finished) {
        finished = true;
        setShown(100);
        setLeaving(true);
        setTimeout(() => doneRef.current(), 650);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [minMs]);

  return (
    <div role="progressbar" aria-label="Loading the intro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown}
      className={`fixed inset-0 z-[60] flex flex-col justify-between bg-night px-6 py-8 transition-opacity duration-700 sm:px-10 ${leaving ? "pointer-events-none opacity-0" : "opacity-100"}`}>
      <div className="aurora pointer-events-none absolute inset-0 opacity-60" />
      <p className="relative text-sm text-muted">Leash · spending rules for AI agents</p>
      <div className="relative">
        <div className="tabular font-mono text-[22vw] leading-none tracking-tighter text-fg sm:text-[14vw]">
          {String(shown).padStart(2, "0")}<span className="text-gradient">%</span>
        </div>
        <div className="mt-6 h-px w-full bg-line">
          <div className="h-px bg-gradient-sol transition-[width] duration-150" style={{ width: `${shown}%` }} />
        </div>
      </div>
      <p className="relative text-sm text-muted">Loading the 3D scene</p>
    </div>
  );
}
