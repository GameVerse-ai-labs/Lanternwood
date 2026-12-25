import * as THREE from 'three';
import { SHRINES, stonePos, type ShrineSpec } from '../layout.ts';
import { barkTex } from './forest.ts';
import { GLSL, U, glowSprite, patch, type Glow } from './env.ts';
import { Colliders, height, rng } from './ground.ts';

export const NOTE_COLORS = ['#ff6b6b', '#ffc14d', '#6fe38a', '#5fb8ff', '#c38bff'];
export interface ShrineState { id: number; progress: number; lit: boolean; stones: number[] }

const stoneMat = () => patch(new THREE.MeshStandardMaterial({ color: '#7d8284', roughness: 0.9, bumpMap: barkTex(), bumpScale: 1.2 }), {
  relief: 'return vfbm(q.xz*2.8+q.y*2.4)*.14+vnoise(q.xy*21.+q.z*11.)*.010;', frag: 'float rn=vfbm(vW.xz*3.+vW.y*2.6);diffuseColor.rgb*=.55+.8*rn;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.12,.20,.07),smoothstep(.5,.66,vfbm(vW.xz*1.3+vW.y*.8+9.))*.8);',
});
function flameMat(color: string) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { ...U, uC: { value: new THREE.Color(color) }, uOn: { value: 0 } },
    vertexShader: `varying vec2 vU;void main(){vU=uv;vec4 c=modelViewMatrix*vec4(0,position.y,0,1.);c.x+=position.x*length(modelMatrix[0].xyz);gl_Position=projectionMatrix*c;}`,
    fragmentShader: `${GLSL}uniform vec3 uC;uniform float uOn;varying vec2 vU;void main(){vec2 p=vec2(vU.x*2.-1.,vU.y);
      p.x+=(vfbm(vec2(p.x*1.6,p.y*2.6-uTime*1.7))-.47)*1.1*p.y;float w=.52*pow(1.-p.y,.7)*smoothstep(-.02,.2,p.y);
      float a=smoothstep(w,w*.15,abs(p.x));float core=smoothstep(w*.55,0.,abs(p.x))*(1.-p.y);
      gl_FragColor=vec4((uC*a*1.5+vec3(1.,.8,.5)*core*1.8)*uOn,1.);}`,
  });
}
function beamMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { ...U, uOn: { value: 0 } },
    vertexShader: `varying vec2 vU;varying vec3 vN2,vV;void main(){vU=uv;vec4 w=modelMatrix*vec4(position,1.);vN2=normalize(mat3(modelMatrix)*normal);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `${GLSL}uniform float uOn;varying vec2 vU;varying vec3 vN2,vV;void main(){float e=pow(abs(dot(normalize(vN2.xz),normalize(vV.xz))),2.5);
      float n=.6+.6*vfbm(vec2(vU.x*18.,vU.y*7.-uTime*.35));gl_FragColor=vec4(vec3(1.,.70,.34)*e*n*pow(1.-vU.y,1.6)*smoothstep(0.,.03,vU.y)*uOn*.34,1.);}`,
  });
}
function label(text: string) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  g.font = '700 44px "Alegreya Sans",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(text, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false, opacity: 0.85 })); s.scale.setScalar(0.55);
  return s;
}

export class Shrine {
  group = new THREE.Group();
  glow: Glow;
  state: ShrineState;
  private on = 0; private flame: THREE.Mesh; private beam: THREE.Mesh;
  private orbs: THREE.Sprite[] = []; private crystals: { mat: THREE.MeshStandardMaterial; flash: number; halo: THREE.Sprite }[] = [];
  private stoneLit = [0, 0, 0];
  spec: ShrineSpec;
  constructor(spec: ShrineSpec, solid: Colliders) {
    this.spec = spec;
    this.state = { id: spec.id, progress: 0, lit: false, stones: [0, 0, 0] };
    const y0 = height(spec.x, spec.z), r = rng(spec.id * 91 + 7), mat = stoneMat();
    this.group.position.set(spec.x, y0, spec.z);
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, m: THREE.Material = mat) => {
      const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); me.castShadow = me.receiveShadow = true; this.group.add(me); return me;
    };
    const ground = (x: number, z: number) => height(spec.x + x, spec.z + z) - y0;
    const slab = (w: number, h: number, d: number, taper = 0.75) => {
      const g = new THREE.BoxGeometry(w, h, d, 4, 8, 4).translate(0, h / 2, 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = p.getY(i) / h, k = 1 - (1 - taper) * t, j = 0.07 * Math.sin(p.getX(i) * 7 + p.getY(i) * 3 + spec.id) + 0.05 * Math.sin(p.getZ(i) * 9 - p.getY(i) * 5); p.setXYZ(i, p.getX(i) * k + j, p.getY(i) + (t > 0.99 ? p.getX(i) * 0.22 : 0), p.getZ(i) * k + j); }
      g.computeVertexNormals(); return g;
    };
    // Paved floor
    for (let i = 0; i < 26; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 6.2, x = Math.cos(a) * d, z = Math.sin(a) * d;
      add(new THREE.CylinderGeometry(0.45 + r() * 0.5, 0.6 + r() * 0.5, 0.2, 6 + Math.floor(r() * 3)), x, ground(x, z) - 0.03, z, r() * 6);
    }
    // Central brazier
    const bowl = new THREE.LatheGeometry([[0, 0], [0.75, 0], [0.62, 0.18], [0.3, 0.35], [0.26, 0.75], [0.5, 0.95], [0.95, 1.15], [1.02, 1.32], [0.88, 1.32], [0.7, 1.16], [0, 1.08]].map(([x, y]) => new THREE.Vector2(x, y)), 20);
    add(bowl, 0, 0, 0); solid.add(spec.x, spec.z, 0.95);

    if (spec.kind === 'ember') {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283 + 0.3, x = Math.cos(a) * 5.6, z = Math.sin(a) * 5.6, h = 1.2 + r() * 2.8;
        add(new THREE.CylinderGeometry(0.36, 0.44, h, 10, 5).translate(0, h / 2, 0), x, ground(x, z) - 0.2, z, r() * 3, (r() - 0.5) * 0.12, (r() - 0.5) * 0.12);
        add(new THREE.BoxGeometry(1.05, 0.28, 1.05), x, ground(x, z), z, r()); solid.add(spec.x + x, spec.z + z, 0.55);
      }
      const arch = new THREE.TorusGeometry(2.5, 0.42, 8, 22, Math.PI);
      add(arch, 0, ground(0, -5) + 2.4, -5.6); for (const s of [-1, 1]) { add(slab(0.95, 2.7, 0.95, 0.9), s * 2.5, ground(s * 2.5, -5.6) - 0.2, -5.6); solid.add(spec.x + s * 2.5, spec.z - 5.6, 0.7); }
      for (let i = 0; i < spec.need; i++) { const s = glowSprite('#ffab4a', 0.5, 0.12); this.orbs.push(s); this.group.add(s); }
    }
    if (spec.kind === 'song') NOTE_COLORS.forEach((c, i) => {
      const a = -2.2 + i * 0.6 - Math.PI / 12, x = Math.cos(a) * 5, z = Math.sin(a) * 5, h = 1.6 + i * 0.42, y = ground(x, z);
      const m = patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.35), emissive: c, emissiveIntensity: 0.12, roughness: 0.18, metalness: 0.1, flatShading: true }));
      const body = new THREE.CylinderGeometry(0.34, 0.24, h, 6).translate(0, h / 2, 0); add(body, x, y, z, a, 0, 0, m); add(new THREE.ConeGeometry(0.34, 0.62, 6), x, y + h + 0.31, z, a, 0, 0, m);
      for (let j = 0; j < 3; j++) add(new THREE.ConeGeometry(0.15, 0.7 + r() * 0.5, 5), x + (r() - 0.5) * 0.9, y + 0.25, z + (r() - 0.5) * 0.9, r() * 3, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7, m);
      const halo = glowSprite(c, 3.4, 0); halo.position.set(x, y + h * 0.7, z); this.group.add(halo);
      const n = label(String(i + 1)); n.position.set(x, y + h + 1.05, z); this.group.add(n);
      this.crystals.push({ mat: m, flash: 0, halo }); solid.add(spec.x + x, spec.z + z, 0.45);
    });
    if (spec.kind === 'circle') for (let i = 0; i < 3; i++) {
      const [wx, wz] = stonePos(spec, i), x = wx - spec.x, z = wz - spec.z, y = ground(x, z), h = 3.8 + r() * 0.8;
      add(slab(1.5, h, 0.95, 0.68), x, y - 0.3, z, Math.atan2(x, z)); solid.add(wx, wz, 0.95);
      const m = patch(new THREE.MeshStandardMaterial({ color: '#23424a', emissive: '#7fe9ff', emissiveIntensity: 0.15, roughness: 0.2, flatShading: true }));
      const gem = add(new THREE.OctahedronGeometry(0.36), x, y + h + 0.45, z, 0, 0, 0, m); gem.name = 'gem';
      const halo = glowSprite('#7fe9ff', 4.2, 0); halo.position.copy(gem.position); this.group.add(halo); this.crystals.push({ mat: m, flash: 0, halo });
      for (let j = 0; j < 4; j++) { const a = r() * 6.283, X = x + Math.cos(a) * 1.7, Z = z + Math.sin(a) * 1.7; add(new THREE.DodecahedronGeometry(0.25 + r() * 0.2), X, ground(X, Z), Z, r() * 4); }
    }
    this.flame = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.1, 1, 8).translate(0, 1.5, 0), flameMat('#ff8a2e')); this.flame.position.y = 1.05; this.flame.renderOrder = 4; this.flame.frustumCulled = false;
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 0.7, 75, 28, 1, true).translate(0, 38, 0), beamMat()); this.beam.renderOrder = 4;
    this.group.add(this.flame, this.beam);
    this.glow = { pos: new THREE.Vector3(spec.x, y0 + 2.5, spec.z), color: new THREE.Color('#ffa04d'), power: 0, range: 30 };
  }
  set(s: ShrineState) { const was = this.state.lit; this.state = s; this.stoneLit = [...s.stones]; if (!s.lit && was) this.on = 0; }
  flash(note: number) { if (this.spec.kind === 'song') this.crystals[note].flash = 1; }
  lightStone(i: number, secs: number) { this.stoneLit[i] = secs; }
  stonesLeft() { return this.stoneLit; }
  update(dt: number, t: number) {
    const lit = this.state.lit;
    this.on += ((lit ? 1 : 0) - this.on) * Math.min(1, dt * 1.4);
    (this.flame.material as THREE.ShaderMaterial).uniforms.uOn.value = this.on; this.flame.visible = this.beam.visible = this.on > 0.01;
    (this.beam.material as THREE.ShaderMaterial).uniforms.uOn.value = this.on;
    this.glow.power = this.on * (2.1 + 0.25 * Math.sin(t * 9) + 0.15 * Math.sin(t * 23)) + (this.spec.kind === 'ember' ? 0.25 * this.state.progress / this.spec.need : 0.12) * (1 - this.on);
    this.orbs.forEach((o, i) => {
      const a = (i / this.orbs.length) * 6.283 + t * 0.35, full = i < this.state.progress && !lit;
      o.position.set(Math.cos(a) * 1.5, 1.9 + Math.sin(t * 1.5 + i * 2) * 0.12, Math.sin(a) * 1.5); o.material.opacity = full ? 1 : lit ? 0 : 0.14; o.scale.setScalar(full ? 0.95 : 0.4);
    });
    this.crystals.forEach((c, i) => {
      let k: number;
      if (this.spec.kind === 'circle') { this.stoneLit[i] = Math.max(0, this.stoneLit[i] - dt); const s = this.stoneLit[i]; k = lit ? 0.8 : s > 0 ? (s < 3 ? 0.45 + 0.35 * Math.sin(t * 14) : 0.9) : 0; }
      else { c.flash = Math.max(0, c.flash - dt * 1.7); k = Math.max(c.flash, lit ? 0.35 : 0); }
      c.mat.emissiveIntensity = 0.14 + k * 2.4; c.halo.material.opacity = k * 0.75;
    });
  }
}
export const buildShrines = (solid: Colliders) => SHRINES.map((s) => new Shrine(s, solid));
