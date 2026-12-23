import test from 'node:test';
import assert from 'node:assert/strict';
import { play } from './bot.mjs';
import { GOALS, goal } from '../src/meta.js';

test('everything a goal asks for happens to ordinary players', () => {
  const runs = Array.from({ length: 60 }, (_, s) => play({ seed: s * 7 + 1, sigma: s % 2 ? 0.04 : 0.012, notice: 0.8, maxStars: 200, maxTime: 400 }).sim);
  const sum = {}, top = {};
  for (const r of runs) for (const [k, v] of Object.entries({ ...r.stats, score: r.score })) { sum[k] = (sum[k] || 0) + v; top[k] = Math.max(top[k] || 0, v); }
  const late = new Set(['Reach Deep Field', 'Score 3,000 in a run', 'Reach flow ×20']); // the far end: only the best run of many
  for (const g of GOALS) {
    assert.ok(g.stat in sum, `${g.text}: nothing counts ${g.stat}`);
    if (g.how === 'all') assert.ok((sum[g.stat] / runs.length) * 80 >= g.n, `${g.text}: ${(sum[g.stat] / runs.length).toFixed(2)} a run is too rare`);
    else if (!late.has(g.text)) assert.ok(top[g.stat] >= g.n, `${g.text}: best of 60 runs was ${top[g.stat]}`);
  }
  for (let i = GOALS.length; i < GOALS.length + 40; i++) assert.ok(goal(i).stat in sum);
});
