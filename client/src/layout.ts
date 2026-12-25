import data from '../../shared/layout.json' with { type: 'json' };
export type Kind = 'ember' | 'song' | 'circle';
export interface ShrineSpec { id: number; kind: Kind; name: string; x: number; z: number; clear: number; need: number }
export const LAYOUT = data as Omit<typeof data, 'shrines'> & { shrines: ShrineSpec[] };
export const SHRINES = LAYOUT.shrines;
export const HUES = LAYOUT.hues;
/** Matches stone_pos() on the server. */
export function stonePos(s: ShrineSpec, i: number): [number, number] {
  const a = (i * Math.PI * 2) / 3 + s.id;
  return [s.x + Math.cos(a) * LAYOUT.stoneRadius, s.z + Math.sin(a) * LAYOUT.stoneRadius];
}
