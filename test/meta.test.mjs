import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; }, removeItem(k) { delete this.d[k]; } };
const { load, save, settle, goal, goalNow, buy, rank, xpFor, melody, pack, curl, nameOf } = await import('../src/meta.js');
const { COMETS } = await import('../src/looks.js');

const run = (o = {}, mode = 'drift') => ({ mode, score: 0, t: 60, cause: 'void', path: Array.from({ length: (o.stars ?? 8) + 1 }, (_, i) => ({ x: i * 200, y: (i % 3) * 80, h: i % 2, e: 0 })), ...o.sim, score: o.score ?? 40,
  stats: { stars: 8, hearts: 4, streak: 3, dust: 9, flow: 5, novas: 0, embers: 0, wishes: 0, grazes: 0, saves: 0, rewinds: 0, region: 0, ...o } });

test('a run is banked: bests, stardust, goals, rank, atlas', () => {
  const m = load(), r = settle(m, run({ score: 77 }), { day: '2026-01-01' });
  assert.equal(m.best.drift, 77); assert.ok(r.newBest); assert.equal(m.xp, 8); assert.equal(m.atlas.length, 1);
  assert.ok(r.goals.some(g => g.text.startsWith('Catch 5 stars'))); assert.equal(m.dust, r.dust);
  assert.deepEqual(load().best, m.best);
});
test('goals never repeat, never ask for what was already done, and never run out', () => {
  const m = load(); let last = 0;
  for (let i = 0; i < 400; i++) {
    settle(m, run({ stars: 30 + i, hearts: 20, streak: 2 + (i >> 4), dust: 30, flow: 3 + (i >> 3), novas: i % 7, embers: 1, wishes: 1, grazes: 3, saves: 1, region: Math.min(6, i >> 4), score: 60 * i }), { day: 'x' });
    assert.equal(new Set(m.goals).size, 3); for (const g of m.goals) { assert.ok(goalNow(m, g) < goal(g).n, goal(g).text); if (goal(g).how === 'run' && !(goalNow(m, g))) assert.ok((m.top[goal(g).stat] || 0) < goal(g).n); }
    assert.ok(m.goalNext >= last); last = m.goalNext;
  }
  assert.ok(m.atlas.length <= 24); assert.ok(JSON.stringify(m).length < 200000, 'the save stays small');
});
test('zen changes no best, no goal and no record', () => {
  const m = load(), g = [...m.goals], b = { ...m.best }, l = m.life.streak; settle(m, run({ streak: 999, score: 9e9 }, 'zen'));
  assert.deepEqual(m.goals, g); assert.deepEqual(m.best, b); assert.equal(m.life.streak, l);
});
test('comets cannot be bought twice or on credit', () => {
  const m = load(), c = COMETS.find(q => q.cost > 0); m.dust = c.cost - 1; m.owned = ['spark'];
  assert.equal(buy(m, c), false); m.dust = c.cost; assert.equal(buy(m, c), true); assert.equal(m.dust, 0); assert.equal(buy(m, c), false);
});
test('a damaged save does not stop the game', () => {
  for (const bad of ['', '{', '[]', '{"best":5,"goals":"x","dust":"9"}', '{"set":{"music":0}}']) { localStorage.setItem('spacebar3', bad); const m = load(); assert.equal(m.goals.length, 3); assert.equal(typeof m.dust, 'number'); assert.equal(m.best.drift, 0); save(m); }
});
test('ranks climb and every star counts', () => { let p = 0; for (let l = 1; l < 60; l++) { assert.ok(xpFor(l) > p); p = xpFor(l); } assert.equal(rank(0).level, 1); assert.ok(rank(5000).level > 20); });
test('daily keeps the best ghost of today only', () => {
  localStorage.removeItem('spacebar3'); const m = load(); settle(m, run({ score: 50 }, 'daily'), { day: '2026-01-01', ghost: [1, 2] }); settle(m, run({ score: 20 }, 'daily'), { day: '2026-01-01', ghost: [3, 4] });
  assert.deepEqual(m.days['2026-01-01'].ghost, [1, 2]); settle(m, run({ score: 5 }, 'daily'), { day: '2026-01-02', ghost: [5, 6] }); assert.equal(m.days['2026-01-01'].ghost, undefined);
});
test('names, melodies and packed paths hold for any length', () => { for (const n of [1, 2, 6, 90, 91, 700]) { const p = run({ stars: n }).path; assert.match(nameOf(p), /^The \w+ \w+$/); assert.equal(melody(p).length, p.length); assert.ok(pack(p).length <= 92); const c = curl(p); assert.equal(c.length, p.length); assert.ok(c.every(q => Number.isFinite(q.x + q.y))); assert.ok(Math.hypot(c.at(-1).x - p.at(-1).x, c.at(-1).y - p.at(-1).y) < 1e-6); assert.ok(melody(c).every(v => v >= 0 && v <= 13)); } });
