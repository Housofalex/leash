"use client";
import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import {
  AdditiveBlending, BufferAttribute, CatmullRomCurve3, Color, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, PerspectiveCamera, Quaternion, TubeGeometry, Vector3,
} from "three";
import type { LeashEvent } from "../LeashVisual";
import { Agent, RopeClip, Vault } from "./LeashScene";
import { Rope } from "./rope";

export type MultiAgent = {
  id: string;
  color: string;
  tension: number;       // 0..1 share of the daily budget used
  paused: boolean;
  leashed: boolean;      // false: no rope yet
  event?: LeashEvent | null;
};

const PURPLE = new Color("#9945ff");
const DANGER = new Color("#ff4d6a");
const Z = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);
const TUBE_SEGMENTS = 64;
const RADIAL = 10;
// Distance from a box center to its surface along `dir` (XY plane), plus a small offset
// so the ring sits flush on the face instead of floating.
const surface = (dir: Vector3, halfX: number, halfY: number, offset: number) =>
  1 / Math.max(Math.abs(dir.x) / halfX, Math.abs(dir.y) / halfY) + offset;
const vaultSurface = (dir: Vector3) => surface(dir, 0.725, 0.725, 0.05);
const collarDist = (dir: Vector3) => surface(dir, 0.6, 0.525, 0.05);

/** Agents on an arc above and beside the vault: one agent sits to the right. */
export function agentLayout(n: number): { pos: Vector3; dir: Vector3; scale: number }[] {
  const radius = n <= 2 ? 3.2 : n <= 4 ? 3.5 : 3.9;
  const scale = n <= 3 ? 1 : n <= 5 ? 0.85 : 0.72;
  return Array.from({ length: n }, (_, i) => {
    const deg = n === 1 ? 0 : 168 - (i * 156) / (n - 1);
    const a = (deg * Math.PI) / 180;
    const dir = new Vector3(Math.cos(a), Math.sin(a) * 0.62, 0).normalize();
    return { pos: dir.clone().multiplyScalar(radius), dir, scale };
  });
}

type RigProps = {
  agent: MultiAgent;
  home: Vector3;
  dir: Vector3;
  scale: number;
  reduced: boolean;
  low: boolean;
  onSnap: () => void;
  anchor: (g: Group | null) => void;
};

function AgentRig({ agent, home, dir, scale, reduced, low, onSnap, anchor }: RigProps) {
  const color = useMemo(() => new Color(agent.color), [agent.color]);
  const vaultRing = useRef<Mesh>(null);
  const collarRing = useRef<Mesh>(null);
  const agentGroup = useRef<Group>(null);
  const rope = useRef<Mesh>(null);
  const glow = useRef<Mesh>(null);
  const clipA = useRef<Group>(null);
  const clipB = useRef<Group>(null);
  const token = useRef<Mesh>(null);
  const eyeMats = useRef<(MeshBasicMaterial | null)[]>([]);
  const tipMat = useRef<MeshBasicMaterial>(null);

  const ringQuat = useMemo(() => new Quaternion().setFromUnitVectors(Z, dir), [dir]);
  const ringAt = useMemo(() => dir.clone().multiplyScalar(vaultSurface(dir)), [dir]);
  const collarAt = useMemo(() => dir.clone().multiplyScalar(-collarDist(dir)), [dir]);
  const baseDist = home.length() - vaultSurface(dir) - collarDist(dir) * scale;
  const restLength = (t: number) => baseDist * (1.04 + 0.3 * (1 - Math.min(1, Math.max(0, t))));

  const sim = useRef({
    rope: new Rope(26, ringAt, home.clone().addScaledVector(collarAt, scale), restLength(agent.tension)),
    offset: 0, vel: 0, lunge: 0, length: restLength(agent.tension), target: restLength(agent.tension),
    red: 0, snapAt: -1, snapped: false, tokenAt: -1, clock: 0, bob: 0,
  });

  useEffect(() => {
    if (sim.current.snapAt < 0) sim.current.target = restLength(agent.tension);
  }, [agent.tension]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const ev = agent.event;
    if (!ev || !agent.leashed) return;
    const s = sim.current;
    if (ev.kind === "pay") s.tokenAt = s.clock;
    else { s.snapAt = s.clock; s.snapped = false; if (reduced) s.red = 1; }
  }, [agent.event?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, raw) => {
    const dt = Math.min(raw, 1 / 30);
    const s = sim.current;
    s.clock += dt;

    if (s.snapAt >= 0) {
      const t = s.clock - s.snapAt;
      if (reduced) { if (t > 1.8) { s.red = 0; s.snapAt = -1; } }
      else {
        // Each phase fires once on the first frame past its time, so slow frame rates can't skip it.
        if (t < 0.32) { s.lunge = 0.9; s.target = restLength(1) * 0.98; }
        else if (!s.snapped) { s.snapped = true; onSnap(); s.lunge = 0; s.length = baseDist * 0.86; s.target = baseDist * 0.86; s.red = 1; }
        else if (t > 1.5) s.target = restLength(agent.tension);
        if (t > 2.4) s.snapAt = -1;
      }
    }
    s.red = Math.max(0, s.red - dt * (s.snapAt >= 0 ? 0.15 : 1.2));
    s.length = reduced ? s.target : s.length + (s.target - s.length) * (1 - Math.exp(-(s.snapAt >= 0 ? 12 : 1.6) * dt));

    // The agent moves along its direction from the vault: spring home, pulled back by a taut rope.
    if (reduced) s.offset = s.red > 0.5 ? -0.25 : 0;
    else {
      let acc = (s.lunge - s.offset) * 26 - s.vel * 6.5;
      const gap = baseDist + s.offset;
      if (agent.leashed && gap > s.length) acc -= (gap - s.length) * 520;
      s.vel += acc * dt;
      s.offset += s.vel * dt;
    }
    s.bob = Math.max(0, s.bob - dt * 2);
    const floatY = reduced ? 0 : Math.sin(s.clock * 1.5 + home.x) * 0.05 + Math.sin(s.clock * 9) * 0.05 * s.bob;
    agentGroup.current?.position.copy(home).addScaledVector(dir, s.offset).setY(home.y + dir.y * s.offset + floatY);

    const start = ringAt.clone();
    const end = start.clone();
    if (vaultRing.current) { vaultRing.current.updateWorldMatrix(true, false); vaultRing.current.getWorldPosition(start); }
    if (collarRing.current) { collarRing.current.updateWorldMatrix(true, false); collarRing.current.getWorldPosition(end); }
    const gap = start.distanceTo(end);
    const snapping = s.snapAt >= 0 && s.clock - s.snapAt > 0.3 && s.clock - s.snapAt < 1.4;
    s.rope.length = snapping ? Math.min(s.length, gap * 0.995) : s.length;
    s.rope.step(dt, start, end);

    const show = agent.leashed;
    for (const m of [rope.current, glow.current]) if (m) m.visible = show && (m !== glow.current || !low);
    if (clipA.current) clipA.current.visible = show;
    if (clipB.current) clipB.current.visible = show;
    if (!show || !rope.current) return;

    const curve = new CatmullRomCurve3(s.rope.points);
    const tube = new TubeGeometry(curve, TUBE_SEGMENTS, 0.055, RADIAL, false);
    const colors = new Float32Array((TUBE_SEGMENTS + 1) * (RADIAL + 1) * 3);
    const c = new Color();
    for (let i = 0; i <= TUBE_SEGMENTS; i++) {
      c.copy(PURPLE).lerp(color, i / TUBE_SEGMENTS).lerp(DANGER, s.red);
      for (let j = 0; j <= RADIAL; j++) colors.set([c.r, c.g, c.b], (i * (RADIAL + 1) + j) * 3);
    }
    tube.setAttribute("color", new BufferAttribute(colors, 3));
    rope.current.geometry.dispose();
    rope.current.geometry = tube;

    if (glow.current && !low) {
      const g = new TubeGeometry(curve, TUBE_SEGMENTS, 0.13, RADIAL, false);
      const gc = new Float32Array((TUBE_SEGMENTS + 1) * (RADIAL + 1) * 3);
      for (let i = 0; i <= TUBE_SEGMENTS; i++) {
        const u = i / TUBE_SEGMENTS;
        const f = Math.min(1, Math.max(0, (Math.min(u, 1 - u) - 0.07) / 0.25));
        c.copy(PURPLE).lerp(color, u).lerp(DANGER, s.red).multiplyScalar(f * f * (3 - 2 * f));
        for (let j = 0; j <= RADIAL; j++) gc.set([c.r, c.g, c.b], (i * (RADIAL + 1) + j) * 3);
      }
      g.setAttribute("color", new BufferAttribute(gc, 3));
      glow.current.geometry.dispose();
      glow.current.geometry = g;
    }

    const place = (grp: Group | null, at: Vector3, toward: Vector3) => {
      if (!grp) return;
      const d = toward.clone().sub(at);
      if (d.lengthSq() < 1e-8) d.copy(dir);
      grp.position.copy(at);
      grp.quaternion.setFromUnitVectors(UP, d.normalize());
    };
    const pts = s.rope.points;
    place(clipA.current, start, pts[2]);
    place(clipB.current, end, pts[pts.length - 3]);

    if (token.current) {
      const u = s.tokenAt >= 0 && !reduced ? (s.clock - s.tokenAt) / 1.1 : 2;
      token.current.visible = u >= 0 && u <= 1;
      if (u <= 1) token.current.position.copy(curve.getPointAt(Math.max(0, Math.min(1, u))));
      if (u > 1 && s.tokenAt >= 0) { s.tokenAt = -1; s.bob = 1; }
    }

    const eye = s.red > 0.05 ? DANGER : agent.paused ? new Color("#5a5866") : color;
    eyeMats.current.forEach((m) => m?.color.copy(eye));
    tipMat.current?.color.copy(s.red > 0.05 || agent.paused ? DANGER : color);
  });

  return (
    <>
      <mesh ref={vaultRing} position={ringAt} quaternion={ringQuat}>
        <torusGeometry args={[0.12, 0.04, 14, 36]} />
        <meshPhysicalMaterial color="#d7d3e8" metalness={1} roughness={0.2} />
      </mesh>
      <group ref={(g) => { agentGroup.current = g; anchor(g); }} position={home} scale={scale}>
        <Agent eyeMats={eyeMats} tipMat={tipMat} paused={agent.paused} collar={false} turn={0} />
        <mesh ref={collarRing} position={collarAt} quaternion={ringQuat}>
          <torusGeometry args={[0.12, 0.04, 14, 36]} />
          <meshPhysicalMaterial color="#d7d3e8" metalness={1} roughness={0.2} />
        </mesh>
      </group>
      <mesh ref={rope}>
        <meshPhysicalMaterial vertexColors roughness={0.22} metalness={0.1} clearcoat={1} clearcoatRoughness={0.15} emissive="#1a0b33" />
      </mesh>
      <mesh ref={glow}>
        <meshBasicMaterial vertexColors transparent opacity={0.22} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
      <RopeClip ref={clipA} />
      <RopeClip ref={clipB} />
      <mesh ref={token} visible={false} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.12, 0.12, 0.035, 24]} />
        <meshBasicMaterial color={agent.color} toneMapped={false} />
      </mesh>
    </>
  );
}

export type MultiLeashSceneProps = {
  agents: MultiAgent[];
  reduced: boolean;
  low: boolean;
  anchors: RefObject<(Group | null)[]>; // agent groups, for projecting DOM labels
};

export default function MultiLeashScene({ agents, reduced, low, anchors }: MultiLeashSceneProps) {
  const { camera, size } = useThree();
  const layout = useMemo(() => agentLayout(agents.length), [agents.length]);
  const doorMat = useRef<MeshPhysicalMaterial>(null);
  const shake = useRef(0);
  const camPos = useRef(new Vector3(0, 1.2, 10));

  // Frame the vault and every agent, whatever the canvas shape.
  const frame = useMemo(() => {
    const xs = [-0.9, 0.9, ...layout.map((l) => l.pos.x)]; // labels need extra room at the sides
    const ys = [-0.9, 0.9, ...layout.map((l) => l.pos.y)];
    const minX = Math.min(...xs) - 1.5, maxX = Math.max(...xs) + 1.5;
    const minY = Math.min(...ys) - 0.6, maxY = Math.max(...ys) + 1.7; // room for name labels
    return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, halfW: (maxX - minX) / 2, halfH: (maxY - minY) / 2 };
  }, [layout]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 1 / 30);
    const aspect = size.width / Math.max(1, size.height);
    const t = Math.tan((38 / 2) * (Math.PI / 180));
    const dist = Math.max(frame.halfH / t, frame.halfW / (t * aspect));
    const target = new Vector3(frame.cx, frame.cy + 0.3, dist);
    if (reduced) camPos.current.copy(target);
    else camPos.current.lerp(target, 1 - Math.exp(-2 * dt));
    shake.current = Math.max(0, shake.current - dt * 2.2);
    const sh = reduced ? 0 : shake.current * shake.current * 0.1;
    camera.position.set(camPos.current.x + (Math.random() - 0.5) * sh, camPos.current.y + (Math.random() - 0.5) * sh, camPos.current.z);
    camera.lookAt(frame.cx, frame.cy, 0);
    (camera as PerspectiveCamera).updateProjectionMatrix();
  });

  return (
    <>
      <fog attach="fog" args={["#050507", 12, 28]} />
      <ambientLight intensity={0.4} />
      <directionalLight position={[3, 5, 6]} intensity={1.8} />
      <directionalLight position={[0, 2, -6]} intensity={1.2} color="#b48cff" />
      <pointLight position={[-4, 2, 3]} intensity={30} color="#9945ff" />
      <pointLight position={[4, -1, 3]} intensity={22} color="#14f195" />
      {!low && (
        <Environment resolution={128} frames={1}>
          <Lightformer intensity={2} color="#9945ff" position={[-5, 3, 2]} scale={[6, 3, 1]} />
          <Lightformer intensity={1.6} color="#14f195" position={[5, -1, 2]} scale={[6, 3, 1]} />
          <Lightformer intensity={1.6} color="#ffffff" position={[0, 6, 4]} scale={[10, 2, 1]} />
          <Lightformer intensity={0.8} color="#ffffff" position={[0, 0, 8]} scale={[12, 6, 1]} />
        </Environment>
      )}
      <group rotation={[0, 0, 0]}>
        <Vault doorMat={doorMat} x={0} ring={false} turn={0} />
      </group>
      {agents.map((a, i) => (
        <AgentRig key={a.id} agent={a} home={layout[i].pos} dir={layout[i].dir} scale={layout[i].scale}
          reduced={reduced} low={low} onSnap={() => { shake.current = 1; }}
          anchor={(g) => { anchors.current[i] = g; }} />
      ))}
    </>
  );
}
