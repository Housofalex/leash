"use client";
import { Environment, Lightformer, RoundedBox } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending, BufferAttribute, CatmullRomCurve3, Color, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, PerspectiveCamera, Points, SphereGeometry, TubeGeometry, Vector3,
} from "three";
import type { LeashEvent } from "../LeashVisual";
import { Rope } from "./rope";

export type Shot = { pos: [number, number, number]; look: [number, number, number] };

export type LeashSceneProps = {
  tension: number;          // 0..1 share of the rolling 24-hour limit used
  paused?: boolean;
  event?: LeashEvent | null;
  attached?: number;        // 0..1 how far the rope has reached the agent
  rules?: number;           // 0..1 rule rings visible
  checker?: number;         // 0..1 Solana checkpoint ring visible
  drift?: number;           // 0..1 agent drifts toward the vault (story only)
  alarm?: number;           // 0..1 red warning glow on the vault
  shot?: Shot;
  reduced?: boolean;
  low?: boolean;            // lighter rendering for weak devices
};

const VAULT_X = -2.3;
const AGENT_HOME = 2.3;
const ANCHOR_Y = 0.05;
const ROPE_POINTS = 30;
const TUBE_SEGMENTS = 72;
const RADIAL = 10;
const GLOW_RADIAL = 10;
const PURPLE = new Color("#9945ff");
const GREEN = new Color("#14f195");
const DANGER = new Color("#ff4d6a");
// Small seeded PRNG so the particle field is the same on every render.
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UP = new Vector3(0, 1, 0);

const DEFAULT_SHOT: Shot = { pos: [0, 0.9, 7.2], look: [0, -0.1, 0] };

const VAULT_TURN = 0.35;
const AGENT_TURN = -0.35;
// Ring positions after the vault/agent are turned toward the camera (rotation about Y).
const vaultAnchor = new Vector3(VAULT_X + 0.78 * Math.cos(VAULT_TURN), ANCHOR_Y, -0.78 * Math.sin(VAULT_TURN));
const COLLAR_DX = -0.66 * Math.cos(AGENT_TURN);
const COLLAR_DZ = 0.66 * Math.sin(AGENT_TURN);
const collarAt = (agentX: number, y: number) => new Vector3(agentX + COLLAR_DX, ANCHOR_Y + y, COLLAR_DZ);
const homeDist = collarAt(AGENT_HOME, 0).distanceTo(vaultAnchor);
const restLength = (t: number) => homeDist * (1.04 + 0.3 * (1 - Math.min(1, Math.max(0, t))));

export default function LeashScene(props: LeashSceneProps) {
  const {
    tension, paused = false, event, attached = 1, rules = 1, checker = 1, drift = 0, alarm = 0,
    shot = DEFAULT_SHOT, reduced = false, low = false,
  } = props;

  const { camera, size } = useThree();
  const agentRef = useRef<Group>(null);
  const headRef = useRef<Group>(null);
  const vaultRing = useRef<Mesh>(null);
  const agentRing = useRef<Mesh>(null);
  const clipA = useRef<Group>(null);
  const clipB = useRef<Group>(null);
  const ropeMesh = useRef<Mesh>(null);
  const glowMesh = useRef<Mesh>(null);
  const tokenRefs = useRef<(Mesh | null)[]>([]);
  const ruleRefs = useRef<(Mesh | null)[]>([]);
  const checkerRef = useRef<Mesh>(null);
  const eyeMats = useRef<(MeshBasicMaterial | null)[]>([]);
  const tipMat = useRef<MeshBasicMaterial>(null);
  const doorMat = useRef<MeshPhysicalMaterial>(null);
  const ropeMat = useMemo(
    () => new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.15, emissive: new Color("#1a0b33") }),
    [],
  );
  const glowMat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, toneMapped: false }),
    [],
  );

  // Simulation state lives in a ref so frames don't cause React renders.
  const sim = useRef({
    rope: new Rope(ROPE_POINTS, vaultAnchor, collarAt(AGENT_HOME, 0), restLength(tension)),
    agentX: AGENT_HOME, agentV: 0, lunge: 0,
    length: restLength(tension), lengthTarget: restLength(tension),
    red: 0, shake: 0, bob: 0,
    tokens: [] as { start: number }[],
    camPos: new Vector3(...shot.pos), camLook: new Vector3(...shot.look),
    attach: attached, rules: rules, checker: checker, drift: drift, alarm: alarm,
    clock: 0, snapAt: -1, snapped: false, checkerPulse: 0,
  });


  useEffect(() => {
    if (sim.current.snapAt < 0) sim.current.lengthTarget = restLength(tension);
  }, [tension]);

  useEffect(() => {
    if (!event) return;
    const s = sim.current;
    if (event.kind === "pay") {
      s.tokens.push({ start: s.clock });
    } else {
      s.snapAt = s.clock;
      s.snapped = false;
      if (reduced) s.red = 1;
    }
  }, [event?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const particles = useMemo(() => {
    const rand = mulberry32(7);
    const n = low ? 120 : 260;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rand() - 0.5) * 22;
      pos[i * 3 + 1] = (rand() - 0.5) * 12;
      pos[i * 3 + 2] = -2 - rand() * 10;
      const c = PURPLE.clone().lerp(GREEN, rand());
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    return { pos, col };
  }, [low]);
  const particlesRef = useRef<Points>(null);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const s = sim.current;
    s.clock += dt;
    const ease = (cur: number, target: number, rate: number) => (reduced ? target : cur + (target - cur) * (1 - Math.exp(-rate * dt)));

    s.attach = ease(s.attach, attached, 2.2);
    s.rules = ease(s.rules, rules, 3);
    s.checker = ease(s.checker, checker, 3);
    s.drift = ease(s.drift, drift, 1.4);
    s.alarm = ease(s.alarm, alarm, 3);

    // Snap sequence: strain outward, then the rope shortens and yanks the agent back.
    if (s.snapAt >= 0) {
      const t = s.clock - s.snapAt;
      if (reduced) {
        if (t > 1.8) { s.red = 0; s.snapAt = -1; }
      } else {
        // Each phase fires once on the first frame past its time, so slow frame rates can't skip it.
        if (t < 0.32) { s.lunge = 1.1; s.lengthTarget = restLength(1) * 0.98; }
        else if (!s.snapped) { s.snapped = true; s.lunge = 0; s.length = homeDist * 0.86; s.lengthTarget = homeDist * 0.86; s.shake = 1; s.red = 1; }
        else if (t > 1.5) { s.lengthTarget = restLength(tension); }
        if (t > 2.4) s.snapAt = -1;
      }
    }
    s.red = Math.max(0, s.red - dt * (s.snapAt >= 0 ? 0.15 : 1.2));
    s.shake = Math.max(0, s.shake - dt * 2.2);
    s.length = ease(s.length, s.lengthTarget, s.snapAt >= 0 ? 12 : 1.6);

    // Agent: spring to its home (minus story drift, plus lunge), pulled back by a taut rope.
    const home = AGENT_HOME - s.drift * 1.5 + s.lunge;
    if (reduced) {
      s.agentX = home - (s.red > 0.5 ? 0.25 : 0);
    } else {
      let acc = (home - s.agentX) * 26 - s.agentV * 6.5;
      const collar = collarAt(s.agentX, 0);
      const over = s.rope.tension(vaultAnchor, collar);
      if (s.attach > 0.98 && over > 0) acc -= over * 520;
      s.agentV += acc * dt;
      s.agentX += s.agentV * dt;
    }
    s.bob = Math.max(0, s.bob - dt * 2);
    const floatY = reduced ? 0 : Math.sin(s.clock * 1.6) * 0.06 + Math.sin(s.clock * 9) * 0.05 * s.bob;
    if (agentRef.current) agentRef.current.position.set(s.agentX, floatY, 0);
    if (headRef.current) headRef.current.rotation.z = reduced ? 0 : -s.agentV * 0.02;

    // Rope ends are read from the actual ring meshes, so they follow every movement,
    // tilt and float of the vault and agent exactly.
    const start = vaultAnchor.clone();
    const collar = collarAt(s.agentX, floatY);
    if (vaultRing.current) { vaultRing.current.updateWorldMatrix(true, false); vaultRing.current.getWorldPosition(start); }
    if (agentRing.current) { agentRing.current.updateWorldMatrix(true, false); agentRing.current.getWorldPosition(collar); }
    const end = start.clone().lerp(collar, s.attach);
    // While the snap is pulling, the rope is never longer than the gap: it stays straight and taut.
    const gap = start.distanceTo(end);
    const snapping = s.snapAt >= 0 && s.clock - s.snapAt > 0.3 && s.clock - s.snapAt < 1.4;
    const ropeLen = s.attach < 0.999 ? Math.max(0.05, gap * 1.05) : snapping ? Math.min(s.length, gap * 0.995) : s.length;
    s.rope.length = ropeLen;
    s.rope.step(dt, start, end);

    // Clips: a metal sleeve + cap on each rope end, aligned with the rope and overlapping
    // the ring, so the open tube end is never visible from any angle.
    const pts = s.rope.points;
    const placeClip = (g: Group | null, at: Vector3, toward: Vector3) => {
      if (!g) return;
      const dir = toward.clone().sub(at);
      if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0);
      dir.normalize();
      g.position.copy(at);
      g.quaternion.setFromUnitVectors(UP, dir);
    };
    placeClip(clipA.current, start, pts[Math.min(2, pts.length - 1)]);
    placeClip(clipB.current, end, pts[Math.max(0, pts.length - 3)]);

    const visible = s.attach > 0.02;
    if (ropeMesh.current && glowMesh.current) {
      ropeMesh.current.visible = visible;
      if (clipA.current) clipA.current.visible = visible;
      if (clipB.current) clipB.current.visible = visible;
      glowMesh.current.visible = visible && !low;
      if (visible) {
        const curve = new CatmullRomCurve3(s.rope.points);
        const tube = new TubeGeometry(curve, TUBE_SEGMENTS, 0.06, RADIAL, false);
        const glow = low ? null : new TubeGeometry(curve, TUBE_SEGMENTS, 0.14, GLOW_RADIAL, false);
        const c = new Color();
        const colorBuf = new Float32Array((TUBE_SEGMENTS + 1) * (RADIAL + 1) * 3);
        for (let i = 0; i <= TUBE_SEGMENTS; i++) {
          c.copy(PURPLE).lerp(GREEN, i / TUBE_SEGMENTS).lerp(DANGER, s.red);
          for (let j = 0; j <= RADIAL; j++) {
            const k = (i * (RADIAL + 1) + j) * 3;
            colorBuf[k] = c.r; colorBuf[k + 1] = c.g; colorBuf[k + 2] = c.b;
          }
        }
        tube.setAttribute("color", new BufferAttribute(colorBuf, 3));
        ropeMesh.current.geometry.dispose();
        ropeMesh.current.geometry = tube;
        if (glow) {
          const gc = new Float32Array((TUBE_SEGMENTS + 1) * (GLOW_RADIAL + 1) * 3);
          for (let i = 0; i <= TUBE_SEGMENTS; i++) {
            // Additive glow: fading to black at both ends makes it vanish before the clips.
            const u = i / TUBE_SEGMENTS;
            const fade = Math.min(1, Math.max(0, (Math.min(u, 1 - u) - 0.07) / 0.25));
            c.copy(PURPLE).lerp(GREEN, u).lerp(DANGER, s.red).multiplyScalar(fade * fade * (3 - 2 * fade));
            for (let j = 0; j <= GLOW_RADIAL; j++) {
              const k = (i * (GLOW_RADIAL + 1) + j) * 3;
              gc[k] = c.r; gc[k + 1] = c.g; gc[k + 2] = c.b;
            }
          }
          glow.setAttribute("color", new BufferAttribute(gc, 3));
          glowMesh.current.geometry.dispose();
          glowMesh.current.geometry = glow;
        }

        // Tokens travel the rope; the checkpoint ring flashes as they pass.
        s.tokens = s.tokens.filter((tk) => s.clock - tk.start < 1.3);
        tokenRefs.current.forEach((m, i) => {
          if (!m) return;
          const tk = s.tokens[i];
          if (!tk || reduced) { m.visible = false; return; }
          const u = Math.min(1, (s.clock - tk.start) / 1.2);
          const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          m.visible = true;
          m.position.copy(curve.getPointAt(e));
          m.rotation.y += dt * 6;
          if (Math.abs(e - 0.5) < 0.05) s.checkerPulse = 1;
          if (u >= 1) s.bob = 1;
        });

        const ringAt = [0.28, 0.5, 0.72];
        ruleRefs.current.forEach((m, i) => {
          if (!m) return;
          const u = ringAt[i];
          const appear = Math.min(1, Math.max(0, s.rules * 3 - i));
          m.visible = appear > 0.01;
          m.scale.setScalar(Math.max(0.001, appear));
          m.position.copy(curve.getPointAt(u));
          m.lookAt(curve.getPointAt(Math.min(1, u + 0.02)));
        });
        if (checkerRef.current) {
          const m = checkerRef.current;
          s.checkerPulse = Math.max(0, s.checkerPulse - dt * 2.5);
          m.visible = s.checker > 0.01;
          m.scale.setScalar(Math.max(0.001, s.checker * (1 + s.checkerPulse * 0.35)));
          m.position.copy(curve.getPointAt(0.5));
          m.lookAt(curve.getPointAt(0.52));
          m.rotateZ(s.clock * 0.8);
        }
      }
    }

    // Eyes and lights react to state.
    const eyeColor = s.red > 0.05 ? DANGER : paused ? new Color("#5a5866") : GREEN;
    eyeMats.current.forEach((m) => m?.color.copy(eyeColor));
    tipMat.current?.color.copy(s.red > 0.05 || paused ? DANGER : PURPLE);
    doorMat.current?.emissive.copy(DANGER).multiplyScalar(s.alarm * 0.6);

    // Camera: glide to the current shot, pull back on tall screens, shake on snap.
    const aspect = size.width / Math.max(1, size.height);
    // Tall screens: pull back and recenter so both the vault and the agent stay in frame.
    const narrow = aspect < 1;
    const fit = narrow ? Math.min(2.7, 1.3 / aspect) : 1;
    const look = new Vector3(shot.look[0] * (narrow ? 0.35 : 1), shot.look[1], shot.look[2]);
    const pos = new Vector3(shot.pos[0] * (narrow ? 0.5 : 1), shot.pos[1], shot.pos[2]).sub(look).multiplyScalar(fit).add(look);
    if (reduced) { s.camPos.copy(pos); s.camLook.copy(look); }
    else {
      s.camPos.lerp(pos, 1 - Math.exp(-1.8 * dt));
      s.camLook.lerp(look, 1 - Math.exp(-1.8 * dt));
    }
    const sh = reduced ? 0 : s.shake * s.shake * 0.12;
    camera.position.set(s.camPos.x + (Math.random() - 0.5) * sh, s.camPos.y + (Math.random() - 0.5) * sh, s.camPos.z);
    camera.lookAt(s.camLook);
    (camera as PerspectiveCamera).updateProjectionMatrix();

    if (particlesRef.current && !reduced) particlesRef.current.rotation.y += dt * 0.01;
  });

  return (
    <>
      <fog attach="fog" args={["#050507", 9, 22]} />
      <ambientLight intensity={0.35} />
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

      <points ref={particlesRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles.pos, 3]} />
          <bufferAttribute attach="attributes-color" args={[particles.col, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.05} vertexColors transparent opacity={0.6} depthWrite={false} sizeAttenuation />
      </points>

      <Vault doorMat={doorMat} ringRef={vaultRing} />

      <group ref={agentRef} position={[AGENT_HOME, 0, 0]}>
        <group ref={headRef}>
          <Agent eyeMats={eyeMats} tipMat={tipMat} paused={paused} ringRef={agentRing} />
        </group>
      </group>

      <mesh ref={ropeMesh} material={ropeMat} />
      <RopeClip ref={clipA} />
      <RopeClip ref={clipB} />
      <mesh ref={glowMesh} material={glowMat} />

      {[0, 1, 2].map((i) => (
        <mesh key={`tok${i}`} ref={(m) => { tokenRefs.current[i] = m; }} visible={false} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.14, 0.14, 0.04, 24]} />
          <meshBasicMaterial color="#14f195" toneMapped={false} />
        </mesh>
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={`rule${i}`} ref={(m) => { ruleRefs.current[i] = m; }} visible={false}>
          <torusGeometry args={[0.22, 0.03, 10, 40]} />
          <meshBasicMaterial color="#b98cff" toneMapped={false} />
        </mesh>
      ))}
      <mesh ref={checkerRef} visible={false}>
        <torusGeometry args={[0.48, 0.018, 8, 64, Math.PI * 1.6]} />
        <meshBasicMaterial color="#00d4ff" toneMapped={false} />
      </mesh>
    </>
  );
}

type MatRef<T> = React.RefObject<T | null>;

export function Vault({ doorMat, x = VAULT_X, ringRef, ring = true, turn = VAULT_TURN }: {
  doorMat: MatRef<MeshPhysicalMaterial>; x?: number; ringRef?: MatRef<Mesh>; ring?: boolean; turn?: number;
}) {
  return (
    <group position={[x, 0, 0]} rotation={[0, turn, 0]}>
      <RoundedBox args={[1.45, 1.45, 1.1]} radius={0.16} smoothness={4}>
        <meshPhysicalMaterial color="#2b2638" metalness={0.65} roughness={0.32} clearcoat={1} />
      </RoundedBox>
      <RoundedBox args={[1.12, 1.12, 0.12]} radius={0.08} position={[0, 0, 0.56]}>
        <meshPhysicalMaterial ref={doorMat} color="#3a3350" metalness={0.6} roughness={0.3} clearcoat={1} emissive="#000000" />
      </RoundedBox>
      <mesh position={[0, 0, 0.64]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.24, 0.24, 0.08, 40]} />
        <meshPhysicalMaterial color="#cfcbe0" metalness={1} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.13, 0.69]}>
        <boxGeometry args={[0.03, 0.12, 0.02]} />
        <meshBasicMaterial color="#14f195" toneMapped={false} />
      </mesh>
      <mesh ref={ringRef} visible={ring} position={[0.78, 0.05, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.12, 0.04, 14, 36]} />
        <meshPhysicalMaterial color="#d7d3e8" metalness={1} roughness={0.2} />
      </mesh>
    </group>
  );
}

export function Agent({ eyeMats, tipMat, paused, ringRef, collar = true, turn = AGENT_TURN }: {
  eyeMats: React.RefObject<(MeshBasicMaterial | null)[]>; tipMat: MatRef<MeshBasicMaterial>; paused: boolean;
  ringRef?: MatRef<Mesh>; collar?: boolean; turn?: number;
}) {
  const eye = useMemo(() => new SphereGeometry(0.085, 20, 20), []);
  return (
    <group rotation={[0, turn, 0]}>
      <RoundedBox args={[1.2, 1.05, 1.0]} radius={0.3} smoothness={4}>
        <meshPhysicalMaterial color="#2a2538" metalness={0.5} roughness={0.3} clearcoat={1} />
      </RoundedBox>
      <RoundedBox args={[0.9, 0.58, 0.06]} radius={0.12} position={[0, 0.02, 0.5]}>
        <meshPhysicalMaterial color="#05040a" metalness={0.2} roughness={0.05} clearcoat={1} />
      </RoundedBox>
      <group scale={[1, paused ? 0.18 : 1, 1]} position={[0, 0.05, 0.54]}>
        {[-0.2, 0.2].map((x, i) => (
          <mesh key={x} position={[x, 0, 0]} geometry={eye}>
            <meshBasicMaterial ref={(m) => { eyeMats.current[i] = m; }} color="#14f195" toneMapped={false} />
          </mesh>
        ))}
      </group>
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.025, 0.025, 0.34, 10]} />
        <meshPhysicalMaterial color="#cfcbe0" metalness={1} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.9, 0]}>
        <sphereGeometry args={[0.07, 16, 16]} />
        <meshBasicMaterial ref={tipMat} color="#9945ff" toneMapped={false} />
      </mesh>
      <mesh ref={ringRef} visible={collar} position={[-0.66, 0.05, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.12, 0.04, 14, 36]} />
        <meshPhysicalMaterial color="#d7d3e8" metalness={1} roughness={0.2} />
      </mesh>
    </group>
  );
}

/** Metal sleeve and cap that hides the rope end inside a ring. Local +Y points along the rope. */
export function RopeClip({ ref }: { ref: React.Ref<Group> }) {
  return (
    <group ref={ref} visible={false}>
      <mesh position={[0, 0.07, 0]}>
        <cylinderGeometry args={[0.085, 0.085, 0.2, 20]} />
        <meshPhysicalMaterial color="#d7d3e8" metalness={1} roughness={0.22} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.085, 20, 14]} />
        <meshPhysicalMaterial color="#d7d3e8" metalness={1} roughness={0.22} />
      </mesh>
      <mesh position={[0, 0.17, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.078, 0.018, 8, 24]} />
        <meshPhysicalMaterial color="#bfb9d4" metalness={1} roughness={0.3} />
      </mesh>
    </group>
  );
}
