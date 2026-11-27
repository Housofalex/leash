"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "./Leash3D";
import { PARTS, type PartId } from "./three/ExplodedLeash";

const ExplodedLeash = dynamic(() => import("./three/ExplodedLeash"), { ssr: false });

const INFO: Record<PartId, { title: string; text: string }> = {
  vault: {
    title: "Your vault",
    text: "A Solana account owned by the Leash program. It holds the SOL the agent may spend. Only you can deposit, withdraw, pause or close it.",
  },
  rules: {
    title: "The rules",
    text: "A daily limit, a limit per payment and an allowlist of up to 10 addresses. They are stored in the vault account itself, and only you can change them.",
  },
  agent: {
    title: "The agent",
    text: "Your AI agent or trading bot gets its own key. That key can only ask the program to pay. It can never withdraw, change rules or unpause.",
  },
  solana: {
    title: "Solana checks every payment",
    text: "Each payment runs through the program on-chain. If it breaks a rule, the whole transaction fails and no SOL moves. No server, bot or prompt can skip this step.",
  },
};

export default function LeashTeardown() {
  const reduced = usePrefersReducedMotion();
  const [explode, setExplode] = useState(false);
  const [selected, setSelected] = useState<PartId | null>(null);
  const [support, setSupport] = useState<"unknown" | "3d" | "none">("unknown");
  const [mobile, setMobile] = useState(false);
  const labels = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const id = setTimeout(() => {
      const c = document.createElement("canvas");
      setSupport(c.getContext("webgl2") || c.getContext("webgl") ? "3d" : "none");
      setMobile(window.matchMedia("(max-width: 767px), (pointer: coarse)").matches);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  const pick = (id: PartId) => { setSelected(id); setExplode(true); };
  const info = selected ? INFO[selected] : null;

  return (
    <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr] lg:items-center">
      <div className="relative h-[440px] overflow-hidden rounded-3xl border border-line bg-panel/60 sm:h-[540px]">
        <div className="aurora pointer-events-none absolute inset-0 opacity-70" />
        {support === "3d" && (
          <>
            <ExplodedLeash labels={labels} explode={explode} selected={selected} onSelect={pick} reduced={reduced} mobile={mobile} />
            {(["vault", "rules", "agent", "solana"] as PartId[]).map((id, i) => (
              <button key={id} ref={(el) => { labels.current[i] = el; }} onClick={() => pick(id)}
                className={`absolute left-0 top-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs backdrop-blur transition-colors sm:text-sm ${
                  selected === id ? "border-green bg-green/15 text-fg" : "border-line bg-night/70 text-fg hover:border-muted"}`}
                style={{ opacity: 0 }}>
                {PARTS.find((p) => p.id === id)!.name}
              </button>
            ))}
          </>
        )}
        {support === "none" && (
          <p className="absolute inset-0 grid place-items-center p-8 text-center text-muted">3D isn&apos;t available on this device. The pieces are listed on the right.</p>
        )}
        <p className="pointer-events-none absolute left-5 top-4 text-xs text-muted">Drag to spin. Tap a label.</p>
      </div>

      <div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setExplode((e) => !e); if (explode) setSelected(null); }}
            className="h-11 rounded-full bg-gradient-sol px-6 font-medium text-night">
            {explode ? "Put it back together" : "Take it apart"}
          </button>
        </div>
        <ul className="mt-6 space-y-2" aria-label="Pieces of the leash">
          {PARTS.map((p) => (
            <li key={p.id}>
              <button onClick={() => pick(p.id)} aria-pressed={selected === p.id}
                className={`w-full rounded-2xl border p-4 text-left transition-colors ${selected === p.id ? "border-green/60 bg-green/5" : "border-line hover:border-muted"}`}>
                <span className="font-medium">{INFO[p.id].title}</span>
                {selected === p.id && <span className="mt-1 block text-sm text-muted">{INFO[p.id].text}</span>}
              </button>
            </li>
          ))}
        </ul>
        {!info && <p className="mt-4 text-sm text-muted">Pick a piece to read what it does.</p>}
      </div>
    </div>
  );
}
