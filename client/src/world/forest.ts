/** Trees and undergrowth, all generated: no downloaded models or textures. */
import * as THREE from 'three';
import { LAYOUT } from '../layout.ts';
import { patch } from './env.ts';
import { Colliders, clamp, fbm, height, inClearing, lakeDist, noise, plantTrees, rng, trail } from './ground.ts';

type V3 = [number, number, number];
class Builder {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; s: number[] = []; i: number[] = [];
  v(p: V3, n: V3, u: number, v: number, c: V3, s: number) { this.p.push(...p); this.n.push(...n); this.u.push(u, v); this.c.push(...c); this.s.push(s); return this.p.length / 3 - 1; }
  geo() {
    const g = new THREE.BufferGeometry(), f = (a: number[], k: number) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.u, 2));
    g.setAttribute('color', f(this.c, 3)); g.setAttribute('sway', f(this.s, 1)); g.setIndex(this.i);
    return g;
  }
}
const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Tapered tube along a list of points; `flare` ridges the base into roots. */
export function limb(b: Builder, pts: V3[], rad: (t: number) => number, seg = 8, flare = 0, tint: V3 = [1, 1, 1], swayAt = 0) {
  const start = b.p.length / 3;
  pts.forEach((p, k) => {
    const t = k / (pts.length - 1), q = pts[Math.min(k + 1, pts.length - 1)], o = pts[Math.max(k - 1, 0)];
    const d = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
    const a: V3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const x = norm([d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]]);
    const y: V3 = [d[1] * x[2] - d[2] * x[1], d[2] * x[0] - d[0] * x[2], d[0] * x[1] - d[1] * x[0]];
    for (let j = 0; j <= seg; j++) {
      const an = (j / seg) * Math.PI * 2, ridge = 1 + flare * Math.pow(1 - t, 7) * (0.9 + 0.8 * Math.cos(an * 5)) + 0.07 * Math.sin(an * 3 + k);
      const r = rad(t) * ridge, n: V3 = [x[0] * Math.cos(an) + y[0] * Math.sin(an), x[1] * Math.cos(an) + y[1] * Math.sin(an), x[2] * Math.cos(an) + y[2] * Math.sin(an)];
      const sh = 0.55 + 0.45 * Math.min(1, t * 6 + 0.25);
      b.v([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, (j / seg) * 2, t * pts.length * 0.5, [tint[0] * sh, tint[1] * sh, tint[2] * sh], swayAt * t * t);
      if (k < pts.length - 1 && j < seg) { const s = start + k * (seg + 1) + j; b.i.push(s, s + 1, s + seg + 1, s + 1, s + seg + 2, s + seg + 1); }
    }
  });
}

/** A square card of leaves at `at`, lit as if part of a rounded crown. */
function card(b: Builder, r: () => number, at: V3, out: V3, size: number, tint: V3, sway: number) {
  const f = norm([out[0] + (r() - 0.5) * 1.5, out[1] + (r() - 0.5) * 1.5, out[2] + (r() - 0.5) * 1.5]);
  const x = norm([f[2] + 0.01, (r() - 0.5) * 0.8, -f[0]]);
  const y: V3 = [f[1] * x[2] - f[2] * x[1], f[2] * x[0] - f[0] * x[2], f[0] * x[1] - f[1] * x[0]];
  const n = norm([out[0], out[1] + 0.35, out[2]]), k: number[] = [];
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const a = (u - 0.5) * size, e = (v - 0.5) * size;
    k.push(b.v([at[0] + x[0] * a + y[0] * e, at[1] + x[1] * a + y[1] * e, at[2] + x[2] * a + y[2] * e], n, u, v, tint, sway));
  }
  b.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
}
function crown(b: Builder, r: () => number, c: V3, rx: number, ry: number, cards: number, size: number, tint: V3) {
  for (let i = 0; i < cards; i++) {
    const a = r() * 6.283, y = r() * 1.7 - 0.7, q = Math.sqrt(Math.max(0, 1 - y * y)), o: V3 = [Math.cos(a) * q, y, Math.sin(a) * q], d = 0.72 + r() * 0.32;
    const sh = (0.55 + 0.45 * (y * 0.5 + 0.5)) * (0.8 + r() * 0.35);
    card(b, r, [c[0] + o[0] * rx * d, c[1] + o[1] * ry * d, c[2] + o[2] * rx * d], o, size * (0.75 + r() * 0.5), [tint[0] * sh, tint[1] * sh, tint[2] * sh], 0.8 + r() * 0.5);
  }
}
/** A drooping bough (or fern frond): a strip bent downward. */
function bough(b: Builder, base: V3, a: number, len: number, wid: number, rise: number, droop: number, tint: V3, sway: number) {
  const dx = Math.cos(a), dz = Math.sin(a), k: number[] = [], N = 4;
  for (let i = 0; i <= N; i++) {
    const t = i / N, y = base[1] + rise * t * len - droop * t * t * len, sh = 0.42 + 0.58 * t;
    for (const s of [-1, 0, 1]) k.push(b.v([base[0] + dx * t * len - dz * s * wid / 2, y - 0.05 * wid - Math.abs(s) * wid * 0.16, base[2] + dz * t * len + dx * s * wid / 2],
      norm([dx * 0.55 - dz * s * 0.6, 0.9, dz * 0.55 + dx * s * 0.6]), s * 0.5 + 0.5, t, [tint[0] * sh, tint[1] * sh, tint[2] * sh], sway * t));
  }
  for (let i = 0; i < N; i++) for (const s of [0, 1]) { const q = i * 3 + s; b.i.push(k[q], k[q + 3], k[q + 1], k[q + 1], k[q + 3], k[q + 4]); }
}

function pine(seed: number, H: number, spread: number, tint: V3) {
  const r = rng(seed), bark = new Builder(), leaf = new Builder(), bend = (r() - 0.5) * 0.8, pts: V3[] = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push([Math.sin(t * 2) * bend, t * H * 0.97, Math.sin(t * 1.4) * bend * 0.6]); }
  limb(bark, pts, (t) => 0.4 * (1 - t) + 0.03, 8, 0.55, [0.75, 0.62, 0.52], 0.5);
  const tiers = 13;
  for (let i = 0; i < tiers; i++) {
    const t = 0.17 + (i / tiers) * 0.8, L = spread * Math.pow(1 - t, 0.8) + 0.35, n = Math.round(9 - t * 4), y = t * H;
    for (let j = 0; j < n; j++) {
      const sh = 0.8 + r() * 0.4;
      bough(leaf, [Math.sin(t * 2) * bend, y + (r() - 0.5) * 0.5, Math.sin(t * 1.4) * bend * 0.6], (j / n) * 6.283 + i * 1.7 + r() * 0.5, L * (0.8 + r() * 0.35), L * 0.62 + 0.3, 0.12, 0.42 + r() * 0.2, [tint[0] * sh, tint[1] * sh, tint[2] * sh], 0.5 + t);
    }
  }
  crown(leaf, r, [Math.sin(1.95) * bend, H * 0.97, 0], 0.16, 0.7, 5, 0.6, tint);
  return { bark: bark.geo(), leaf: leaf.geo() };
}
function broad(seed: number, H: number, W: number, tint: V3, barkTint: V3) {
  const r = rng(seed), bark = new Builder(), leaf = new Builder(), lean = (r() - 0.5) * 1.6, fork = H * 0.48;
  limb(bark, [0, 0.12, 0.3, 0.55, 0.8, 1].map((t) => [lean * t * t, fork * t, Math.sin(t * 3) * 0.2] as V3), (t) => 0.5 - 0.2 * t, 9, 0.75, barkTint);
  const n = 5 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + r() * 0.7, L = W * (0.5 + r() * 0.4), up = H * (0.18 + r() * 0.3), end: V3 = [lean + Math.cos(a) * L, fork + up, Math.sin(a) * L];
    limb(bark, [[lean * 0.92, fork * 0.93, 0.02], [lean + Math.cos(a) * L * 0.45, fork + up * 0.35, Math.sin(a) * L * 0.45], end], (t) => 0.24 - 0.17 * t, 5, 0, barkTint, 0.5);
    crown(leaf, r, end, W * 0.46, W * 0.33, 34, 1.5, tint);
  }
  crown(leaf, r, [lean, H * 0.86, 0], W * 0.6, W * 0.4, 54, 1.6, tint);
  return { bark: bark.geo(), leaf: leaf.geo() };
}

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, repeat = false) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d')!, rng(size + 5));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const leafTex = () => canvasTex(512, (g, r) => {
  g.scale(2, 2);
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 103, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, L = 9 + r() * 11, v = 85 + (i / 150) * 60 + r() * 75;
    g.save(); g.translate(x, y); g.rotate(r() * 6.283); g.fillStyle = `rgb(${v * 0.86},${v},${v * 0.6})`;
    g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -L * 0.62, L, 0); g.quadraticCurveTo(0, L * 0.62, -L, 0); g.fill();
    g.strokeStyle = `rgba(20,30,10,.35)`; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke(); g.restore();
  }
});
const needleTex = () => canvasTex(512, (g, r) => { // v=0 (trunk end) is the canvas bottom
  g.lineCap = 'round';
  const twig = (x: number, y: number, a: number, L: number, w: number) => {
    const bend = (r() - 0.5) * 0.5, at = (t: number): [number, number] => [x + Math.cos(a + bend * t) * L * t, y + Math.sin(a + bend * t) * L * t];
    g.strokeStyle = '#5e5036'; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); for (let t = 0.2; t <= 1; t += 0.2) g.lineTo(...at(t)); g.stroke();
    for (let t = 0.03; t < 1; t += 2.6 / L) for (const s of [-1, 1]) {
      const v = 70 + r() * 105 + t * 45, [px, py] = at(t), q = a + bend * t + s * (0.45 + r() * 0.65), n = (17 + r() * 11) * (1.1 - t * 0.55);
      g.strokeStyle = `rgb(${v * 0.6},${v},${v * (0.6 + r() * 0.14)})`; g.lineWidth = 2 + r() * 1.3; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(q) * n * 0.6, py + Math.sin(q) * n * 0.6, px + Math.cos(q - s * 0.22) * n, py + Math.sin(q - s * 0.22) * n); g.stroke();
    }
  };
  for (let i = 0; i < 13; i++) for (const s of [-1, 1]) { const y = 486 - i * 35 - r() * 16, L = 225 * (1 - i / 15.5) * (0.82 + r() * 0.25); twig(256, y, -Math.PI / 2 + s * (0.8 + r() * 0.35), L, 5); }
  twig(256, 508, -Math.PI / 2, 490, 8);
});
const frondTex = () => canvasTex(128, (g, r) => {
  for (let i = 0; i < 15; i++) for (const s of [-1, 1]) {
    const t = i / 15, y = 124 - t * 116, L = 58 * Math.sin(Math.min(1, t * 2.2 + 0.35) * 1.57) * (1 - t * 0.85), v = 130 + r() * 90;
    g.fillStyle = `rgb(${v * 0.7},${v},${v * 0.45})`; g.beginPath(); g.moveTo(64, y + 4); g.quadraticCurveTo(64 + s * L * 0.6, y - 10, 64 + s * L, y - 10); g.quadraticCurveTo(64 + s * L * 0.5, y + 4, 64, y - 4); g.fill();
  }
  g.fillStyle = '#6d7a3a'; g.fillRect(62.5, 4, 3, 124);
});
export const barkTex = (() => { let t: THREE.Texture; return () => (t ??= canvasTex(256, (g, r) => {
  g.fillStyle = '#8a7c6c'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) { const x = r() * 256, y = r() * 256, L = 18 + r() * 60, v = r() < 0.55 ? 34 + r() * 40 : 140 + r() * 60;
    g.strokeStyle = `rgba(${v},${v * 0.9},${v * 0.8},.5)`; g.lineWidth = 1 + r() * 4;
    for (const o of [-256, 0, 256]) { g.beginPath(); g.moveTo(x, y + o); g.bezierCurveTo(x + 6, y + L * 0.3 + o, x - 6, y + L * 0.6 + o, x + 2, y + L + o); g.stroke(); } }
}, true)); })();

const cut = (map: THREE.Texture, wind = true, dissolve = true) => patch(new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide }), {
  wind, dissolve, leafy: true, frag: 'diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.6,.1))),diffuseColor.rgb,.86)*1.2;',
});

function scatter(count: number, seed: number, ok: (x: number, z: number, r: () => number) => boolean, R = LAYOUT.worldRadius + 8) {
  const r = rng(seed), out: THREE.Matrix4[] = [], o = new THREE.Object3D();
  for (let i = 0; i < count * 8 && out.length < count; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * R, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (height(x, z) < 0.3 || !ok(x, z, r)) continue;
    o.position.set(x, height(x, z), z); o.rotation.set(0, r() * 6.283, 0); o.scale.setScalar(0.6 + r() * 0.8); o.updateMatrix(); out.push(o.matrix.clone());
  }
  return out;
}

export function buildForest(solid: Colliders) {
  const group = new THREE.Group();
  /** Instances are grouped into map sectors so off-screen ones are culled. */
  const place = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], cast = true, cell = 70) => {
    const cells = new Map<string, THREE.Matrix4[]>();
    for (const m of ms) { const k = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`; (cells.get(k) ?? cells.set(k, []).get(k)!).push(m); }
    for (const list of cells.values()) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
    }
  };
  const bark = patch(new THREE.MeshStandardMaterial({ map: barkTex(), vertexColors: true, roughness: 1, bumpMap: barkTex(), bumpScale: 2.5 }), {
    wind: true, dissolve: true, relief: 'return vfbm(vec2(q.x+q.z,q.y*.35)*5.)*.10;', frag: 'float ms=smoothstep(.42,.75,vfbm(vW.xz*1.4+vW.y*.7));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.17,.05),ms*.6);',
  });
  const leaf = cut(leafTex()), needle = cut(needleTex());
  const kinds = [
    { ...pine(11, 17, 4.6, [0.34, 0.52, 0.38]), mat: needle }, { ...pine(12, 13, 3.6, [0.42, 0.56, 0.36]), mat: needle },
    { ...broad(21, 11.5, 5.2, [0.5, 0.66, 0.3], [0.8, 0.72, 0.62]), mat: leaf }, { ...broad(22, 9.5, 4.6, [0.62, 0.66, 0.28], [0.7, 0.66, 0.6]), mat: leaf },
    { ...broad(23, 8.5, 4.0, [0.92, 0.5, 0.2], [0.95, 0.92, 0.88]), mat: leaf },
  ];
  const trees = plantTrees(), byKind: THREE.Matrix4[][] = kinds.map(() => []), o = new THREE.Object3D();
  for (const t of trees) {
    o.position.set(t.x, t.y, t.z); o.rotation.set(0, t.turn, 0); o.scale.setScalar(t.scale); o.updateMatrix(); byKind[t.kind].push(o.matrix.clone());
    solid.add(t.x, t.z, t.r);
  }
  kinds.forEach((k, i) => { place(k.bark, bark, byKind[i]); place(k.leaf, k.mat, byKind[i]); });

  // Ferns
  const fb = new Builder(), fr = rng(3);
  for (let i = 0; i < 9; i++) bough(fb, [0, 0.05, 0], (i / 9) * 6.283 + fr() * 0.4, 0.95 + fr() * 0.4, 0.42, 1.05, 0.95, [0.55, 0.75, 0.4], 0.5);
  place(fb.geo(), cut(frondTex(), true, false), scatter(1500, 41, (x, z, r) => !inClearing(x, z, -3) && trail(x, z) < 0.05 && fbm(x / 9, z / 9, 2) > 0.42 + r() * 0.2), false);

  // Moonlit wildflowers in drifts
  const petal = new Builder(), pr = rng(6);
  for (let f = 0; f < 5; f++) {
    const x = (pr() - 0.5) * 0.7, z = (pr() - 0.5) * 0.7, h = 0.32 + pr() * 0.34, tilt = pr() * 6.283, p0 = petal.p.length / 3;
    petal.v([x - 0.008, 0, z], [0, 1, 0], 0, 0, [0.05, 0.12, 0.03], 0); petal.v([x + 0.008, 0, z], [0, 1, 0], 0, 0, [0.05, 0.12, 0.03], 0); petal.v([x + 0.03, h, z], [0, 1, 0], 0, 0, [0.1, 0.2, 0.05], 0.25); petal.i.push(p0, p0 + 1, p0 + 2);
    for (let i = 0; i < 5; i++) { const a = tilt + (i / 5) * 6.283, w = 0.5, L = 0.075, c = petal.p.length / 3, X = x + 0.03;
      petal.v([X, h, z], [0, 1, 0], 0, 0, [1, 0.85, 0.45], 0.25); petal.v([X + Math.cos(a - w) * L * 0.75, h + 0.02, z + Math.sin(a - w) * L * 0.75], [0, 1, 0], 0, 0, [0.75, 0.8, 1], 0.25); petal.v([X + Math.cos(a) * L * 1.25, h + 0.005, z + Math.sin(a) * L * 1.25], [0, 1, 0], 0, 0, [0.9, 0.92, 1], 0.25); petal.v([X + Math.cos(a + w) * L * 0.75, h + 0.02, z + Math.sin(a + w) * L * 0.75], [0, 1, 0], 0, 0, [0.75, 0.8, 1], 0.25);
      petal.i.push(c, c + 1, c + 2, c, c + 2, c + 3); }
  }
  const bloomGeo = petal.geo().scale(0.62, 0.8, 0.62), drift = (seed: number, off: number) => scatter(1300, seed, (x, z) => trail(x, z) < 0.1 && Math.hypot(x, z) > 7 && fbm(x / 8 + off, z / 8, 2) > 0.62);
  for (const [seed, off, color] of [[51, 80, '#8fb4ff'], [52, 120, '#ffe9c9'], [53, 160, '#d59bff']] as const) {
    const bm = patch(new THREE.MeshLambertMaterial({ color, vertexColors: true, side: THREE.DoubleSide }), { wind: true, frag: 'float lit_=smoothstep(.3,.8,vColor.b);', glow: 'diffuseColor.rgb*lit_*.16' });
    place(bloomGeo, bm, drift(seed, off), false);
  }

  // Bushes
  const bb = new Builder(), br = rng(4); crown(bb, br, [0, 0.5, 0], 0.95, 0.65, 26, 1.0, [0.45, 0.6, 0.32]);
  place(bb.geo(), leaf, scatter(420, 42, (x, z) => !inClearing(x, z, 0) && trail(x, z) < 0.02));

  // Rocks, gathered near the shore and on slopes
  const rock = new THREE.IcosahedronGeometry(0.8, 3), rp = rock.attributes.position;
  for (let i = 0; i < rp.count; i++) { const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i), k = 0.72 + 0.5 * noise(x * 1.6 + 5, z * 1.6 + y * 2.1) + 0.12 * noise(x * 6, z * 6 + y * 6); rp.setXYZ(i, x * k * 1.25, y * k * 0.8, z * k); }
  rock.computeVertexNormals();
  const stone = patch(new THREE.MeshStandardMaterial({ color: '#6f7472', roughness: 0.92 }), {
    relief: 'return vfbm(q.xz*2.6+q.y*2.2)*.22+vnoise(q.xy*17.+q.z*9.)*.012;', frag: 'float rn=vfbm(vW.xz*2.+vW.y*2.);diffuseColor.rgb*=.6+.7*rn;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.18,.05),smoothstep(.45,.62,vfbm(vW.xz*.9+3.))*.8);',
  });
  const rocks = scatter(330, 43, (x, z, r) => trail(x, z) < 0.05 && !inClearing(x, z, -1) && (lakeDist(x, z) < LAYOUT.lake.r + 13 || r() < 0.3));
  rocks.forEach((m) => { const s = m.elements[5]; solid.add(m.elements[12], m.elements[14], Math.hypot(m.elements[0], m.elements[2]) * 0.8 * (s > 0.7 ? 1 : 0.6)); });
  place(rock, stone, rocks);

  // Glowing mushrooms in rings and clusters
  const cap = new THREE.SphereGeometry(0.13, 12, 7, 0, 6.283, 0, 1.6), stem = new THREE.CylinderGeometry(0.03, 0.045, 0.24, 6).translate(0, 0.1, 0); cap.scale(1, 0.75, 1).translate(0, 0.2, 0);
  const spots = scatter(150, 44, (x, z) => trail(x, z) < 0.3 && fbm(x / 7 + 60, z / 7, 2) > 0.5), shrooms: THREE.Matrix4[] = [], mr = rng(9);
  for (const m of spots) for (let i = 0; i < 6; i++) {
    const x = m.elements[12] + (mr() - 0.5) * 1.5, z = m.elements[14] + (mr() - 0.5) * 1.5;
    o.position.set(x, height(x, z) - 0.02, z); o.rotation.set((mr() - 0.5) * 0.4, mr() * 6, (mr() - 0.5) * 0.4); o.scale.setScalar(0.5 + mr() * 1.2); o.updateMatrix(); shrooms.push(o.matrix.clone());
  }
  place(cap, patch(new THREE.MeshStandardMaterial({ color: '#2d6f7a', emissive: '#2fd6c4', emissiveIntensity: 0.9, roughness: 0.5 })), shrooms, false);
  place(stem, patch(new THREE.MeshStandardMaterial({ color: '#c9d6cf', emissive: '#1f7f78', emissiveIntensity: 0.3 })), shrooms, false);
  return group;
}

/** The great tree at the centre of the forest. */
export function buildHeart(solid: Colliders) {
  const g = new THREE.Group(), r = rng(77), bark = new Builder(), leaf = new Builder(), y0 = height(0, 0);
  limb(bark, Array.from({ length: 10 }, (_, i) => { const t = i / 9; return [Math.sin(t * 3.2) * 0.9, t * 13 - 0.3, Math.cos(t * 2.6) * 0.8 - 0.8] as V3; }), (t) => 2.1 - 1.0 * t, 20, 0.7, [0.95, 0.86, 0.82]);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.283 + r() * 0.3, L = 6 + r() * 2.5;
    limb(bark, [0, 0.35, 0.7, 1].map((t) => { const x = Math.cos(a + t * 0.35) * (1.1 + L * t), z = Math.sin(a + t * 0.35) * (1.1 + L * t); return [x, height(x, z) - y0 + 1.0 * (1 - t) ** 2 - 0.22 * t, z] as V3; }), (t) => 0.62 * (1 - t) + 0.08, 7, 0, [0.85, 0.77, 0.72]);
  }
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4 + r() * 0.4, L = 6.5 + r() * 4.5, h = 8 + r() * 4, up = 3 + r() * 5, end: V3 = [Math.cos(a) * L, h + up, Math.sin(a) * L];
    limb(bark, [[0, h - 1.4, 0], [Math.cos(a - 0.2) * L * 0.4, h + up * 0.2, Math.sin(a - 0.2) * L * 0.4], [Math.cos(a + 0.1) * L * 0.75, h + up * 0.75, Math.sin(a + 0.1) * L * 0.75], end], (t) => 0.75 - 0.62 * t, 7, 0, [0.9, 0.82, 0.78], 0.3);
    crown(leaf, r, end, 3.9, 2.5, 80, 1.9, [1, 1, 1]);
  }
  crown(leaf, r, [0, 18.5, 0], 6.5, 3.6, 170, 2.1, [1, 1, 1]);
  const bm = patch(new THREE.MeshStandardMaterial({ map: barkTex(), bumpMap: barkTex(), bumpScale: 4, vertexColors: true, roughness: 0.95 }), { wind: true });
  const lm = cut(leafTex()); lm.color.set('#b9a5e8'); lm.emissive.set('#6a4bd0'); lm.emissiveMap = lm.map; lm.emissiveIntensity = 0.3;
  for (const [b, m] of [[bark, bm], [leaf, lm]] as const) { const mesh = new THREE.Mesh(b.geo(), m); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); }
  // Hanging lights
  const bulbs: THREE.Mesh[] = [], bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.6), fog: false }), sphere = new THREE.SphereGeometry(0.1, 10, 8), cord = new THREE.LineBasicMaterial({ color: '#2c2833' });
  for (let i = 0; i < 26; i++) {
    const a = r() * 6.283, d = 3 + r() * 7, y = 4 + r() * 5, m = new THREE.Mesh(sphere, bulb); m.position.set(Math.cos(a) * d, y, Math.sin(a) * d); g.add(m); bulbs.push(m);
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([m.position, m.position.clone().setY(12.5)]), cord));
  }
  g.position.y = y0; solid.add(0, -0.3, 2.5);
  const violet = new THREE.Color('#b9a5e8'), gold = new THREE.Color('#ffd58a'), ev = new THREE.Color('#6a4bd0'), eg = new THREE.Color('#ff9a3c');
  return { group: g, update(lit: number, dawn: number) { const k = clamp(lit * 0.6 + dawn * 0.4); lm.color.copy(violet).lerp(gold, k); lm.emissive.copy(ev).lerp(eg, k); lm.emissiveIntensity = 0.28 + lit * 0.35; } };
}
