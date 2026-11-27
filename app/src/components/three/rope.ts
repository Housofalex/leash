import { Vector3 } from "three";

/**
 * Verlet rope with both ends pinned. Cheap enough for phones (~30 points).
 * `length` is the rope's total rest length; when it is shorter than the distance
 * between the ends, the rope is taut and `tension()` reports the overstretch.
 */
export class Rope {
  readonly count: number;
  readonly points: Vector3[];
  private prev: Vector3[];
  length: number;

  constructor(count: number, a: Vector3, b: Vector3, length: number) {
    this.count = count;
    this.length = length;
    this.points = Array.from({ length: count }, (_, i) => a.clone().lerp(b, i / (count - 1)));
    this.prev = this.points.map((p) => p.clone());
  }

  step(dt: number, a: Vector3, b: Vector3, gravity = -9.8, iterations = 14) {
    const n = this.count;
    const damping = 0.985;
    const g = gravity * dt * dt;
    for (let i = 1; i < n - 1; i++) {
      const p = this.points[i];
      const q = this.prev[i];
      const vx = (p.x - q.x) * damping;
      const vy = (p.y - q.y) * damping;
      const vz = (p.z - q.z) * damping;
      q.copy(p);
      p.x += vx;
      p.y += vy + g;
      p.z += vz;
    }
    const seg = this.length / (n - 1);
    for (let k = 0; k < iterations; k++) {
      this.points[0].copy(a);
      this.points[n - 1].copy(b);
      for (let i = 0; i < n - 1; i++) {
        const p1 = this.points[i];
        const p2 = this.points[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dz = p2.z - p1.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const diff = (d - seg) / d;
        const w1 = i === 0 ? 0 : 0.5;
        const w2 = i + 1 === n - 1 ? 0 : 0.5;
        const s1 = w1 + w2 === 0 ? 0 : w1 / (w1 + w2);
        const s2 = w1 + w2 === 0 ? 0 : w2 / (w1 + w2);
        p1.x += dx * diff * s1;
        p1.y += dy * diff * s1;
        p1.z += dz * diff * s1;
        p2.x -= dx * diff * s2;
        p2.y -= dy * diff * s2;
        p2.z -= dz * diff * s2;
      }
    }
  }

  /** How much the end-to-end distance exceeds the rest length (0 when slack). */
  tension(a: Vector3, b: Vector3): number {
    return Math.max(0, a.distanceTo(b) - this.length);
  }
}
