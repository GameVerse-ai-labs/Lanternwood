// Two bots play a whole night over the real network API: every shrine kind, then dawn.
// Usage: node tools/playthrough.mjs [http://localhost:8001]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base = process.argv[2] ?? 'http://localhost:8000', L = JSON.parse(readFileSync(new URL('../shared/layout.json', import.meta.url), 'utf8'));
const host = new URL(base).host, wait = (ms) => new Promise((r) => setTimeout(r, ms)), hyp = Math.hypot;
export class Bot {
  events = []; fixes = 0; others = new Map(); shrines = new Map(); embers = new Map(); carried = 0; light = 1; phase = 'night';
  static async join(code = '', secret = false) {
    const b = new Bot(), r = await fetch(`${base}/api/session`, { method: 'POST', headers: { Origin: base } }); assert.equal(r.status, 200); b.cookie = r.headers.get('set-cookie').split(';')[0];
    b.ws = new WebSocket(`ws://${host}/api/play?grove=${code}&private=${secret}`, { headers: { Cookie: b.cookie, Origin: base } });
    await new Promise((ok, no) => { b.ws.onmessage = (e) => { const m = JSON.parse(e.data); b.take(m); if (m.t === 'welcome') ok(); }; b.ws.onclose = () => no(new Error('refused')); setTimeout(() => no(new Error('no welcome')), 5000); }); return b;
  }
  take(m) {
    if (m.t !== 's') this.events.push(m);
    if (m.t === 'welcome') { this.id = m.you; this.x = m.x; this.z = m.z; this.code = m.world.code; m.world.embers.forEach(([i, x, z]) => this.embers.set(i, [x, z])); m.world.shrines.forEach((s) => this.shrines.set(s.id, s)); }
    if (m.t === 's') for (const [id, x, z, , , l, n] of m.p) { if (id === this.id) { this.carried = n; this.light = l; } else this.others.set(id, [x, z]); }
    if (m.t === 'ember') this.embers.delete(m.id); if (m.t === 'grew') this.embers.set(m.ember[0], m.ember.slice(1)); if (m.t === 'fix') { this.fixes++; this.x = m.x; this.z = m.z; }
    if (m.t === 'offer') this.shrines.get(m.shrine).progress = m.progress; if (m.t === 'kindled') this.shrines.get(m.shrine).lit = true; if (m.t === 'dawn') this.phase = 'dawn';
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  async go(x, z, stop = 0.5) { const v = 9.2, dt = 0.07; while (hyp(x - this.x, z - this.z) > stop) { const d = hyp(x - this.x, z - this.z), s = Math.min(d, v * dt); this.x += ((x - this.x) / d) * s; this.z += ((z - this.z) / d) * s; this.send({ t: 'm', x: this.x, z: this.z, y: 0, r: 0 }); await wait(dt * 1000); } }
  async saw(f, ms = 4000) { const end = Date.now() + ms; while (Date.now() < end) { const e = this.events.find(f); if (e) return e; await wait(25); } throw new Error(`timed out waiting for ${f}`); }
  async gather(n, claimed) { while (this.carried < n) { const e = [...this.embers].filter(([i]) => !claimed.has(i)).sort((a, b) => hyp(a[1][0] - this.x, a[1][1] - this.z) - hyp(b[1][0] - this.x, b[1][1] - this.z))[0]; claimed.add(e[0]); await this.go(...e[1]); await wait(150); } }
}
const stone = (s, i) => { const a = (i * Math.PI * 2) / 3 + s.id; return [s.x + Math.cos(a) * L.stoneRadius, s.z + Math.sin(a) * L.stoneRadius]; };
async function ember(b, s, claimed) { while (!b.shrines.get(s.id).lit) { await b.gather(Math.min(L.maxEmbers, s.need - b.shrines.get(s.id).progress), claimed); await b.go(s.x, s.z + 3); const n = b.carried; for (let i = 0; i < n && !b.shrines.get(s.id).lit; i++) { b.send({ t: 'act' }); await wait(120); } } console.log(`  ${s.name}: woken with embers`); }
async function song(b, s) {
  await b.go(s.x, s.z + 3); b.events = b.events.filter((e) => e.t !== 'melody'); b.send({ t: 'act' }); const { notes } = await b.saw((e) => e.t === 'melody' && e.shrine === s.id);
  b.send({ t: 'sing', n: notes[0] }); await wait(180); b.send({ t: 'sing', n: notes.includes(0) ? (notes[1] + 1) % 5 === notes[0] ? (notes[1] + 2) % 5 : (notes[1] + 1) % 5 : 0 }); await wait(180); // a wrong note resets
  assert.ok(b.events.filter((e) => e.t === 'song' && e.shrine === s.id).at(-1).progress < 2, 'a wrong note resets the melody');
  for (const n of notes) { b.send({ t: 'sing', n }); await wait(180); } await b.saw((e) => e.t === 'kindled' && e.shrine === s.id); console.log(`  ${s.name}: woken by song`);
}
async function circle(b, s, who) { for (const i of who) { await b.go(...stone(s, i), 1.5); b.send({ t: 'act' }); await wait(60); } }
if (import.meta.url === new URL(process.argv[1], 'file:').href || process.argv[1]?.endsWith('playthrough.mjs')) {
  const t0 = Date.now(), a = await Bot.join('', true), b = await Bot.join(a.code), S = L.shrines, claimed = new Set();
  assert.equal(b.code, a.code); await a.saw((e) => e.t === 'joined' && e.who.id === b.id); await wait(300); assert.ok(a.others.has(b.id) && b.others.has(a.id), 'players see each other');
  a.send({ t: 'emote', e: 'wave' }); await b.saw((e) => e.t === 'emote' && e.id === a.id); console.log(`Two players met in private grove ${a.code}`);
  b.send({ t: 'm', x: 120, z: 0, y: 0, r: 0 }); await b.saw((e) => e.t === 'fix'); b.send({ t: 'm', x: 'NaN', z: null }); b.send({ t: 'nope' }); b.ws.send('garbage'); console.log('  teleporting refused, bad messages ignored'); const f0 = [a.fixes, b.fixes];
  await Promise.all([(async () => { await ember(a, S[0], claimed); await song(a, S[1]); })(), (async () => { await song(b, S[4]); await circle(b, S[2], [0, 1, 2]); await b.saw((e) => e.t === 'kindled' && e.shrine === 2); console.log('  Three Sisters: woken by one player alone'); })()]);
  await Promise.all([a.go(100, 40, 8), b.go(80, 40, 8)]); await circle(a, S[5], [0]); await Promise.all([circle(a, S[5], [1]), circle(b, S[5], [2])]); await a.saw((e) => e.t === 'kindled' && e.shrine === 5); console.log('  Moonwatch: woken by two players');
  await ember(a, S[3], claimed); const d = await b.saw((e) => e.t === 'dawn'); assert.equal(a.phase, 'dawn'); assert.deepEqual([a.fixes, b.fixes], f0, 'normal walking is never corrected');
  await wait(500); const me = await (await fetch(`${base}/api/session`, { method: 'POST', headers: { Origin: base, Cookie: a.cookie } })).json(); assert.equal(me.dawns, 1); assert.ok(me.embers >= 13 && me.shrines >= 3, JSON.stringify(me));
  const log = await (await fetch(`${base}/api/dawns`)).json(); assert.equal(log[0].party.length, 2); b.ws.close(); await a.saw((e) => e.t === 'left' && e.id === b.id); a.ws.close();
  console.log(`Dawn broke after ${d.took}s of play; progress saved to Postgres. Passed in ${Math.round((Date.now() - t0) / 1000)}s.`); process.exit(0);
}
