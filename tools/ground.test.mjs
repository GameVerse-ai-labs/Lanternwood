import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LAYOUT, SHRINES, stonePos } from '../client/src/layout.ts';
import { Colliders, WADE_Y, WATER_Y, height, plantTrees, trail } from '../client/src/world/ground.ts';
const trees = plantTrees();
test('the land is the same for every player', () => { assert.deepEqual(plantTrees(), trees); assert.ok(trees.length > 500, `${trees.length} trees`); });
test('shrines and stones stand on dry, fairly level ground', () => { for (const s of SHRINES) for (const [x, z] of [[s.x, s.z], ...(s.kind === 'circle' ? [0, 1, 2].map((i) => stonePos(s, i)) : [])]) { assert.ok(height(x, z) > WATER_Y + 0.4, s.name); assert.ok(Math.abs(height(x, z) - height(s.x, s.z)) < 1.5, s.name); } });
test('the lake holds water and blocks swimming', () => { assert.ok(height(LAYOUT.lake.x, LAYOUT.lake.z) < WADE_Y); });
test('nowhere beside the lake is dry land below the waterline', () => { for (let a = 0; a < 6.28; a += 0.05) { const r = LAYOUT.lake.r + 18; assert.ok(height(LAYOUT.lake.x + Math.cos(a) * r, LAYOUT.lake.z + Math.sin(a) * r) > WATER_Y); } });
test('no tree grows on a trail or in a clearing', () => { for (const t of trees) { assert.ok(trail(t.x, t.z) <= 0.02); assert.ok(SHRINES.every((s) => Math.hypot(t.x - s.x, t.z - s.z) > s.clear)); } });
test('every shrine can be reached on foot from the Heart Tree', () => {
  const c = new Colliders(); trees.forEach((t) => c.add(t.x, t.z, t.r)); const seen = new Set(['0,9']), q = [[0, 9]], ok = (x, z) => { const [a, b] = c.resolve(x, z, 0.36); return Math.hypot(a - x, b - z) < 0.01 && height(x, z) > WADE_Y && Math.hypot(x, z) < 150; };
  while (q.length) { const [x, z] = q.pop(); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + i},${z + j}`; if (!seen.has(k) && ok(x + i, z + j)) { seen.add(k); q.push([x + i, z + j]); } } }
  for (const s of SHRINES) assert.ok(seen.has(`${s.x},${s.z + 3}`), s.name);
});
test('colliders push a player out', () => { const c = new Colliders(); c.add(5, 5, 1); const [x, z] = c.resolve(5.5, 5, 0.4); assert.ok(Math.hypot(x - 5, z - 5) >= 1.399); });
test('name lists and colors are complete', () => { const { first, last } = LAYOUT.names; assert.equal(new Set(first).size, 32); assert.equal(new Set(last).size, 32); assert.equal(LAYOUT.hues.length, 6); });
test('shadow lookups use a form Windows can run', () => { const src = ['env', 'land', 'forest', 'ultra', 'shrines'].map((f) => readFileSync(new URL(`../client/src/world/${f}.ts`, import.meta.url), 'utf8')).join('\n'); assert.match(src, /texture\(uShadow,/); assert.doesNotMatch(src, /texture(Lod|LodOffset|ProjLod)\(uShadow/, 'textureLod on a shadow map fails in Windows vertex shaders'); });
