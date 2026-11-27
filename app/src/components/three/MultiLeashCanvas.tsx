"use client";
import { Canvas, useFrame } from "@react-three/fiber";
import { useRef, type RefObject } from "react";
import { Group, Vector3 } from "three";
import MultiLeashScene, { type MultiAgent } from "./MultiLeashScene";

type Props = {
  agents: MultiAgent[];
  labels: RefObject<(HTMLElement | null)[]>;
  reduced: boolean;
  low: boolean;
  mobile: boolean;
  active: boolean;
  onSlow?: () => void;
};

/** Moves each DOM label above its agent, and reports a sustained low frame rate. */
function Overlay({ anchors, labels, onSlow }: {
  anchors: RefObject<(Group | null)[]>; labels: RefObject<(HTMLElement | null)[]>; onSlow?: () => void;
}) {
  const tmp = useRef(new Vector3());
  const fps = useRef({ total: 0, frames: 0, time: 0, reported: false });
  useFrame((state, dt) => {
    anchors.current.forEach((g, i) => {
      const el = labels.current[i];
      if (!g || !el) return;
      g.getWorldPosition(tmp.current);
      tmp.current.y += 1.05 * g.scale.y;
      tmp.current.project(state.camera);
      // Keep the whole label inside the stage, even for agents near the edges.
      const half = el.offsetWidth / 2 + 6;
      const x = Math.min(state.size.width - half, Math.max(half, (tmp.current.x * 0.5 + 0.5) * state.size.width));
      const y = Math.max(el.offsetHeight + 6, (-tmp.current.y * 0.5 + 0.5) * state.size.height);
      el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      el.style.opacity = "1";
    });
    const f = fps.current;
    f.total += dt;
    if (f.total < 2 || f.reported) return;
    f.frames += 1;
    f.time += dt;
    if (f.time >= 3) {
      if (f.frames / f.time < 20) { f.reported = true; onSlow?.(); }
      f.frames = 0;
      f.time = 0;
    }
  });
  return null;
}

export default function MultiLeashCanvas({ agents, labels, reduced, low, mobile, active, onSlow }: Props) {
  const anchors = useRef<(Group | null)[]>([]);
  return (
    <Canvas frameloop={active ? "always" : "never"} dpr={[1, mobile ? 1.5 : 2]}
      gl={{ antialias: !mobile, alpha: true, powerPreference: "high-performance" }}
      camera={{ fov: 38, position: [0, 1.2, 10], near: 0.1, far: 80 }} aria-hidden="true">
      <MultiLeashScene agents={agents} reduced={reduced} low={low} anchors={anchors} />
      <Overlay anchors={anchors} labels={labels} onSlow={onSlow} />
    </Canvas>
  );
}
