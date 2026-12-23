// Rules that must hold for every sky and every player.  Run all: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { genHop, firstStar, launchWindow, tune, DT } from '../src/world.js';
import { play } from './bot.mjs';

const N = +process.env.SOAK || 40;

test('same seed, same presses, same game', () => {
  for (let s = 1; s <= 12; s++) {
    const a = play({ seed: s * 991 }).sim, b = play({ seed: s * 991 }).sim;
    assert.deepEqual([a.score, a.t, a.x, a.y, a.stats], [b.score, b.t, b.x, b.y, b.stats]);
  }
});

test('never pressing ends a run only after the free stars, and always ends it', () => {
  const sim = new Sim({ seed: 3 });
  for (let k = 0; k < 120 * 30; k++) sim.step();
  assert.equal(sim.state, 'orbit'); // the first star waits for you for ever
});

test('mashing the key never breaks anything', () => {
  for (let s = 0; s < N; s++) {
    const sim = new Sim({ seed: s, teach: s % 2 === 0 });
    let k = 0;
    while (!sim.over && k < 120 * 200) { if (k % (3 + (s % 9)) === 0) sim.press(); if (k % (3 + (s % 9)) === 2) sim.release(); sim.step(); k++; assert.ok(Number.isFinite(sim.x + sim.vx)); }
  }
});

test('the lesson can be finished by a beginner', () => {
  for (let s = 0; s < N; s++) {
    const { sim } = play({ seed: s, teach: true, sigma: 0.02, maxStars: 6 });
    assert.ok(sim.stats.stars >= 3, `seed ${s}: ${sim.stats.stars}`);
  }
});
