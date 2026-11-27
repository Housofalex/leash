"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "./Leash3D";
import LeashVisual, { type LeashEvent } from "./LeashVisual";

const MultiLeashCanvas = dynamic(() => import("./three/MultiLeashCanvas"), { ssr: false });

export type StageAgent = {
  address: string;
  name: string;
  color: string;
  tension: number;
  paused: boolean;
  leashed: boolean;
  event?: LeashEvent | null;
};

/**
 * One vault with a rope to every agent. Falls back to one 2D leash per agent when WebGL is
 * missing or the frame rate stays very low.
 */
export default function AgentsStage({ agents, selected, onSelect, label }: {
  agents: StageAgent[]; selected: string | null; onSelect: (address: string) => void; label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const labels = useRef<(HTMLElement | null)[]>([]);
  const reduced = usePrefersReducedMotion();
  const [support, setSupport] = useState<"unknown" | "3d" | "2d">("unknown");
  const [low, setLow] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const id = setTimeout(() => {
      const c = document.createElement("canvas");
      setSupport(c.getContext("webgl2") || c.getContext("webgl") ? "3d" : "2d");
      setMobile(window.matchMedia("(max-width: 767px), (pointer: coarse)").matches);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (support === "2d") {
    return (
      <div role="img" aria-label={label} className="grid gap-4 sm:grid-cols-2">
        {agents.map((a) => (
          <button key={a.address} onClick={() => onSelect(a.address)} aria-pressed={selected === a.address}
            className={`rounded-2xl border p-3 text-left ${selected === a.address ? "border-fg/40" : "border-line"}`}>
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />{a.name}
            </span>
            <LeashVisual mode={a.leashed ? "live" : "none"} tension={a.tension} paused={a.paused} event={a.event} label={`${a.name}'s leash`} />
          </button>
        ))}
      </div>
    );
  }

  return (
    <div ref={box} role="img" aria-label={label} className="relative h-[300px] sm:h-[380px]">
      {support === "3d" && (
        <>
          <MultiLeashCanvas
            agents={agents.map((a) => ({ id: a.address, color: a.color, tension: a.tension, paused: a.paused, leashed: a.leashed, event: a.event }))}
            labels={labels} reduced={reduced} low={low || mobile} mobile={mobile} active={visible}
            onSlow={() => (low || mobile ? setSupport("2d") : setLow(true))}
          />
          {agents.map((a, i) => (
            <button key={a.address} ref={(el) => { labels.current[i] = el; }} onClick={() => onSelect(a.address)}
              aria-pressed={selected === a.address} style={{ opacity: 0, borderColor: selected === a.address ? a.color : undefined }}
              className={`absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-full border bg-night/75 px-2.5 py-1 text-xs backdrop-blur transition-colors sm:text-sm ${
                selected === a.address ? "text-fg" : "border-line text-muted hover:text-fg"}`}>
              <span className="h-2 w-2 rounded-full" style={{ background: a.color }} />
              {a.name}{a.paused ? " · paused" : ""}
            </button>
          ))}
        </>
      )}
    </div>
  );
}
