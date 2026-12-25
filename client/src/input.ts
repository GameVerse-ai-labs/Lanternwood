/** Keyboard, mouse and touch, reduced to a move vector, camera drag and named actions. */
export type Action = 'act' | 'jump' | 'wave' | 'bow' | 'sit' | 'cheer' | `sing${number}`;
const KEYS: Record<string, Action> = { KeyE: 'act', Enter: 'act', Space: 'jump', KeyF: 'wave', KeyB: 'bow', KeyC: 'sit', KeyG: 'cheer', Digit1: 'sing0', Digit2: 'sing1', Digit3: 'sing2', Digit4: 'sing3', Digit5: 'sing4' };
export class Input {
  enabled = false; drag = { x: 0, y: 0 }; zoom = 0; lastDrag = -9;
  private down = new Set<string>(); private stick = { x: 0, y: 0 }; private touches = new Map<number, { x: number; y: number }>();
  constructor(canvas: HTMLElement, pad: HTMLElement, onAction: (a: Action) => void) {
    addEventListener('keydown', (e) => {
      const el = e.target as HTMLElement;
      if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey || el.closest('input,textarea,select,dialog')) return;
      if ((e.code === 'Space' || e.code === 'Enter') && el.closest('button')) return;
      if (/^(Key[WASD]|Arrow|Shift)/.test(e.code)) { this.down.add(e.code); e.preventDefault(); return; }
      const a = KEYS[e.code]; if (a) { e.preventDefault(); if (!e.repeat) onAction(a); }
    });
    addEventListener('keyup', (e) => this.down.delete(e.code)); addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); (document.activeElement as HTMLElement | null)?.blur(); });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.touches.get(e.pointerId); if (!p) return;
      if (this.touches.size === 2) { const [a, b] = [...this.touches.values()], before = Math.hypot(a.x - b.x, a.y - b.y); p.x = e.clientX; p.y = e.clientY; this.zoom -= (Math.hypot(a.x - b.x, a.y - b.y) - before) * 0.02; return; }
      this.drag.x += e.clientX - p.x; this.drag.y += e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; this.lastDrag = performance.now() / 1000;
    });
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, (e) => this.touches.delete((e as PointerEvent).pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom += Math.sign(e.deltaY) * 0.7; }, { passive: false }); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const knob = pad.firstElementChild as HTMLElement, set = (e: PointerEvent | null) => {
      if (!e) { this.stick = { x: 0, y: 0 }; knob.style.transform = ''; return; }
      const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      this.stick = { x, y: -y }; knob.style.transform = `translate(${x * R * 0.6}px,${y * R * 0.6}px)`;
    };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); set(e); e.preventDefault(); }); pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) set(e); });
    pad.addEventListener('pointerup', () => set(null)); pad.addEventListener('pointercancel', () => set(null));
  }
  reset() { this.down.clear(); this.stick = { x: 0, y: 0 }; }
  /** x: strafe, y: forward, turn: camera keys. */
  move() {
    const k = (c: string) => (this.down.has(c) ? 1 : 0); let x = k('KeyD') - k('KeyA') + this.stick.x, y = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') + this.stick.y; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y, turn: k('ArrowLeft') - k('ArrowRight'), slow: this.down.has('ShiftLeft') || this.down.has('ShiftRight') };
  }
}
