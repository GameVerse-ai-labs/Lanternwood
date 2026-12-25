/** Pure description of the land: height, paths and tree positions. No rendering. */
import { LAYOUT, SHRINES } from '../layout.ts';

const { seed, lake, heart, worldRadius } = LAYOUT;
export const WATER_Y = 0;
export const WADE_Y = -0.55;

export function rng(s: number) {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function hash(x: number, z: number) {
  let n = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  return mix(mix(hash(ix, iz), hash(ix + 1, iz), u), mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}
export function fbm(x: number, z: number, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x, z); n += a; x = x * 2.03 + 17; z = z * 2.03 - 9; a *= 0.5; }
  return s / n;
}

const base = (x: number, z: number) => {
  const d = Math.hypot(x, z);
  return 1.4 + fbm(x / 52, z / 52) * 9.5 + smooth(142, 215, d) * 42 * (0.45 + fbm(x / 30 + 50, z / 30) * 0.9);
};
export const CLEARINGS = [{ x: heart.x, z: heart.z, clear: heart.clear }, ...SHRINES.map(({ x, z, clear }) => ({ x, z, clear }))];
const levels = CLEARINGS.map((c) => base(c.x, c.z));

export function height(x: number, z: number) {
  let h = base(x, z);
  CLEARINGS.forEach((c, i) => {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.clear * 1.9) h = mix(h, levels[i] + (noise(x / 3, z / 3) - 0.5) * 0.25, 1 - smooth(c.clear * 0.8, c.clear * 1.9, d));
  });
  const l = Math.hypot(x - lake.x, z - lake.z) + (noise(x / 9, z / 9) - 0.5) * 7;
  return l < lake.r + 16 ? mix(h, -2.6, 1 - smooth(lake.r - 10, lake.r + 16, l)) : h;
}

// Trails link the Heart Tree to the shrines; the lake blocks a direct one to shrine 3.
const TRAILS = [[0, 1], [0, 2], [0, 3], [0, 5], [0, 6], [6, 4]].map(([a, b]) => [CLEARINGS[a], CLEARINGS[b]]);
/** 1 on a trail, fading to 0 beside it. */
export function trail(x: number, z: number) {
  const px = x + (noise(x / 14, z / 14) - 0.5) * 13, pz = z + (noise(x / 14 + 40, z / 14) - 0.5) * 13;
  let best = 99;
  for (const [a, b] of TRAILS) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz));
    best = Math.min(best, Math.hypot(px - a.x - dx * t, pz - a.z - dz * t));
  }
  return 1 - smooth(0.7, 2.6, best);
}
export const inClearing = (x: number, z: number, pad = 0) => CLEARINGS.some((c) => Math.hypot(x - c.x, z - c.z) < c.clear + pad);
export const lakeDist = (x: number, z: number) => Math.hypot(x - lake.x, z - lake.z);

export interface Tree { x: number; z: number; y: number; scale: number; turn: number; kind: number; r: number }
export function plantTrees(): Tree[] {
  const out: Tree[] = [], rand = rng(seed), step = 6.6;
  for (let gx = -200; gx <= 200; gx += step) for (let gz = -200; gz <= 200; gz += step) {
    const x = gx + (rand() - 0.5) * step * 0.95, z = gz + (rand() - 0.5) * step * 0.95;
    const roll = rand(), size = rand(), turn = rand() * 6.283, pick = rand();
    const d = Math.hypot(x, z);
    if (d > 200 || inClearing(x, z, 1.5) || height(x, z) < 0.7 || trail(x, z) > 0.02) continue;
    if (d < worldRadius && roll > 0.35 + fbm(x / 26 + 9, z / 26, 2) * 0.75) continue;
    const pine = fbm(x / 60 - 30, z / 60 + 12, 2) + (d > worldRadius ? 0.3 : 0) > 0.5;
    const kind = pine ? (pick < 0.5 ? 0 : 1) : pick < 0.42 ? 2 : pick < 0.84 ? 3 : 4;
    const scale = 0.72 + size * size * 0.95;
    out.push({ x, z, y: height(x, z) - 0.15, scale, turn, kind, r: 0.42 * scale });
  }
  return out;
}

/** Circle colliders in a coarse grid. */
export class Colliders {
  private grid = new Map<number, { x: number; z: number; r: number }[]>();
  private key(x: number, z: number) { return Math.floor(x / 8) * 1000 + Math.floor(z / 8); }
  add(x: number, z: number, r: number) {
    const k = this.key(x, z), cell = this.grid.get(k);
    if (cell) cell.push({ x, z, r }); else this.grid.set(k, [{ x, z, r }]);
  }
  /** Push a circle out of everything it overlaps. */
  resolve(x: number, z: number, r: number): [number, number] {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const c of this.grid.get(this.key(x + i * 8, z + j * 8)) ?? []) {
        const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), m = r + c.r;
        if (d < m && d > 1e-5) { x = c.x + (dx / d) * m; z = c.z + (dz / d) * m; }
      }
    return [x, z];
  }
}
