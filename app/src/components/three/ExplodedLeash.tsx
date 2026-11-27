"use client";
import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { CatmullRomCurve3, Group, MeshBasicMaterial, MeshPhysicalMaterial, Vector3 } from "three";
import { Agent, Vault } from "./LeashScene";

export type PartId = "vault" | "rules" | "agent" | "solana";

export const PARTS: { id: PartId; name: string }[] = [
  { id: "vault", name: "Your vault" },
  { id: "rules", name: "The rules" },
  { id: "agent", name: "The agent" },
  { id: "solana", name: "Solana checks" },
];

// Assembled and exploded positions for each piece.
const LAYOUT: Record<PartId, { home: [number, number, number]; out: [number, number, number]; tag: number }> = {
  vault: { home: [-2.1, 0, 0], out: [-2.4, 1.1, -0.3], tag: 0.95 },
  rules: { home: [-0.45, 0, 0], out: [-0.9, -1.2, 0.6], tag: 0.55 },
  solana: { home: [0.45, 0, 0], out: [0.8, 1.25, 0.4], tag: 0.75 },
  agent: { home: [2.1, 0, 0], out: [2.4, -1.0, -0.3], tag: 1.05 },
};
const ORDER: PartId[] = ["vault", "rules", "agent", "solana"];

type Props = {
  labels: RefObject<(HTMLElement | null)[]>; // DOM labels, moved over each piece every frame
  explode: boolean;
  selected: PartId | null;
  onSelect: (id: PartId) => void;
  reduced: boolean;
  mobile: boolean;
};

function Pieces({ labels, explode, selected, onSelect, reduced }: Omit<Props, "mobile">) {
  const refs = useRef<Partial<Record<PartId, Group | null>>>({});
  const amount = useRef(0);
  const doorMat = useRef<MeshPhysicalMaterial>(null);
  const tipMat = useRef<MeshBasicMaterial>(null);
  const eyeMats = useRef<(MeshBasicMaterial | null)[]>([]);
  const rope = useMemo(
    () => new CatmullRomCurve3([new Vector3(-1.3, 0, 0), new Vector3(0, -0.05, 0), new Vector3(1.4, 0, 0)]),
    [],
  );

  const tmp = useMemo(() => new Vector3(), []);
  useFrame((state, dt) => {
    const target = explode ? 1 : 0;
    amount.current = reduced ? target : amount.current + (target - amount.current) * (1 - Math.exp(-4 * dt));
    const e = amount.current;
    (Object.keys(LAYOUT) as PartId[]).forEach((id) => {
      const g = refs.current[id];
      if (!g) return;
      const { home, out } = LAYOUT[id];
      g.position.set(home[0] + (out[0] - home[0]) * e, home[1] + (out[1] - home[1]) * e, home[2] + (out[2] - home[2]) * e);
      const lift = selected === id ? 1.08 : 1;
      g.scale.setScalar(g.scale.x + (lift - g.scale.x) * 0.15);
      if (!reduced) g.rotation.y = Math.sin(state.clock.elapsedTime * 0.6 + home[0]) * 0.12 * e;
    });
    // Project each piece to the screen and move its DOM label there.
    ORDER.forEach((id, i) => {
      const g = refs.current[id];
      const el = labels.current[i];
      if (!g || !el) return;
      tmp.set(0, LAYOUT[id].tag, 0);
      g.localToWorld(tmp);
      tmp.project(state.camera);
      const x = (tmp.x * 0.5 + 0.5) * state.size.width;
      const y = (-tmp.y * 0.5 + 0.5) * state.size.height;
      el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      el.style.opacity = tmp.z < 1 ? "1" : "0";
    });
  });

  return (
    <>
      <group ref={(g) => { refs.current.vault = g; }} onClick={(e) => { e.stopPropagation(); onSelect("vault"); }}>
        <group scale={0.8}><Vault doorMat={doorMat} x={0} /></group>
      </group>
      <group ref={(g) => { refs.current.rules = g; }} onClick={(e) => { e.stopPropagation(); onSelect("rules"); }}>
        <mesh>
          <tubeGeometry args={[rope, 40, 0.05, 10, false]} />
          <meshPhysicalMaterial color="#9945ff" roughness={0.25} clearcoat={1} />
        </mesh>
        {[-0.55, 0, 0.55].map((x) => (
          <mesh key={x} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.24, 0.035, 12, 40]} />
            <meshBasicMaterial color="#b98cff" toneMapped={false} />
          </mesh>
        ))}
      </group>
      <group ref={(g) => { refs.current.solana = g; }} onClick={(e) => { e.stopPropagation(); onSelect("solana"); }}>
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.5, 0.025, 10, 64, Math.PI * 1.6]} />
          <meshBasicMaterial color="#00d4ff" toneMapped={false} />
        </mesh>
        <mesh>
          <octahedronGeometry args={[0.18, 0]} />
          <meshPhysicalMaterial color="#14f195" emissive="#0a6a44" metalness={0.3} roughness={0.2} />
        </mesh>
      </group>
      <group ref={(g) => { refs.current.agent = g; }} onClick={(e) => { e.stopPropagation(); onSelect("agent"); }}>
        <group scale={0.8}><Agent eyeMats={eyeMats} tipMat={tipMat} paused={false} /></group>
      </group>
    </>
  );
}

/** Keeps all four pieces in frame: narrower viewports get a more distant camera. */
function FitCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    camera.position.setLength(aspect < 1.3 ? (9 * 1.3) / aspect : 9);
  }, [camera, size]);
  return null;
}

export default function ExplodedLeash({ labels, explode, selected, onSelect, reduced, mobile }: Props) {
  return (
    <Canvas dpr={[1, mobile ? 1.5 : 2]} camera={{ fov: 36, position: [0, 0.8, mobile ? 14 : 10.5] }}
      gl={{ antialias: !mobile, alpha: true }}>
      <ambientLight intensity={0.5} />
      <directionalLight position={[3, 5, 6]} intensity={1.8} />
      <pointLight position={[-4, 2, 3]} intensity={30} color="#9945ff" />
      <pointLight position={[4, -1, 3]} intensity={22} color="#14f195" />
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={2} color="#9945ff" position={[-5, 3, 2]} scale={[6, 3, 1]} />
        <Lightformer intensity={1.6} color="#14f195" position={[5, -1, 2]} scale={[6, 3, 1]} />
        <Lightformer intensity={1.6} color="#ffffff" position={[0, 6, 4]} scale={[10, 2, 1]} />
      </Environment>
      <FitCamera />
      <Pieces labels={labels} explode={explode} selected={selected} onSelect={onSelect} reduced={reduced} />
      <OrbitControls enableZoom={false} enablePan={false} autoRotate={!reduced && !selected} autoRotateSpeed={0.6}
        minPolarAngle={Math.PI / 3} maxPolarAngle={Math.PI / 1.7} />
    </Canvas>
  );
}
