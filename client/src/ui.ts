import { HUES, LAYOUT, SHRINES } from './layout.ts';
import { NOTE_COLORS } from './world/shrines.ts';
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ICON = {
  ember: '<path d="M12 3c4 5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2-6 6-11z"/>', song: '<path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  circle: '<circle cx="12" cy="6" r="3"/><circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/>', heart: '<path d="M12 21v-7m0 0c-6 0-7-4-6-6 0-4 4-5 6-5s6 1 6 5c1 2 0 6-6 6z"/>',
};
const marks = [...SHRINES.map((s) => ({ x: s.x, z: s.z, kind: s.kind as keyof typeof ICON })), { x: 0, z: 0, kind: 'heart' as const }];
export class Hud {
  private cells: HTMLElement[]; private toastTimer = 0; private queue: { text: string; ms: number }[] = []; private busy = false; private lastPrompt = ''; private noteEls: HTMLElement[] = [];
  constructor(sing: (n: number) => void) {
    this.cells = marks.map((m) => { const d = document.createElement('div'); d.innerHTML = `<svg viewBox="0 0 24 24">${ICON[m.kind]}</svg><span></span>`; $('compass').append(d); return d; });
    NOTE_COLORS.forEach((c, i) => { const b = document.createElement('button'); b.textContent = String(i + 1); b.style.setProperty('--c', c); b.setAttribute('aria-label', `Sing note ${i + 1}`); b.addEventListener('pointerdown', () => sing(i)); b.addEventListener('click', (e) => { if (e.detail === 0) sing(i); }); $('notes').append(b); this.noteEls.push(b); });
    for (let i = 0; i < LAYOUT.maxEmbers; i++) $('embers').append(document.createElement('i'));
  }
  hit(n: number) { const b = this.noteEls[n]; b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 130); }
  toast(text: string, ms = 4200, now = false) {
    if (now) { this.queue = []; clearTimeout(this.toastTimer); this.busy = false; }
    if (this.queue.length < 3) this.queue.push({ text, ms }); if (!this.busy) this.next();
  }
  private next() {
    const q = this.queue.shift(), el = $('toast'); if (!q) { this.busy = false; el.classList.remove('on'); return; }
    this.busy = true; el.textContent = q.text; el.classList.add('on'); this.toastTimer = window.setTimeout(() => { el.classList.remove('on'); this.toastTimer = window.setTimeout(() => this.next(), 500); }, q.ms);
  }
  prompt(text: string) { if (text === this.lastPrompt) return; this.lastPrompt = text; const p = $('prompt'); p.hidden = !text; p.innerHTML = ''; if (text) { const k = document.createElement('kbd'); k.textContent = 'E'; p.append(k, ` ${text}`); } }
  frame(x: number, z: number, yaw: number, lit: boolean[], light: number, embers: number, hue: number) {
    const w = $('compass').clientWidth, placed: number[] = [], far = (i: number) => Math.hypot(marks[i].x - x, marks[i].z - z) + (lit[i] ? 1000 : 0);
    // Sleeping shrines first, nearest first; a marker that would overlap one already placed is hidden.
    marks.map((_, i) => i).sort((a, b) => far(a) - far(b)).forEach((i) => {
      const m = marks[i];
      const dx = m.x - x, dz = m.z - z; let a = Math.atan2(-dx, -dz) - yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); const c = this.cells[i], px = (-a / 1.35) * w * 0.5, show = Math.abs(a) < 1.35 && placed.every((o) => Math.abs(o - px) > 38); if (show) placed.push(px); c.style.visibility = show ? '' : 'hidden';
      if (show) { c.style.transform = `translateX(${px}px)`; c.lastElementChild!.textContent = `${Math.round(Math.hypot(dx, dz))} m`; } c.classList.toggle('lit', !!lit[i]);
    });
    $('meter').style.strokeDashoffset = String(100 - light * 100); $('lantern').style.setProperty('--lamp', HUES[hue]); [...$('embers').children].forEach((e, i) => e.classList.toggle('on', i < embers));
    const t = light > 0.6 ? 'Lantern bright' : light > 0.25 ? 'Lantern dimming' : light > 0.03 ? 'Lantern low: find an ember or a friend' : 'Lantern out: you walk slowly', el = $('lamp-text'); if (el.textContent !== t) el.textContent = t;
  }
}
export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`lw.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`lw.${k}`, JSON.stringify(v)); } catch { /* private browsing */ } },
};
