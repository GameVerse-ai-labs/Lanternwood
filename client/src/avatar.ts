/** A hooded lantern-bearer, animated procedurally. */
import * as THREE from 'three';
import { HUES } from './layout.ts';
import { glowSprite, patch, type Glow } from './world/env.ts';

const cloth = (c: THREE.ColorRepresentation) => patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, side: THREE.DoubleSide }), { rim: 1.5, relief: 'return sin((q.x+q.y)*330.)*sin((q.z-q.y)*330.)*.0006;', frag: 'diffuseColor.rgb*=.82+.3*vnoise(vW.xy*42.)*vnoise(vW.zy*38.);' });
const brass = patch(new THREE.MeshStandardMaterial({ color: '#8a6a3c', metalness: 0.75, roughness: 0.38 }));
const gilt = patch(new THREE.MeshStandardMaterial({ color: '#c89a55', metalness: 0.6, roughness: 0.42, side: THREE.DoubleSide }), { frag: 'diffuseColor.rgb*=.35+.9*step(.35,abs(sin((vW.x+vW.y)*44.)*sin((vW.z-vW.y)*44.)));' });
const wood = patch(new THREE.MeshStandardMaterial({ color: '#5b412b', roughness: 0.9 }));
const dark = new THREE.MeshBasicMaterial({ color: '#07070c' });

function cloak(hem: number, waves: number) {
  const pts = [[hem, 0], [hem * 0.93, 0.12], [hem * 0.72, 0.42], [0.27, 0.78], [0.215, 0.98], [0.13, 1.08]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(14), 30), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.10 * Math.pow(Math.max(0, 1 - y), 1.6) * Math.sin(a * waves); p.setXYZ(i, x * k, y, z * k * (z < 0 ? 1.08 : 0.94)); }
  g.computeVertexNormals(); return g;
}

/** An embroidered band that follows the lower edge of a cloak. */
function band(hem: number, waves: number) { const g = cloak(hem * 1.012, waves), p = g.attributes.position, keep: number[] = [], ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const t = [0, 1, 2].map((k) => ix.getX(i + k)); if (t.every((v) => p.getY(v) < 0.17)) keep.push(...t); } g.setIndex(keep); return g; }

export class Avatar {
  root = new THREE.Group();
  glow: Glow;
  light = 1; embers = 0; vy = 0;
  private body = new THREE.Group(); private head = new THREE.Group(); private arm = new THREE.Group(); private lamp = new THREE.Group(); private cape: THREE.Mesh;
  private flame: THREE.Mesh; private halo: THREE.Sprite; private feet: THREE.Mesh[] = []; private orbs: THREE.Sprite[] = []; private eyes: THREE.Mesh[] = [];
  private phase = 0; private speed = 0; private emote = ''; private emoteT = 0; private rings: { s: THREE.Sprite; t: number }[] = []; private swing = 0; private blink = 2;
  hue: THREE.Color;
  constructor(hue: number, name?: string) {
    this.hue = new THREE.Color(HUES[hue]);
    const main = cloth(this.hue.clone().lerp(new THREE.Color('#2a3040'), 0.58)), trim = cloth(this.hue.clone().lerp(new THREE.Color('#3a2c26'), 0.2)), inner = cloth('#2b2623');
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
    mesh(cloak(0.42, 7), main, this.body, 0, 0.09); this.cape = mesh(cloak(0.47, 5), main, this.body, 0, 0.13, -0.05); this.cape.scale.set(1.02, 0.97, 1.06); mesh(band(0.42, 7), gilt, this.body, 0, 0.09); mesh(band(0.47, 5), gilt, this.cape);
    mesh(new THREE.TorusGeometry(0.2, 0.055, 8, 22).rotateX(Math.PI / 2), trim, this.body, 0, 1.08); mesh(new THREE.SphereGeometry(0.05, 10, 8), brass, this.body, 0, 1.06, 0.24);
    // Hood: a pulled-back sphere open at the front with a drooping tip
    const hg = new THREE.SphereGeometry(0.31, 28, 20, Math.PI * 0.5 + 0.78, Math.PI * 2 - 1.56, 0, Math.PI * 0.86), hp = hg.attributes.position;
    for (let i = 0; i < hp.count; i++) { const y = hp.getY(i), z = hp.getZ(i), b = Math.max(0, y / 0.31), k = b * b; hp.setZ(i, z - k * 0.17 - (z < 0 ? 0.03 : 0)); hp.setY(i, y * 1.08 + k * 0.07); }
    hg.computeVertexNormals(); mesh(hg, main, this.head); mesh(new THREE.SphereGeometry(0.262, 22, 16), dark, this.head, 0, 0, 0.015);
    mesh(new THREE.ConeGeometry(0.105, 0.36, 12).rotateX(-2.15), main, this.head, 0, 0.27, -0.29);
    for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.036, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.35, 1.05) }), this.head, s * 0.088, 0.015, 0.258); e.scale.set(0.85, 1.35, 0.5); e.castShadow = false; this.eyes.push(e); }
    this.head.position.y = 1.3; this.body.add(this.head);
    for (const s of [-1, 1]) this.feet.push(mesh(new THREE.SphereGeometry(0.1, 10, 8).scale(0.85, 0.62, 1.4), inner, this.root, s * 0.13, 0.07));
    // Staff arm with a hanging lantern
    const sleeve = mesh(new THREE.CylinderGeometry(0.065, 0.125, 0.42, 10).translate(0, -0.2, 0), main, this.arm); sleeve.rotation.x = -1.15;
    const staff = mesh(new THREE.CylinderGeometry(0.022, 0.03, 1.75, 7), wood, this.arm, 0, 0.0, 0.4); staff.rotation.x = 0.08;
    mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 14, Math.PI * 1.1), wood, this.arm, 0, 0.88, 0.56).rotation.y = Math.PI / 2;
    this.lamp.position.set(0, 0.86, 0.7); this.arm.add(this.lamp);
    mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), brass, this.lamp, 0, -0.05); mesh(new THREE.ConeGeometry(0.12, 0.1, 8), brass, this.lamp, 0, -0.14); mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.035, 8), brass, this.lamp, 0, -0.42);
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.25, 4), brass, this.lamp, Math.cos(a) * 0.09, -0.29, Math.sin(a) * 0.09); }
    this.flame = mesh(new THREE.SphereGeometry(0.06, 12, 10).scale(1, 1.45, 1), new THREE.MeshBasicMaterial({ color: this.hue }), this.lamp, 0, -0.3); this.flame.castShadow = false;
    this.halo = glowSprite(this.hue, 2, 0.6); this.halo.position.y = -0.3; this.lamp.add(this.halo);
    this.lamp.traverse((n) => { n.castShadow = false; }); // the light sits inside the lantern
    this.arm.position.set(-0.27, 0.98, 0.04); this.body.add(this.arm);
    for (let i = 0; i < 5; i++) { const s = glowSprite('#ffab4a', 0.34, 0); this.orbs.push(s); this.root.add(s); }
    this.root.add(this.body);
    this.glow = { pos: new THREE.Vector3(), color: this.hue.clone().lerp(new THREE.Color('#ffb066'), 0.45), power: 1, range: 24 };
    if (name) this.root.add(tag(name));
  }
  play(e: string) { this.emote = this.emote === 'sit' && e === 'sit' ? '' : e; this.emoteT = 0; }
  sing(color: string) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.position.y = 1.4; this.root.add(s); this.rings.push({ s, t: 0 });
  }
  update(dt: number, t: number, speed: number, air: boolean) {
    this.speed += (speed - this.speed) * Math.min(1, dt * 10);
    const k = Math.min(1, this.speed / 7), e = this.emote; this.phase += dt * (2 + this.speed * 1.55); this.emoteT += dt;
    if (speed > 0.6 && e) this.emote = ''; if (e && e !== 'sit' && this.emoteT > 2.2) this.emote = '';
    const s = Math.sin(this.phase), c = Math.cos(this.phase), ease = Math.min(1, dt * 9), to = (o: THREE.Euler, a: 'x' | 'y' | 'z', v: number) => { o[a] += (v - o[a]) * ease; };
    const wave = Math.sin(Math.min(1, this.emoteT / 2.2) * Math.PI);
    this.body.position.y += ((e === 'sit' ? -0.34 : e === 'cheer' ? Math.abs(Math.sin(this.emoteT * 7)) * 0.32 * wave : Math.abs(c) * 0.075 * k + Math.sin(t * 2) * 0.012) - this.body.position.y) * Math.min(1, dt * 16);
    to(this.body.rotation, 'x', e === 'bow' ? 0.85 * wave : air ? -0.12 : k * 0.2); this.body.rotation.z = s * 0.05 * k;
    this.body.scale.y += ((e === 'sit' ? 0.86 : air ? 1.06 : 1) - this.body.scale.y) * ease;
    to(this.head.rotation, 'x', e === 'bow' ? 0.3 : -k * 0.14); this.head.rotation.z = -s * 0.045 * k + Math.sin(t * 0.7) * 0.03;
    to(this.arm.rotation, 'x', e === 'wave' || e === 'cheer' ? -0.75 : -k * 0.1 + c * 0.1 * k); this.arm.rotation.z = e === 'wave' ? Math.sin(this.emoteT * 9) * 0.4 * wave : 0;
    this.cape.rotation.x = k * 0.16 + Math.sin(this.phase * 1.4) * 0.05 * k + Math.sin(t * 1.4) * 0.012; this.cape.rotation.y = s * 0.05 * k;
    this.feet.forEach((f, i) => { const q = i ? 1 : -1; f.position.z = s * q * 0.27 * k + (e === 'sit' ? 0.4 : 0); f.position.y = 0.07 + Math.max(0, c * q) * 0.13 * k; });
    this.swing += (-this.swing * 14 - this.lamp.rotation.x * 60 + c * k * 9) * dt * 0.8; this.lamp.rotation.x = Math.max(-0.6, Math.min(0.6, this.lamp.rotation.x + this.swing * dt)); this.lamp.rotation.z = Math.sin(t * 1.7) * 0.06;
    this.blink -= dt; if (this.blink < -0.12) this.blink = 2 + Math.random() * 4; this.eyes.forEach((o) => { o.scale.y = this.blink < 0 || e === 'bow' ? 0.15 : 1.35; });
    const f = 0.92 + 0.08 * Math.sin(t * 11 + this.hue.r * 9), p = (0.22 + 0.78 * this.light) * f;
    (this.flame.material as THREE.MeshBasicMaterial).color.copy(this.hue).lerp(WHITE, 0.35).multiplyScalar(0.5 + 2.1 * p); this.halo.material.opacity = 0.15 + 0.4 * p; this.halo.scale.setScalar(0.9 + 1.5 * p);
    this.root.updateWorldMatrix(true, true); this.lamp.getWorldPosition(this.glow.pos); this.glow.pos.y -= 0.1; this.glow.power = 1.25 * p; this.glow.range = 14 + 13 * this.light;
    this.orbs.forEach((o, i) => { const a = (i / 5) * 6.283 + t * 1.3; o.material.opacity += ((i < this.embers ? 0.95 : 0) - o.material.opacity) * ease; o.position.set(Math.cos(a) * 0.72, 0.75 + Math.sin(t * 2 + i * 1.9) * 0.16, Math.sin(a) * 0.72); });
    this.rings = this.rings.filter((r) => { r.t += dt; r.s.scale.setScalar(0.5 + r.t * 5); r.s.material.opacity = Math.max(0, 1 - r.t / 0.9); r.s.position.y = 1.4 + r.t; if (r.t < 0.9) return true; this.root.remove(r.s); r.s.material.dispose(); return false; });
  }
}
const WHITE = new THREE.Color('#ffffff');
let rt: THREE.Texture;
function ringTex() {
  if (rt) return rt; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; g.strokeStyle = '#fff'; g.lineWidth = 5; g.shadowColor = '#fff'; g.shadowBlur = 12; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.stroke(); return (rt = new THREE.CanvasTexture(c));
}
function tag(name: string) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 64; const g = c.getContext('2d')!; g.font = '600 34px "Alegreya Sans",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = '#000'; g.shadowBlur = 9; g.fillStyle = '#f6ecd9'; g.fillText(name, 192, 32); g.fillText(name, 192, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false })); s.scale.set(2.4, 0.4, 1); s.position.y = 2.25; return s;
}
