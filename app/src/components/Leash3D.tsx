"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import LeashVisual from "./LeashVisual";
import type { LeashSceneProps } from "./three/LeashScene";

export const loadLeashCanvas = () => import("./three/LeashCanvas");
const LeashCanvas = dynamic(loadLeashCanvas, { ssr: false });

export type Leash3DProps = LeashSceneProps & {
  mode?: "live" | "loose" | "none";
  label: string;
  className?: string;
  onReady?: () => void;
};

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function usePrefersReducedMotion() {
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

/**
 * The 3D leash. Falls back to the 2D SVG leash when WebGL is missing or the
 * frame rate stays very low even in the lighter rendering mode.
 */
export default function Leash3D({ mode = "live", label, className = "relative", onReady, ...scene }: Leash3DProps) {
  const box = useRef<HTMLDivElement>(null);
  const reducedPref = usePrefersReducedMotion();
  const [support, setSupport] = useState<"unknown" | "3d" | "2d">("unknown");
  const [low, setLow] = useState(false);
  const [visible, setVisible] = useState(true);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      setSupport(hasWebGL() ? "3d" : "2d");
      setMobile(window.matchMedia("(max-width: 767px), (pointer: coarse)").matches);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (support === "2d") onReady?.();
  }, [support]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const reduced = scene.reduced ?? reducedPref;

  return (
    <div ref={box} className={className} role="img" aria-label={label}>
      {support === "3d" && (
        <div className="absolute inset-0">
          <LeashCanvas
            {...scene}
            attached={mode === "none" ? 0 : scene.attached}
            reduced={reduced}
            low={low || mobile}
            mobile={mobile}
            active={visible}
            onReady={onReady}
            onSlow={() => (low || mobile ? setSupport("2d") : setLow(true))}
          />
        </div>
      )}
      {support === "2d" && (
        <div className="absolute inset-0 flex items-center">
          <LeashVisual mode={mode} tension={scene.tension} paused={scene.paused} event={scene.event} label={label} />
        </div>
      )}
    </div>
  );
}
