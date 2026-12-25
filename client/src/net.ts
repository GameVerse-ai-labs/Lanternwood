import type { ShrineState } from './world/shrines.ts';
export interface Me { name: string; nameA: number; nameB: number; hue: number; embers: number; shrines: number; dawns: number }
export interface Person { id: number; name: string; hue: number }
export interface World { code: string; night: number; phase: 'night' | 'dawn'; dawnLeft: number; embers: [number, number, number][]; shrines: ShrineState[]; people: Person[] }
export type Row = [number, number, number, number, number, number, number]; // id x z y facing light embers
export type Msg = { t: string; [k: string]: any };

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`/api${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { const e = await r.json().catch(() => null); throw new Error(typeof e?.detail === 'string' ? e.detail : 'The forest did not answer. Try again in a moment.'); }
  return r.status === 204 ? (undefined as T) : r.json();
}

/** Keeps a socket open to one grove, reconnecting with backoff until closed on purpose. */
export class Link {
  private ws: WebSocket | null = null; private tries = 0; private done = false; private timer = 0;
  code: string; private secret: boolean; private onMsg: (m: Msg) => void; private onState: (s: 'open' | 'lost' | 'failed') => void;
  constructor(code: string, secret: boolean, onMsg: (m: Msg) => void, onState: (s: 'open' | 'lost' | 'failed') => void) {
    this.code = code; this.secret = secret; this.onMsg = onMsg; this.onState = onState; this.open();
  }
  private open() {
    const q = new URLSearchParams(); if (this.code) q.set('grove', this.code); if (this.secret) q.set('private', 'true');
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/play?${q}`));
    ws.onmessage = (e) => { const m = JSON.parse(e.data) as Msg; if (m.t === 'welcome') { this.tries = 0; this.code = m.world.code; this.onState('open'); } if (m.t === 'full') this.done = true; this.onMsg(m); };
    ws.onclose = () => { if (this.done || this.ws !== ws) return; if (this.tries++ > 7) { this.onState('failed'); return; } this.onState('lost'); this.timer = window.setTimeout(() => this.open(), Math.min(8000, 400 * 2 ** this.tries)); };
  }
  send(m: Msg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.done = true; clearTimeout(this.timer); this.ws?.close(); }
}
