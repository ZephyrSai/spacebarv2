// How far do players of different skill get? Run after touching any number in world.js or sim.js.
// One process per skill level.  node test/balance.mjs [runs]
import { fork } from 'node:child_process';
import { play } from './bot.mjs';
const SKILLS = [['first-timer', 0.11, 0.35, 0.4], ['casual', 0.07, 0.6, 0.32], ['regular', 0.045, 0.75, 0.26], ['good', 0.028, 0.85, 0.22], ['expert', 0.015, 0.95, 0.19]];
const N = +process.argv[2] || 100;
if (process.argv[3] === undefined) {
  const out = await Promise.all(SKILLS.map((_, i) => new Promise(ok => { fork(new URL(import.meta.url), [N, i]).on('message', ok); })));
  out.forEach(l => console.log(l));
} else {
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
  const [name, sigma, notice, react] = SKILLS[+process.argv[3]];
  const r = [], sc = [], causes = {}; const T = { novas: 0, hearts: 0, stars: 0, flow: 0, dust: 0, t: 0 };
  for (let s = 0; s < N; s++) {
    const { sim } = play({ seed: s * 7919 + 13, sigma, notice, react });
    r.push(sim.stats.stars); sc.push(sim.score); causes[sim.cause || 'cap'] = (causes[sim.cause || 'cap'] || 0) + 1;
    for (const k of ['novas', 'hearts', 'stars', 'flow', 'dust']) T[k] += sim.stats[k];
    T.t += sim.t;
  }
  r.sort((a, b) => a - b); sc.sort((a, b) => a - b);
  process.send([name.padEnd(12), 'stars p10/50/90', q(r, .1), q(r, .5), q(r, .9), '| score', q(sc, .5), q(sc, .9), '| heart%', (100 * T.hearts / T.stars).toFixed(0),
    '| nova', (T.novas / N).toFixed(1), '| flow', (T.flow / N).toFixed(0), '| dust', (T.dust / N).toFixed(0), '| s/run', (T.t / N).toFixed(0), JSON.stringify(causes)].join(' '), () => process.exit());
}
