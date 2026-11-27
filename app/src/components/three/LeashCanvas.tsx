"use client";
import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import LeashScene, { type LeashSceneProps } from "./LeashScene";

export type LeashCanvasProps = LeashSceneProps & {
  active: boolean;           // false = stop rendering (off screen)
  mobile: boolean;
  onReady?: () => void;      // first frames rendered
  onSlow?: () => void;       // sustained low frame rate
};

/** Watches the frame rate after a warm-up and reports if it stays below ~20 fps. */
function FrameGuard({ onReady, onSlow }: { onReady?: () => void; onSlow?: () => void }) {
  const st = useRef({ frames: 0, time: 0, total: 0, reported: false, ready: false });
  useFrame((_, dt) => {
    const s = st.current;
    s.total += dt;
    if (!s.ready && s.total > 0.15) { s.ready = true; onReady?.(); }
    if (s.total < 2 || s.reported) return;
    s.frames += 1;
    s.time += dt;
    if (s.time >= 3) {
      if (s.frames / s.time < 20) { s.reported = true; onSlow?.(); }
      s.frames = 0;
      s.time = 0;
    }
  });
  return null;
}

export default function LeashCanvas({ active, mobile, onReady, onSlow, ...scene }: LeashCanvasProps) {
  return (
    <Canvas
      frameloop={active ? "always" : "never"}
      dpr={[1, mobile ? 1.5 : 2]}
      gl={{ antialias: !mobile, alpha: true, powerPreference: "high-performance" }}
      camera={{ fov: 38, position: [0, 0.9, 7.2], near: 0.1, far: 60 }}
      aria-hidden="true"
    >
      <LeashScene {...scene} />
      <FrameGuard onReady={onReady} onSlow={onSlow} />
    </Canvas>
  );
}
