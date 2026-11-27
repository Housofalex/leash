"use client";
// THE LEASH: the owner's vault on the left, the AI agent on the right, joined by a cord.
// - The cord sags when little of today's budget is used, and pulls tight as it runs out.
// - A payment = a brass coin travels along the cord from vault to agent.
// - A blocked payment = the agent leans out, the cord snaps tight (red), the agent is pulled back.
// Drawn with plain SVG. A small "spring" loop moves things smoothly. If the visitor asked
// for reduced motion, nothing animates: the cord just jumps to its new shape.
import { useEffect, useRef, useState } from "react";

export type LeashEvent = { id: number; kind: "pay" | "block" };

type Props = {
  mode: "live" | "loose" | "none"; // live = real leash; loose = no wallet yet; none = no leash yet
  tension: number;                  // 0 = nothing spent today, 1 = daily limit used up
  paused?: boolean;
  event?: LeashEvent | null;        // change its id to play an animation
  label: string;                    // what screen readers hear
};

// Drawing sizes (SVG units). Phones get a narrower canvas so the vault and agent stay big.
const WIDE = { w: 720, h: 176, a: 150, b: 570, y: 70 };
const NARROW = { w: 360, h: 176, a: 66, b: 294, y: 70 };
const MAX_SAG = 70; // how far the cord hangs when completely loose
const MIN_SAG = 3;  // nearly straight when the budget is used up

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

function useIsNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

export default function LeashVisual({ mode, tension, paused = false, event, label }: Props) {
  const reduced = usePrefersReducedMotion();
  const narrow = useIsNarrow();
  const G = narrow ? NARROW : WIDE;

  // Things the animation loop changes directly (no React re-render every frame).
  const cordRef = useRef<SVGPathElement>(null);
  const fiberRef = useRef<SVGPathElement>(null);
  const agentRef = useRef<SVGGElement>(null);
  const coinRef = useRef<SVGCircleElement>(null);
  const [snapped, setSnapped] = useState(false); // red cord after a block
  const [bobbing, setBobbing] = useState(false); // agent bounces after being paid

  // Physics state: current sag and agent offset, their speeds, and their targets.
  const sim = useRef({ sag: MAX_SAG, sagV: 0, sagT: MAX_SAG, off: 0, offV: 0, offT: 0, stiff: 120 });
  const restSag = mode === "loose" ? MAX_SAG + 20 : MAX_SAG - (MAX_SAG - MIN_SAG) * Math.min(1, Math.max(0, tension));

  // Build the cord path for a given sag and agent offset.
  const pathFor = (sag: number, off: number) => {
    const bx = G.b - 34 + off; // the agent's collar
    const ax = G.a + 34;       // the vault's ring
    const midX = (ax + bx) / 2;
    // Quadratic curve: the control point sits at 2 x sag so the lowest point hangs `sag` below.
    return `M ${ax} ${G.y} Q ${midX} ${G.y + sag * 2} ${bx} ${G.y}`;
  };

  // Apply the current physics state to the drawing.
  const paint = () => {
    const s = sim.current;
    const d = pathFor(s.sag, s.off);
    cordRef.current?.setAttribute("d", d);
    fiberRef.current?.setAttribute("d", d);
    agentRef.current?.setAttribute("transform", `translate(${s.off} 0)`);
  };

  // When the budget changes, move the cord's resting shape.
  useEffect(() => {
    const s = sim.current;
    s.sagT = restSag;
    if (reduced) { s.sag = restSag; s.sagV = 0; paint(); }
  }, [restSag, reduced, narrow]); // eslint-disable-line react-hooks/exhaustive-deps

  // The animation loop: a tiny spring simulation, ~60 times per second.
  useEffect(() => {
    if (reduced) { paint(); return; }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const s = sim.current;
      // spring: accelerate toward the target, with some friction
      s.sagV += ((s.sagT - s.sag) * s.stiff - s.sagV * 9) * dt;
      s.sag += s.sagV * dt;
      s.offV += ((s.offT - s.off) * 150 - s.offV * 11) * dt;
      s.off += s.offV * dt;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, narrow]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play an event (payment or block) when a new one arrives.
  useEffect(() => {
    if (!event || mode !== "live") return;
    const s = sim.current;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    let raf = 0;

    if (event.kind === "pay") {
      if (reduced) return;
      // Move the coin along the cord over 900 ms.
      const coin = coinRef.current, cord = cordRef.current;
      if (!coin || !cord) return;
      const start = performance.now();
      coin.style.opacity = "1";
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 900);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const len = cord.getTotalLength();
        const p = cord.getPointAtLength(eased * len);
        coin.setAttribute("cx", String(p.x));
        coin.setAttribute("cy", String(p.y));
        if (t < 1) raf = requestAnimationFrame(step);
        else {
          coin.style.opacity = "0";
          setBobbing(true);
          later(700, () => setBobbing(false));
        }
      };
      raf = requestAnimationFrame(step);
    } else {
      // BLOCK: lean out, snap tight, get pulled back, then relax.
      later(0, () => setSnapped(true)); // turn the cord red (on the next tick)
      if (reduced) {
        later(2400, () => setSnapped(false));
      } else {
        s.offT = 26; s.sagT = MIN_SAG; s.stiff = 220;                 // 1. the agent strains outward
        later(220, () => { s.sagT = -10; s.stiff = 900; s.offT = -30; }); // 2. snap! cord overshoots, agent yanked back
        later(420, () => { s.sagT = MIN_SAG; s.stiff = 300; });        // 3. settle
        later(1100, () => { s.offT = 0; });                            // 4. agent recovers
        later(1500, () => { s.sagT = restSag; s.stiff = 120; });       // 5. cord back to its budget shape
        later(2400, () => setSnapped(false));
      }
    }
    return () => { timers.forEach(clearTimeout); cancelAnimationFrame(raf); };
  }, [event?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const showCord = mode !== "none";
  const cordColor = snapped ? "var(--color-signal)" : mode === "loose" ? "var(--color-stone)" : "var(--color-brass)";
  // A tighter cord is drawn a little thicker, so you can "feel" the strain.
  const width = mode === "live" ? 4 + Math.min(1, Math.max(0, tension)) * 2.5 : 3;

  return (
    <svg viewBox={`0 0 ${G.w} ${G.h}`} role="img" aria-label={label} className="block h-auto w-full select-none">
      {/* Floor line, so the loose cord has something to lie near */}
      <line x1={16} x2={G.w - 16} y1={G.h - 10} y2={G.h - 10} stroke="var(--color-line)" strokeWidth={1} />

      {/* THE CORD (two layers: the rope + a dashed "braid" on top) */}
      {showCord && (
        <g>
          <path ref={cordRef} d={pathFor(restSag, 0)} fill="none" stroke={cordColor} strokeWidth={width}
            strokeLinecap="round" strokeDasharray={mode === "loose" ? "2 10" : undefined}
            style={{ transition: "stroke 200ms", animation: snapped && !reduced ? "cord-flash 300ms 3" : undefined }} />
          {mode === "live" && (
            <path ref={fiberRef} d={pathFor(restSag, 0)} fill="none" stroke="var(--color-ink)" strokeOpacity={0.35}
              strokeWidth={width} strokeDasharray="2 7" strokeLinecap="butt" />
          )}
          <circle ref={coinRef} r={7} cx={G.a} cy={G.y} fill="var(--color-brass)" stroke="var(--color-ink)" strokeWidth={2}
            style={{ opacity: 0 }} />
        </g>
      )}

      {/* THE VAULT (owner's money) */}
      <g transform={`translate(${G.a} ${G.y})`}>
        <rect x={-44} y={-44} width={88} height={88} rx={12} fill="var(--color-soot)" stroke="var(--color-bone)" strokeOpacity={0.85} strokeWidth={2} />
        <rect x={-34} y={-34} width={68} height={68} rx={7} fill="none" stroke="var(--color-line)" strokeWidth={2} />
        <circle r={14} fill="none" stroke="var(--color-bone)" strokeOpacity={0.85} strokeWidth={2} />
        <line x1={0} y1={-14} x2={0} y2={-6} stroke="var(--color-bone)" strokeWidth={2} />
        <circle r={3} fill="var(--color-bone)" />
        {/* the ring the cord is tied to */}
        <circle cx={34} cy={0} r={5} fill="var(--color-ink)" stroke="var(--color-brass)" strokeWidth={2.5} />
      </g>

      {/* THE AGENT (moves when pulled) */}
      <g ref={agentRef}>
        <g transform={`translate(${G.b} ${G.y})`}>
          <g style={{ animation: bobbing ? "agent-bob 350ms ease-in-out 2" : undefined }}>
            {/* antenna */}
            <line x1={0} y1={-40} x2={0} y2={-54} stroke="var(--color-bone)" strokeWidth={2} />
            <circle cx={0} cy={-57} r={4} fill={paused || snapped ? "var(--color-signal)" : "var(--color-brass)"} />
            {/* head */}
            <rect x={-38} y={-40} width={76} height={70} rx={22} fill="var(--color-soot)" stroke="var(--color-bone)" strokeOpacity={0.85} strokeWidth={2} />
            {/* eyes: open, closed when paused, squeezed when blocked */}
            {paused ? (
              <>
                <line x1={-18} x2={-6} y1={-6} y2={-6} stroke="var(--color-bone)" strokeWidth={3} strokeLinecap="round" />
                <line x1={6} x2={18} y1={-6} y2={-6} stroke="var(--color-bone)" strokeWidth={3} strokeLinecap="round" />
              </>
            ) : snapped ? (
              <>
                <path d="M -19 -11 L -9 -6 L -19 -1" fill="none" stroke="var(--color-bone)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                <path d="M 19 -11 L 9 -6 L 19 -1" fill="none" stroke="var(--color-bone)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              </>
            ) : (
              <>
                <circle cx={-12} cy={-6} r={5} fill="var(--color-bone)" />
                <circle cx={12} cy={-6} r={5} fill="var(--color-bone)" />
              </>
            )}
            {/* mouth */}
            <line x1={-10} x2={10} y1={12} y2={12} stroke="var(--color-stone)" strokeWidth={2.5} strokeLinecap="round" />
            {/* collar ring where the cord clips on */}
            <circle cx={-34} cy={0} r={5} fill="var(--color-ink)" stroke={mode === "none" ? "var(--color-line)" : "var(--color-brass)"} strokeWidth={2.5} />
          </g>
        </g>
      </g>
    </svg>
  );
}
