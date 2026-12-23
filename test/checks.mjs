// Heavy checks, split so that node runs one per process.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { genHop, firstStar, launchWindow, tune, DT } from '../src/world.js';
import { play } from './bot.mjs';

const N = +process.env.SOAK || 40;

export const checkHops = part => test(`every hop can be made from either direction (${part + 1}/3)`, () => {
  let hops = 0;
  for (let seed = 1 + part; seed <= N; seed += 3) {
    let from = firstStar(seed), h = 0;
    for (let i = 1; i <= 110; i++) {
      const hop = genHop(seed, i, from, h);
      for (const spin of [1, -1]) {
        // A belt or a moving star only opens some of the time: try a few moments.
        let best = 0;
        for (let t = 0; t < 6 && best < 0.1; t += 0.37) best = Math.max(best, launchWindow(from, hop, spin, tune(i).V, t).width);
        assert.ok(best >= 0.1, `seed ${seed} star ${i} spin ${spin}: window ${best.toFixed(3)}`);
      }
      from = hop.stars[hop.stars.length - 1 - (seed % hop.stars.length)]; h = hop.heading;
      from.held = true; from.x = from.bx; from.y = from.by; hops++;
    }
  }
  assert.ok(hops > 500);
});

export const checkMode = (mode, part = 0, parts = 1) => test(`soak ${mode} ${part + 1}/${parts}: no stuck states, no NaN, no runaway numbers`, () => {
  {
    for (let s = part; s < N; s += parts) {
      let last = '', since = 0, prevScore = 0;
      const { sim } = play({
        seed: s * 37 + 5, mode, sigma: [0.012, 0.04, 0.09, 0.2][s % 4], notice: s % 3 ? 0.8 : 0, maxStars: 150, maxTime: 400,
        onTick(m) {
          for (const v of [m.x, m.y, m.vx, m.vy, m.light, m.score, m.flow, m.slow]) assert.ok(Number.isFinite(v));
          assert.ok(m.light >= 0 && m.light <= 1 && m.flow >= 1 && m.slow > 0 && m.slow <= 1.001);
          assert.ok(m.score >= prevScore); prevScore = m.score;
          if (m.state !== last) { last = m.state; since = 0; } else since += DT;
          if (m.state !== 'orbit') assert.ok(since < 3.6, `${mode} seed ${s}: ${m.state} for ${since}s`);
          if (m.state === 'orbit' && m.orbitT > 1) assert.ok(Math.abs(Math.hypot(m.x - m.cur.x, m.y - m.cur.y) - m.cur.R) < 4, 'settles on the ring');
          m.events.length = 0;
        },
      });
      if (mode === 'rush') assert.ok(sim.over && sim.cause === 'time');
      if (mode === 'zen') assert.ok(!sim.over);
    }
  }
});
