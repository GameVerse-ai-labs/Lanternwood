import '@fontsource/cormorant-garamond/latin-500.css'; import '@fontsource/alegreya-sans/latin-400.css'; import '@fontsource/alegreya-sans/latin-700.css'; import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CinematicPass, LakeMirror, SkyLight, gpuName } from './world/ultra.ts';
import { Avatar } from './avatar.ts'; import { Sound } from './audio.ts'; import { Input, type Action } from './input.ts'; import { HUES, LAYOUT, SHRINES, stonePos } from './layout.ts';
import { Link, api, type Me, type Msg, type Person, type Row, type World } from './net.ts'; import { $, Hud, store } from './ui.ts';
import { LightPool, SH, U, glowSprite, type Glow } from './world/env.ts'; import { buildForest, buildHeart } from './world/forest.ts'; import { Colliders, WADE_Y, WATER_Y, height } from './world/ground.ts';
import { buildGrass, buildLand, buildMotes } from './world/land.ts'; import { NOTE_COLORS, buildShrines } from './world/shrines.ts';

const canvas = $<HTMLCanvasElement>('view'), sound = new Sound();
const settings = { volume: store.get('volume', 0.7), sens: store.get('sens', 1), quality: store.get<string>('quality', 'auto'), calm: store.get('calm', matchMedia('(prefers-reduced-motion: reduce)').matches) };

// ---------- scene ----------
let renderer: THREE.WebGLRenderer;
try { renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false }); }
catch (e) {
  // Browsers refuse graphics for a while after a reset. A click on Try again can lift that; otherwise a full restart does.
  canvas.hidden = true; document.body.classList.remove('loading'); const b = $<HTMLButtonElement>('enter'), again = store.get('resets', 0) > 0; b.textContent = 'Try again'; b.disabled = false; b.onclick = () => location.reload();
  if (settings.quality === 'ultra' || settings.quality === 'auto') store.set('quality', 'high');
  // The rest of the game never starts here, so give Settings just the one choice that can help.
  const box = $<HTMLDialogElement>('menu-box'), q = $<HTMLSelectElement>('quality'); q.value = store.get('quality', 'high'); q.onchange = () => store.set('quality', q.value); box.querySelector('h2')!.textContent = 'Settings';
  for (const el of box.querySelectorAll<HTMLElement>('form > *')) el.hidden = !(el.matches('h2, .primary') || el.contains(q)); $('open-settings').onclick = () => box.showModal(); $('private').hidden = $('reroll').hidden = true;
  $('lobby').textContent = `The browser is not letting this page use the graphics card.${again ? ' This can happen after a graphics reset.' : ''} If Try again does not help, close every browser window and open it again, and check that hardware acceleration is on.${store.get('lastReset', '') ? ` Last reset: ${store.get('lastReset', '')}.` : ''}`; throw e;
}
renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.75;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, 1, 0.1, 480), solid = new Colliders();
scene.fog = new THREE.FogExp2(0, 0.0125);
const { group: land, map, water, sky: dome } = buildLand(), heart = buildHeart(solid), shrines = buildShrines(solid), grass = buildGrass(map, 400000), motes = buildMotes(map, 700);
const forest = buildForest(solid), sectors = forest.children as THREE.InstancedMesh[]; scene.add(land, forest, heart.group, grass.mesh, motes.points, ...shrines.map((s) => s.group));
const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 190 }); scene.add(hemi, sun, sun.target);
const pool = new LightPool(scene), heartGlow: Glow = { pos: new THREE.Vector3(0, height(0, 0) + 6.5, 3), color: new THREE.Color('#ffc58a'), power: 1.5, range: 30 };

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.65, 0.82);
const grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uDim: { value: 0 }, uD: U.uDawn }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uDim,uD;varying vec2 v;void main(){vec3 c=texture2D(tDiffuse,v).rgb;float d=length((v-.5)*vec2(1.05,1.));
   c*=1.-smoothstep(.32,.95,d)*mix(.62,.35,uD);float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,mix(1.12,.65,uDim));c*=mix(1.,.72,uDim);gl_FragColor=vec4(c,1.);}` });
const plain = new RenderPass(scene, camera), cinema = new CinematicPass(scene, camera, map), mirror = new LakeMirror(water, [grass.mesh]), skyLight = new SkyLight(renderer, dome), gpu = gpuName(renderer.getContext());
// Last touch on the finished picture: a little sharpening, and fine grain so dark gradients never show bands.
const finish = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uTime: U.uTime, uSharp: { value: 0 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uTime,uSharp;varying vec2 v;void main(){ivec2 p=ivec2(gl_FragCoord.xy),e=textureSize(tDiffuse,0)-1;vec3 c=texelFetch(tDiffuse,p,0).rgb;
   if(uSharp>0.){vec3 a=texelFetch(tDiffuse,min(p+ivec2(1,0),e),0).rgb,b=texelFetch(tDiffuse,max(p-ivec2(1,0),ivec2(0)),0).rgb,g=texelFetch(tDiffuse,min(p+ivec2(0,1),e),0).rgb,h=texelFetch(tDiffuse,max(p-ivec2(0,1),ivec2(0)),0).rgb;
    vec3 lo=min(c,min(min(a,b),min(g,h))),hi=max(c,max(max(a,b),max(g,h)));c=clamp(c+(c*4.-a-b-g-h)*uSharp,lo,hi);}
   float n=fract(52.9829189*fract(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(.06711056,.00583715))));gl_FragColor=vec4(c+(n-.5)/170.,1.);}` });
for (const p of [plain, cinema, bloom, grade, new OutputPass(), finish]) composer.addPass(p);

const TIERS = {
  ultra: { px: 2, grass: 400000, field: 96, shadow: 1, map: 4096, reach: 60, aa: 4, view: 235 }, high: { px: 1.5, grass: 64000, field: 58, shadow: 2, map: 2048, reach: 42, aa: 4, view: 165 },
  medium: { px: 1, grass: 36000, field: 58, shadow: 3, map: 2048, reach: 42, aa: 4, view: 130 }, low: { px: 0.7, grass: 14000, field: 58, shadow: 0, map: 2048, reach: 42, aa: 0, view: 100 },
} as const;
type Tier = keyof typeof TIERS; let tier: Tier = 'high';
function applyTier(t: Tier) {
  tier = t; const q = TIERS[t], ultra = t === 'ultra', aa = ultra ? 0 : q.aa; grass.setCount(q.grass, q.field); sun.castShadow = q.shadow > 0; bloom.enabled = finish.enabled = t !== 'low'; finish.uniforms.uSharp.value = ultra ? 0.16 : 0;
  plain.enabled = !ultra; cinema.enabled = ultra; pool.shadows(ultra); U.uFine.value = ultra ? 1 : 0; U.uAA.value = q.aa ? 1 : 0;
  if (sun.shadow.mapSize.x !== q.map) { sun.shadow.mapSize.set(q.map, q.map); sun.shadow.dispose(); } const s = sun.shadow.camera; s.left = s.bottom = -q.reach; s.right = s.top = q.reach; s.updateProjectionMatrix();
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) if (rt.samples !== aa) { rt.samples = aa; rt.dispose(); } resize(); if (!ultra) { cinema.release(); mirror.off(); skyLight.off(scene); }
}
/** Ultra draws finer than the screen when there is room, up to about three quarters of a 4K picture. */
const sharpness = (w: number, h: number) => (tier === 'ultra' ? Math.min(2, Math.max(devicePixelRatio, 1.25), Math.sqrt(6.5e6 / (w * h))) : Math.min(devicePixelRatio, TIERS[tier].px));
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(sharpness(w, h)); renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); if (tier === 'ultra') mirror.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio()); camera.aspect = w / h; camera.fov = w < h ? 70 : 58; camera.updateProjectionMatrix(); motes.setScale(h * renderer.getPixelRatio() / 900 * 6); }
/** Prepare every shader in the background while the picture waits, instead of in one long stall that can make the browser drop the graphics card. */
let warming = 0;
async function warm() {
  const turn = ++warming; renderer.setAnimationLoop(null); if (tier === 'ultra') skyLight.update(scene, dawn);
  const was = renderer.getRenderTarget(); renderer.setRenderTarget(composer.renderTarget1); // shaders differ between a buffer and the screen
  const jobs = [renderer.compileAsync(scene, camera)]; if (tier === 'ultra') jobs.push(renderer.compileAsync(cinema.steps(), camera)); renderer.setRenderTarget(was);
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 25000))]); if (turn === warming && !lost) { last = performance.now(); renderer.setAnimationLoop(frame); }
}
// If the graphics card drops the page, offer to start again one level lower, back in the same grove. Reloading from a click matters: browsers block graphics for a page that reloads itself after a reset.
let lost = false;
canvas.addEventListener('webglcontextlost', (ev) => {
  if (lost) return; lost = true; renderer.setAnimationLoop(null); const lower: Record<Tier, Tier | ''> = { ultra: 'high', high: 'medium', medium: 'low', low: '' }, next = lower[tier]; link?.close(); input.enabled = false; store.set('resets', store.get('resets', 0) + 1);
  const size = `${canvas.width} × ${canvas.height}`, note = `${tier} graphics, ${playing ? 'playing' : 'title screen'}, ${Math.round(performance.now() / 1000)} s after opening, ${fps || '?'} fps, ${size}, ${gpu}${(ev as WebGLContextEvent).statusMessage ? `, ${(ev as WebGLContextEvent).statusMessage}` : ''}`; store.set('lastReset', note.slice(0, 240));
  document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close());
  if (next) store.set('quality', next); try { sessionStorage.setItem('lw.reset', JSON.stringify({ playing })); } catch { /* storage is off */ }
  $('lost-text').textContent = `The graphics card stopped responding. ${next ? `The game will continue with graphics on ${next}, which is easier on it.` : 'Closing other heavy programs may help.'}`; $('lost-note').textContent = `Details: ${note}`; $('hud').hidden = true; canvas.hidden = true; const d = $<HTMLDialogElement>('lost-box'); d.oncancel = (e) => e.preventDefault(); $('lost-go').onclick = () => location.reload(); d.showModal();
});
const bestTier = (): Tier => (matchMedia('(pointer:coarse)').matches ? 'medium' : 'high'); addEventListener('resize', resize); applyTier(settings.quality in TIERS ? (settings.quality as Tier) : bestTier());

// ---------- light and time of day ----------
const C = (a: string, b: string) => { const x = new THREE.Color(a), y = new THREE.Color(b), o = new THREE.Color(); return (t: number) => o.copy(x).lerp(y, t); };
const fogC = C('#0e2430', '#c98a63'), skyC = C('#5f8db8', '#b9c8e8'), gndC = C('#1a2a22', '#6b5a3a'), sunC = C('#9cc4ff', '#ffc182'), up = new THREE.Vector3();
function sky(d: number) {
  U.uDawn.value = d; U.uFog.value.copy(fogC(d)); (scene.fog as THREE.FogExp2).color.copy(U.uFog.value); U.uFogD.value = 0.0135 - d * 0.004; hemi.color.copy(skyC(d)); hemi.groundColor.copy(gndC(d)); hemi.intensity = 1.15 + d * 0.5;
  sun.color.copy(sunC(d)); sun.intensity = 1.7 + d * 1.2; U.uSunDir.value.set(-0.45 - d * 0.2, 0.62 - d * 0.32, -0.64).normalize(); U.uSun.value.copy(sun.color).multiplyScalar(0.75 + d * 0.5); U.uAmb.value.copy(hemi.color).multiplyScalar(0.8 + d * 0.1);
}

// ---------- players ----------
interface Other { a: Avatar; x: number; z: number; y: number; r: number; tx: number; tz: number; ty: number; tr: number; name: string }
const others = new Map<number, Other>(), embers = new Map<number, THREE.Group>();
let me: Me, my = new Avatar(0), myId = 0, link: Link | null = null, world: World | null = null, dawn = 0, playing = false;
const P = { x: 4, z: 8, y: 0, vy: 0, vx: 0, vz: 0, r: 0, air: false }, cam = { yaw: 0.5, pitch: 0.24, d: 6.2, at: new THREE.Vector3(0, 3, 8) };
scene.add(my.root);
const free = (o: THREE.Object3D) => { scene.remove(o); o.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); };
function addOther(p: Person) { if (p.id === myId || others.has(p.id)) return; const a = new Avatar(p.hue, p.name); a.root.visible = false; scene.add(a.root); others.set(p.id, { a, x: 0, z: 0, y: 0, r: 0, tx: NaN, tz: 0, ty: 0, tr: 0, name: p.name }); }
const emberGeo = new THREE.OctahedronGeometry(0.13, 0), emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.25, 0.42), fog: false });
function addEmber([id, x, z]: [number, number, number]) { const g = new THREE.Group(), s = glowSprite('#ff9a3c', 2.3, 0.75); g.add(new THREE.Mesh(emberGeo, emberMat), s); g.position.set(x, height(x, z) + 0.95, z); g.userData.y = g.position.y; scene.add(g); embers.set(id, g); }
function takeEmber(id: number) { const g = embers.get(id); if (g) { scene.remove(g); (g.children[1] as THREE.Sprite).material.dispose(); embers.delete(id); } }
function setWorld(w: World) {
  world = w; [...embers.keys()].forEach(takeEmber); w.embers.forEach(addEmber); w.shrines.forEach((s) => shrines[s.id].set(s));
  const ids = new Set(w.people.map((p) => p.id)); for (const [id, o] of others) if (!ids.has(id)) { free(o.a.root); others.delete(id); } w.people.forEach(addOther); people();
}
function people() { const n = others.size; $('people').textContent = n ? `${n + 1} in this grove` : 'You are alone here'; }

// ---------- messages ----------
const hud = new Hud(sing); let guide = store.get('guide', 0), lastKindle = -99, helped = -1;
const nameOf = (id: number) => (id === myId ? 'You' : others.get(id)?.name ?? 'Someone');
const hear = (id: number): [number, number] => { const o = others.get(id); if (!o) return [0, 0]; const dx = o.x - P.x, dz = o.z - P.z; return [Math.hypot(dx, dz), Math.max(-0.9, Math.min(0.9, (dx * Math.cos(cam.yaw) - dz * Math.sin(cam.yaw)) / 12))]; };
function onMsg(m: Msg) {
  switch (m.t) {
    case 's': for (const [id, x, z, y, r, light, n] of m.p as Row[]) {
      if (id === myId) { my.light = light; my.embers = n; continue; } const o = others.get(id); if (!o) continue;
      if (Number.isNaN(o.tx) || Math.hypot(x - o.x, z - o.z) > 14) { o.x = x; o.z = z; o.a.root.visible = true; } o.tx = x; o.tz = z; o.ty = y; o.tr = r; o.a.light = light; o.a.embers = n; } break;
    case 'welcome': myId = m.you; P.x = m.x; P.z = m.z; P.vx = P.vz = 0; setWorld(m.world); history.replaceState(null, '', `?grove=${m.world.code}`); if (m.world.phase === 'night') dawn = 0; break;
    case 'full': toTitle('That grove is full or cannot be opened right now. Try the shared forest.'); break;
    case 'fix': P.x = m.x; P.z = m.z; break;
    case 'joined': if (m.who.id !== myId) { addOther(m.who); people(); hud.toast(`${m.who.name} has entered the forest`, 2600); } break;
    case 'left': { const o = others.get(m.id); if (o) { free(o.a.root); others.delete(m.id); people(); } break; }
    case 'ember': takeEmber(m.id); if (m.by === myId) { sound.ember(); if (guide === 1) step(2); } break;
    case 'grew': addEmber(m.ember); break;
    case 'offer': shrines[m.shrine].state.progress = m.progress; sound.offer(m.progress); break;
    case 'melody': shrines[m.shrine].state.progress = 0; playMelody(m.shrine, m.notes); break;
    case 'song': { const s = shrines[m.shrine], back = m.progress <= s.state.progress; if (back && s.state.progress > 0 && near(s.spec.x, s.spec.z) < 16) { sound.wrong(); hud.toast('The melody faded. Listen again, then sing it from the start.', 2600, true); } s.state.progress = m.progress; break; }
    case 'sing': { const c = NOTE_COLORS[m.n]; if (m.id !== myId) { const o = others.get(m.id); o?.a.sing(c); sound.note(m.n, ...hear(m.id)); } const at = m.id === myId ? P : others.get(m.id); if (at) for (const s of shrines) if (Math.hypot(at.x - s.spec.x, at.z - s.spec.z) < 12) s.flash(m.n); break; }
    case 'stone': shrines[m.shrine].lightStone(m.stone, m.secs); if (near(SHRINES[m.shrine].x, SHRINES[m.shrine].z) < 45) sound.stone(); if (m.by === myId && m.progress < 3 && helped !== m.shrine) { helped = m.shrine; hud.toast('The stone holds your light for a few seconds. All three must shine at once.', 4200, true); } break;
    case 'emote': others.get(m.id)?.a.play(m.e); break;
    case 'kindled': { const s = shrines[m.shrine]; s.state.lit = true; lastKindle = U.uTime.value; sound.kindle(); const left = shrines.filter((x) => !x.state.lit).length, who = m.by.includes(myId) ? (m.by.length > 1 ? 'Together you' : 'You') : nameOf(m.by[0]);
      if (left) hud.toast(`${who} woke ${s.spec.name.replace(/^The/, 'the')}. ${left === 1 ? 'One shrine still sleeps.' : `${left} shrines still sleep.`}`, 5000, true); if (guide < 9) step(9, true); break; }
    case 'dawn': world!.phase = 'dawn'; sound.dawn(); hud.toast('All six shrines are awake. Go to a friend, and watch the morning come.', 9000, true); break;
    case 'night': setWorld(m.world); hud.toast('Night returns, and the shrines sleep again. New embers have grown.', 6000, true); break;
  }
}
function playMelody(id: number, notes: number[]) { const s = shrines[id], d = near(s.spec.x, s.spec.z); if (d < 30) hud.toast('Listen, and watch the crystals. Then sing it back.', 3200, true); notes.forEach((n, i) => setTimeout(() => { s.flash(n); sound.note(n, d); if (d < 14) hud.hit(n); }, 500 + i * 620)); }
const near = (x: number, z: number) => Math.hypot(P.x - x, P.z - z);
const TIPS: Record<number, string> = { 0: matchMedia('(pointer:coarse)').matches ? 'Walk with the left pad. Drag anywhere else to look around.' : 'Walk with W A S D. Drag to look around.', 1: 'Embers glow gold among the trees. Walk through one to gather it.', 2: 'Follow the flame at the top of the screen, and offer your embers there.' };
function step(n: number, quiet = false) { guide = n; store.set('guide', n); if (!quiet && TIPS[n]) hud.toast(TIPS[n], 6500); }

// ---------- actions ----------
function target(): { text: string } | null {
  if (!world || world.phase === 'dawn') return null;
  for (const s of shrines) { if (s.state.lit) continue; const d = near(s.spec.x, s.spec.z);
    if (s.spec.kind === 'ember' && d < 5.5) { const left = s.spec.need - s.state.progress; return { text: my.embers ? `Offer an ember (${left} more needed)` : `${s.spec.name} needs ${left} more ember${left === 1 ? '' : 's'}` }; }
    if (s.spec.kind === 'song' && d < 12) return { text: s.state.progress ? `${s.state.progress} of ${s.spec.need} notes sung` : 'Hear the melody' };
    if (s.spec.kind === 'circle' && d < 24) for (let i = 0; i < 3; i++) if (near(...stonePos(s.spec, i)) < 3 && s.stonesLeft()[i] < 8) return { text: 'Light this stone' }; }
  return null;
}
let lastSing = 0;
function sing(n: number) { const now = performance.now(); if (!playing || now - lastSing < 130) return; lastSing = now; my.sing(NOTE_COLORS[n]); sound.note(n); hud.hit(n); link?.send({ t: 'sing', n }); }
function emote(e: string) { my.play(e); link?.send({ t: 'emote', e }); }
function onAction(a: Action) { if (!playing) return; if (a.startsWith('sing')) sing(Number(a[4])); else if (a === 'act') { if (target()) link?.send({ t: 'act' }); } else if (a === 'jump') { if (!P.air) { P.vy = 6.4; P.air = true; } } else emote(a); }
const input = new Input(canvas, $('stick'), onAction);
$('prompt').onclick = () => onAction('act'); $('hop').addEventListener('pointerdown', () => onAction('jump'));

// ---------- frame ----------
let shadowTick = 0, last = performance.now(), sendAt = 0, stepAt = 0, slowFor = 0, fastFrames = 0, sent = '';
const look = new THREE.Vector3(), want = new THREE.Vector3();
function moveMe(dt: number) {
  const i = input.enabled ? input.move() : { x: 0, y: 0, turn: 0, slow: false }, sp = LAYOUT.runSpeed * (i.slow ? 0.42 : 1) * (my.light < 0.03 ? 0.55 : 1) * (height(P.x, P.z) < WATER_Y - 0.1 ? 0.6 : 1);
  cam.yaw += i.turn * dt * 2.1; const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), tx = (-s * i.y + c * i.x) * sp, tz = (-c * i.y - s * i.x) * sp, k = 1 - Math.exp(-dt * (P.air ? 3 : 11)); P.vx += (tx - P.vx) * k; P.vz += (tz - P.vz) * k;
  if (performance.now() / 1000 - input.lastDrag > 1.4) cam.yaw -= i.x * dt * 0.95;
  let nx = P.x + P.vx * dt, nz = P.z + P.vz * dt; [nx, nz] = solid.resolve(nx, nz, 0.36);
  const ok = (x: number, z: number) => height(x, z) > WADE_Y && Math.hypot(x, z) < LAYOUT.worldRadius; if (ok(nx, nz)) { P.x = nx; P.z = nz; } else if (ok(nx, P.z)) P.x = nx; else if (ok(P.x, nz)) P.z = nz;
  if (P.air) { P.vy -= 17 * dt; P.y += P.vy * dt; if (P.y <= 0) { P.y = 0; P.vy = 0; P.air = false; sound.step(9); } }
  const v = Math.hypot(P.vx, P.vz); if (v > 0.4) { const w = Math.atan2(P.vx, P.vz); P.r += Math.atan2(Math.sin(w - P.r), Math.cos(w - P.r)) * (1 - Math.exp(-dt * 11)); }
  if (v > 1.5 && !P.air && (stepAt -= dt * v) < 0) { stepAt = 2.1; sound.step(v); } if (guide === 0 && v > 3 && playing) setTimeout(() => guide === 0 && step(1), 2500);
  my.root.position.set(P.x, height(P.x, P.z) + P.y, P.z); my.root.rotation.y = P.r; my.update(dt, U.uTime.value, v, P.air);
  if ((sendAt -= dt) < 0 && playing) { sendAt = 1 / 14; const m = { t: 'm', x: +P.x.toFixed(2), z: +P.z.toFixed(2), y: +P.y.toFixed(2), r: +P.r.toFixed(2) }, k2 = JSON.stringify(m); if (k2 !== sent) { sent = k2; link?.send(m); } }
}
function moveCamera(dt: number, t: number) {
  if (!playing) { const a = t * (settings.calm ? 0 : 0.022) + 0.75, R = 16.5; camera.position.set(Math.sin(a) * R, height(0, 0) + 2.6, Math.cos(a) * R); const side = innerWidth > innerHeight ? 5 : 0; camera.lookAt(-Math.cos(a) * side, height(0, 0) + (side ? 5.2 : 8), Math.sin(a) * side); return; }
  cam.yaw -= input.drag.x * 0.0052 * settings.sens; cam.pitch = Math.max(-0.28, Math.min(1.2, cam.pitch + input.drag.y * 0.004 * settings.sens)); input.drag.x = input.drag.y = 0; cam.d = Math.max(3, Math.min(13, cam.d + input.zoom)); input.zoom = 0;
  want.copy(my.root.position); want.y += 1.55; cam.at.lerp(want, cam.at.distanceTo(want) > 12 ? 1 : 1 - Math.exp(-dt * 14));
  const q = Math.cos(cam.pitch); camera.position.set(cam.at.x + Math.sin(cam.yaw) * q * cam.d, cam.at.y + Math.sin(cam.pitch) * cam.d, cam.at.z + Math.cos(cam.yaw) * q * cam.d); camera.position.y = Math.max(camera.position.y, Math.max(height(camera.position.x, camera.position.z), WATER_Y) + 0.95);
  look.copy(cam.at); look.y += 0.35; camera.lookAt(look);
}
function frame(now: number) {
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now; const t = (U.uTime.value += dt); U.uWind.value = settings.calm ? 0.25 : 1;
  const goal = world?.phase === 'dawn' ? 1 : 0; dawn += Math.sign(goal - dawn) * Math.min(Math.abs(goal - dawn), dt / 9); const e = dawn * dawn * (3 - 2 * dawn); sky(e); if ((now | 0) % 30 === 0) sound.setDawn(e);
  moveMe(dt); const glows: Glow[] = [my.glow, heartGlow];
  for (const o of others.values()) { if (Number.isNaN(o.tx)) continue; const k = 1 - Math.exp(-dt * 10), dx = (o.tx - o.x) * k, dz = (o.tz - o.z) * k; o.x += dx; o.z += dz; o.y += (o.ty - o.y) * k; o.r += Math.atan2(Math.sin(o.tr - o.r), Math.cos(o.tr - o.r)) * k; o.a.root.position.set(o.x, height(o.x, o.z) + o.y, o.z); o.a.root.rotation.y = o.r; o.a.update(dt, t, Math.hypot(dx, dz) / Math.max(dt, 0.001), o.y > 0.05); glows.push(o.a.glow); }
  for (const s of shrines) { s.update(dt, t); if (s.glow.power > 0.02) glows.push(s.glow); }
  for (const [id, g] of embers) { g.position.y = g.userData.y + Math.sin(t * 1.8 + id) * 0.14; g.rotation.y = t + id; }
  const lit = shrines.filter((s) => s.state.lit).length; heart.update(lit / 6, e); heartGlow.power = 1.3 + lit * 0.18; my.root.visible = playing; if (!playing) my.glow.power = 0;
  moveCamera(dt, t); U.uEye.value.copy(camera.position); pool.assign(glows, playing ? my.root.position : camera.position);
  const f = playing ? my.root.position : up.set(0, 0, 0); sun.target.position.set(Math.round(f.x / 2) * 2, f.y, Math.round(f.z / 2) * 2); sun.position.copy(sun.target.position).addScaledVector(U.uSunDir.value, 95);
  up.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize().multiplyScalar(17); grass.follow(want.copy(camera.position).addScaledVector(up, tier === 'ultra' ? 1.75 : 1), my.root.position);
  U.uFocus.value.set(my.root.position.x, my.root.position.y + 1.1, my.root.position.z, playing ? 1 : 0);
  grade.uniforms.uDim.value += ((playing && my.light < 0.15 ? 1 - my.light / 0.15 : 0) - grade.uniforms.uDim.value) * Math.min(1, dt * 2); bloom.strength = 0.45 + Math.max(0, 1 - (t - lastKindle) / 2.5) * 0.55;
  if (playing) { hud.frame(P.x, P.z, cam.yaw, shrines.map((s) => s.state.lit), my.light, my.embers, me.hue); hud.prompt(target()?.text ?? ''); }
  // Fog hides anything past the view distance, so skip those sectors; shadows refresh every few frames.
  const q = TIERS[tier]; for (const s of sectors) { const b = s.boundingSphere!; s.visible = b.center.distanceTo(camera.position) - b.radius < q.view; }
  if (q.shadow && ++shadowTick % q.shadow === 0) renderer.shadowMap.needsUpdate = true;
  SH.uShadow.value = sun.shadow.map?.depthTexture ?? null; SH.uShadowM.value = sun.shadow.matrix; SH.uShadowOn.value = q.shadow && SH.uShadow.value ? 1 : 0;
  renderer.toneMappingExposure = 1.75 + (tier === 'ultra' ? 0.15 - 0.55 * e : 0);
  if (tier === 'ultra') { skyLight.update(scene, e); mirror.render(renderer, scene, camera); }
  composer.render(dt); frames++;
  // Step quality down if the device cannot keep up.
  if (settings.quality === 'auto' && !document.hidden && raw < 0.5 && ++fastFrames > 90) { slowFor = raw > 1 / 38 ? slowFor + raw : Math.max(0, slowFor - raw * 2); if (slowFor > 2.5 && tier !== 'low') { slowFor = 0; fastFrames = 0; applyTier(tier === 'ultra' ? 'high' : tier === 'high' ? 'medium' : 'low'); } }
}

// ---------- title, menu and connection ----------
const invite = new URLSearchParams(location.search).get('grove') ?? '';
function showMe() { $('name').textContent = me.name; [...$('hues').children].forEach((b, i) => { b.setAttribute('aria-checked', String(i === me.hue)); (b as HTMLElement).tabIndex = i === me.hue ? 0 : -1; }); $('stats').textContent = `So far: ${me.embers} embers gathered, ${me.shrines} shrines woken, ${me.dawns} dawns seen.`; }
async function restyle(p: Partial<Me>) { try { me = await api<Me>('/me', 'PUT', { nameA: me.nameA, nameB: me.nameB, hue: me.hue, ...p }); showMe(); } catch (e) { $('lobby').textContent = (e as Error).message; } }
HUES.forEach((c, i) => { const b = document.createElement('button'); b.style.setProperty('--c', c); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', ['Amber', 'Coral', 'Rose', 'Violet', 'Sky', 'Jade'][i]); b.onclick = () => restyle({ hue: i }); b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = (i + d + HUES.length) % HUES.length; ($('hues').children[n] as HTMLElement).focus(); void restyle({ hue: n }); } }; $('hues').append(b); });
$('reroll').onclick = () => { const r = (n: number) => Math.floor(Math.random() * n); void restyle({ nameA: r(LAYOUT.names.first.length), nameB: r(LAYOUT.names.last.length) }); };
function enter(code: string, secret: boolean) {
  sound.start(); sound.setVolume(settings.volume); free(my.root); my = new Avatar(me.hue); scene.add(my.root); $<HTMLButtonElement>('enter').disabled = true; link?.close();
  link = new Link(code, secret, onMsg, (s) => {
    if (s === 'open') { const first = !playing; playing = true; input.enabled = true; $('hud').hidden = false; document.body.classList.add('playing'); $<HTMLButtonElement>('enter').disabled = false; if (first) { cam.yaw = Math.atan2(P.x, P.z); P.r = cam.yaw + Math.PI; canvas.focus(); if (guide < 3) step(0); else world && hud.toast(`Night ${world.night}`, 2600); } else hud.toast('Back in the forest', 1800, true); }
    else if (s === 'lost') { if (playing) hud.toast('The path is lost. Finding it again…', 9000, true); else $('lobby').textContent = 'Looking for the path…'; } else toTitle('The connection was lost. Try entering again.');
  });
}
function toTitle(text: string) { link?.close(); link = null; playing = false; input.enabled = false; input.reset(); world = null; for (const o of others.values()) free(o.a.root); others.clear(); [...embers.keys()].forEach(takeEmber); shrines.forEach((s) => s.set({ id: s.spec.id, progress: 0, lit: false, stones: [0, 0, 0] })); $('hud').hidden = true; document.body.classList.remove('playing'); const b = $<HTMLButtonElement>('enter'); b.disabled = false; b.textContent = 'Enter the forest'; b.onclick = () => enter('', false); history.replaceState(null, '', location.pathname); $('lobby').textContent = text; void api<Me>('/session', 'POST').then((m) => { me = m; showMe(); }).catch(() => {}); }
const box = $<HTMLDialogElement>('menu-box'), openMenu = () => { input.reset(); box.showModal(); };
let frames = 0, fps = 0; setInterval(() => { const n = frames; frames = 0; if (!document.hidden) fps = n; if (box.open) { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); $('perf').textContent = `${tier[0].toUpperCase()}${tier.slice(1)} graphics: ${n} frames a second at ${s.x} × ${s.y} on ${gpu}`; } }, 1000); $('menu').onclick = $('open-settings').onclick = openMenu;
addEventListener('keydown', (e) => { if (e.code === 'Escape' && playing && !document.querySelector('dialog[open]')) { e.preventDefault(); openMenu(); } });
document.querySelectorAll<HTMLElement>('[data-e]').forEach((b) => (b.onclick = () => { if (playing) emote(b.dataset.e!); box.close(); })); $('leave').onclick = () => { box.close(); if (playing) toTitle('You left the forest.'); };
const bind = (id: string, k: 'volume' | 'sens', f?: (v: number) => void) => { const el = $<HTMLInputElement>(id); el.value = String(settings[k]); el.oninput = () => { settings[k] = +el.value; store.set(k, settings[k]); f?.(settings[k]); }; }; bind('volume', 'volume', (v) => sound.setVolume(v)); bind('sens', 'sens');
$<HTMLSelectElement>('quality').value = settings.quality; $('quality').onchange = () => { settings.quality = $<HTMLSelectElement>('quality').value; store.set('quality', settings.quality); applyTier(settings.quality === 'auto' ? bestTier() : (settings.quality as Tier)); void warm(); }; $<HTMLInputElement>('calm').checked = settings.calm; $('calm').onchange = () => { settings.calm = $<HTMLInputElement>('calm').checked; store.set('calm', settings.calm); };
$('invite').onclick = async () => { const u = `${location.origin}/?grove=${link!.code}`; try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: 'Lanternwood', url: u }); else { await navigator.clipboard.writeText(u); hud.toast('Invite link copied. Anyone with it can join this grove.', 3200, true); } } catch { hud.toast(u, 9000, true); } };
const rbox = $<HTMLDialogElement>('report-box'), rbody = $<HTMLTextAreaElement>('r-body'); let build = 'unknown'; $('report').onclick = () => { box.close(); $('r-status').textContent = ''; rbox.showModal(); void showSent(); }; $('r-cancel').onclick = () => rbox.close(); rbody.oninput = () => { $('r-count').textContent = String(rbody.value.length); };
const STATUS: Record<string, string> = { open: 'Received', in_progress: 'Being worked on', fixed: 'Fixed, coming in the next update', deployed: 'Live now', closed: 'Closed' };
const situation = () => `${settings.quality === 'auto' ? `automatic ${tier}` : tier} graphics, ${fps || '?'} fps, ${gpu}, ${store.get('resets', 0)} graphics resets${store.get('lastReset', '') ? ` (last: ${store.get('lastReset', '')})` : ''}, ${playing ? `at ${Math.round(P.x)}, ${Math.round(P.z)}` : 'title screen'}`.slice(0, 500);
async function showSent() {
  try { const list = await api<{ id: number; body: string; status: string; note: string | null }[]>('/feedback/mine'); $('r-mine').hidden = !list.length;
    $('r-mine').querySelector('ul')!.replaceChildren(...list.map((f) => { const li = document.createElement('li'), add = (t: string, s: string) => { const e = document.createElement(t); e.textContent = s; li.append(e); }; add('b', `Number ${f.id}: ${STATUS[f.status] ?? f.status}`); add('q', f.body); if (f.note) add('em', `Answer: ${f.note}`); return li; }));
  } catch { $('r-mine').hidden = true; }
}
$('report-form').onsubmit = async (e) => { e.preventDefault(); $('r-status').textContent = 'Sending…'; try { const r = await api<{ id: number }>('/feedback', 'POST', { category: $<HTMLSelectElement>('r-cat').value, body: rbody.value, build, context: situation() }); rbody.value = ''; $('r-count').textContent = '0'; $('r-status').textContent = `Thank you. This is number ${r.id}.`; void showSent(); } catch (x) { $('r-status').textContent = (x as Error).message; } };
async function begin() {
  sky(0); await warm(); document.body.classList.remove('loading');
  void api<any>('/version').then((v) => { build = `${v.version}+${String(v.revision).slice(0, 9)}${v.dirty ? '*' : ''}`; $('build').textContent = `${v.environment.toUpperCase()} ${build}`; }).catch(() => {});
  try { me = await api<Me>('/session', 'POST'); } catch (e) { $('enter').textContent = 'Try again'; const b = $<HTMLButtonElement>('enter'); b.disabled = false; b.onclick = () => location.reload(); $('lobby').textContent = (e as Error).message; return; }
  showMe(); const b = $<HTMLButtonElement>('enter'), p = $<HTMLButtonElement>('private'); b.disabled = p.disabled = false; b.textContent = invite ? 'Join your friends' : 'Enter the forest'; b.onclick = () => enter(invite, false); p.onclick = () => enter('', true);
  let reset: { playing: boolean } | null = null; try { reset = JSON.parse(sessionStorage.getItem('lw.reset') ?? 'null'); sessionStorage.removeItem('lw.reset'); } catch { /* storage is off */ }
  if (reset) { if (reset.playing && invite) b.textContent = 'Return to the forest'; $('lobby').textContent = `Graphics are now on ${tier}. You can change this in Settings.`; return; }
  void api<{ players: number }>('/lobby').then((l) => { $('lobby').textContent = l.players ? `${l.players} ${l.players === 1 ? 'light is' : 'lights are'} moving in the forest now.` : 'The forest is quiet. Yours would be the first light.'; }).catch(() => {});
}
if (import.meta.env.VITE_DEBUG === '1') (window as any).__lw = { frame, scene, composer, bloom, grass, motes, sun, applyTier, P, cam, input, shrines, embers, others, renderer, get my() { return my; }, get link() { return link; }, get tier() { return tier; }, set dawn(v: number) { dawn = v; if (world) world.phase = v ? 'dawn' : 'night'; } };
void document.fonts.ready.then(() => begin());
