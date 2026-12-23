// A player with human flaws: anticipates the good moment, presses with timing error,
// notices a bad flight late (or not at all), and lets go of a bend late.
import { Sim, BAR } from '../src/sim.js';
import { trace, tune } from '../src/world.js';
import { makeRng, TAU } from '../src/core.js';

// Best moment to let go during the next lap or so, from steady orbit.
export function bestMoment(sim) {
  const c = sim.cur, R = c.R0, w = (TAU / c.T) * sim.spin, a0 = Math.atan2(sim.y - c.y, sim.x - c.x), V = sim.V;
  const horizon = Math.min(c.T * 1.15, sim.life - 0.1);
  let best = null;
  for (let dt = 0.05; dt < horizon; dt += 1 / 60) {
    const a = a0 + w * dt, cs = Math.cos(a), sn = Math.sin(a), s = sim.spin;
    const r = trace(c.x + cs * R, c.y + sn * R, -sn * s * V, cs * s * V, sim.hop, sim.t + dt, 1.4);
    if (!r.star) continue;
    const cost = Math.max(0, r.b - 5) * 2.5 + dt * 6; // dead centre if it comes round soon enough
    if (!best || cost < best.cost) best = { cost, at: sim.t + dt, b: r.b };
  }
  return best;
}

export function play({ seed, sigma = 0.025, notice = 0.8, react = 0.24, mode = 'drift', maxStars = 400, onTick, teach = false, maxTime = 3600 }) {
  const sim = new Sim({ seed, mode, teach });
  const rng = makeRng(seed ^ 0xabcdef);
  const gauss = () => Math.sqrt(-2 * Math.log(rng() + 1e-9)) * Math.cos(TAU * rng());
  let fireAt = -1, look = 0, aimed = 0, err = 0, bendAt = -1, stopAt = -1, ticks = 0, prev = '';
  while (!sim.over && sim.stats.stars < maxStars && ticks < 120 * maxTime) {
    ticks++;
    if (sim.state !== prev) { prev = sim.state; fireAt = -1; aimed = 0; err = gauss() * sigma; look = sim.t + 0.42; bendAt = -1; stopAt = -1; if (sim.state !== 'fly') sim.release(); }
    if (sim.state === 'orbit') {
      if (sim.t >= look && (fireAt < 0 || (aimed < 2 && fireAt - sim.t > 0.1))) {
        const m = bestMoment(sim); // look once on arrival, and again when the orbit has settled
        if (m) { fireAt = Math.max(sim.t, m.at + err); aimed++; }
        look = sim.t + 0.35;
      }
      if (fireAt >= 0 && sim.t >= fireAt) { sim.press(); sim.release(); if (sim.state === 'orbit') { fireAt = -1; look = sim.t + 0.1; } }
    } else if (sim.state === 'fly') {
      if (bendAt < 0) bendAt = rng() < notice ? sim.t + react * (0.7 + rng() * 0.6) : 1e9;
      const off = () => { // how far off does this flight look to the eye?
        const l = trace(sim.x, sim.y, sim.vx, sim.vy, sim.hop, sim.t, 1.2);
        return l.star ? l.b / l.star.R : 9;
      };
      if (sim.hold) { if (stopAt < 0 && off() < 0.7) stopAt = sim.t + 0.05 + rng() * 0.1; if (stopAt > 0 && sim.t > stopAt) { sim.release(); stopAt = -1; bendAt = sim.t + react; } }
      else if (sim.t > bendAt && sim.light > 0.02 && ticks % 6 === 0 && off() > 0.9) sim.press();
    }
    sim.step();
    onTick?.(sim);
    if (!onTick) sim.events.length = 0;
  }
  return { sim, ticks };
}
