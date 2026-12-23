import { TAU, clamp, lerp, mod, makeRng } from './core.js';

// ---------------------------------------------------------------- regions
// A new place every twelve stars. Each one adds a single new idea.
export const REGION_LEN = 12;
export const REGIONS = [
  { name: 'Nightwater', line: 'still stars' },
  { name: 'The Giants', line: 'planets bend your path' },
  { name: 'The Drifters', line: 'nothing stays put' },
  { name: 'The Belts', line: 'wait for the gap' },
  { name: 'The Pulsars', line: 'rings that breathe' },
  { name: 'The Maw', line: 'nothing rewinds a black hole' },
  { name: 'Deep Field', line: 'everything at once' },
];
const ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];
export const regionOf = i => Math.floor(i / REGION_LEN);
export function regionInfo(r) {
  if (r < 6) return REGIONS[r];
  const n = r - 5;
  return { name: 'Deep Field' + (ROMAN[n] ?? ' ' + n), line: REGIONS[6].line };
}

// ---------------------------------------------------------------- difficulty
// Everything eases towards a ceiling, so late stars are hard but never absurd.
export function tune(i) {
  const d = 1 - Math.exp(-i / 52);
  return {
    d,
    R: lerp(66, 45, d),
    gap: lerp(268, 380, d),
    V: lerp(430, 620, d),
    T: lerp(3.0, 1.8, d),
    guide: lerp(1, 0.45, clamp((i - 6) / 40, 0, 1)),
    life: i < 6 ? Infinity : lerp(5.2, 2.6, d), // laps before the star burns out
  };
}

// ---------------------------------------------------------------- stars
function makeStar(i, x, y, rng, kind = 'star') {
  const t = tune(i);
  let R = t.R * rng.range(0.92, 1.1);
  if (kind === 'beacon') R = t.R * 1.24;
  if (kind === 'ember') R = t.R * 0.74;
  const T = t.T * rng.range(0.92, 1.1) * (kind === 'ember' ? 0.88 : 1);
  return {
    i, kind, x, y, bx: x, by: y, R, R0: R,
    heart: Math.max(16, R * 0.32),
    T, life: t.life * T,
    mv: null, pulse: null, belt: null, motes: [],
    seed: rng(), held: false,
  };
}

// Where a star is, and how big, at time t. Closed form so the aim line can look ahead.
export function locate(s, t, out) {
  if (s.held) { out.x = s.x; out.y = s.y; out.R = s.R; return out; }
  const k = s.mv ? Math.sin(s.mv.w * t + s.mv.ph) : 0;
  out.x = s.bx + (s.mv ? s.mv.ax * k : 0);
  out.y = s.by + (s.mv ? s.mv.ay * k : 0);
  out.R = s.pulse ? s.R0 * (1 + s.pulse.a * Math.sin(s.pulse.w * t + s.pulse.ph)) : s.R0;
  return out;
}
export const placeStar = (s, t) => locate(s, t, s);

export const BELT_GAP = 20;
export const beltRadius = s => s.R + BELT_GAP;
export function beltBlocks(belt, angle, t) {
  const a = mod(angle - belt.a0 - belt.w * t, TAU / belt.n);
  return a < belt.half * 2;
}

// ---------------------------------------------------------------- physics
export const DT = 1 / 120;
export const CAPTURE_PAD = 7;
export const COMET_R = 5;

export function pull(bodies, p, dt) {
  for (const b of bodies) {
    const dx = b.x - p.x, dy = b.y - p.y;
    const r2 = dx * dx + dy * dy, F2 = b.field * b.field;
    if (r2 >= F2) continue;
    const r = Math.sqrt(r2) || 1e-6;
    const f = 1 - r2 / F2;
    const a = (b.gm / Math.max(r2, b.body * b.body * 0.5)) * f * f;
    p.vx += (dx / r) * a * dt;
    p.vy += (dy / r) * a * dt;
  }
}

// Fly an un-steered path. Returns what it meets: a star, a body, a belt, or nothing.
// Runs many times a frame, so it allocates nothing but its small result.
const probe = { x: 0, y: 0, vx: 0, vy: 0 };
const at = { x: 0, y: 0, R: 0 };
export function trace(x, y, vx, vy, hop, t, maxT, pts = null, every = 4) {
  const p = probe, res = { star: null, b: 0, end: 'void', time: maxT };
  p.x = x; p.y = y; p.vx = vx; p.vy = vy;
  const n = Math.ceil(maxT / DT);
  for (let k = 0; k < n; k++) {
    if (hop.bodies.length) pull(hop.bodies, p, DT);
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    t += DT;
    if (pts && k % every === 0) pts.push(p.x, p.y);
    for (const b of hop.bodies) {
      if (Math.hypot(p.x - b.x, p.y - b.y) < b.body + COMET_R * 0.6) { res.end = b.type; res.time = k * DT; return res; }
    }
    for (const s of hop.stars) {
      locate(s, t, at);
      const rx = p.x - at.x, ry = p.y - at.y, r2 = rx * rx + ry * ry;
      if (s.belt) {
        const rb = at.R + BELT_GAP, r = Math.sqrt(r2);
        if (r < rb && r > at.R + CAPTURE_PAD && rx * p.vx + ry * p.vy < 0 &&
            beltBlocks(s.belt, Math.atan2(ry, rx), t)) { res.end = 'belt'; res.time = k * DT; return res; }
      }
      const rc = at.R + CAPTURE_PAD;
      if (r2 <= rc * rc) {
        res.star = s; res.end = 'star'; res.time = k * DT;
        res.b = Math.abs(rx * p.vy - ry * p.vx) / Math.hypot(p.vx, p.vy);
        return res;
      }
    }
  }
  return res;
}

// The widest arc of launch angles (radians) that reaches a star, for one spin.
export function launchWindow(from, hop, spin, V, t = 0, N = 90) {
  const hits = new Array(N);
  let mid = -1, best = 0, bestB = 1e9;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * TAU, c = Math.cos(a), s = Math.sin(a);
    const r = trace(from.x + c * from.R0, from.y + s * from.R0, -s * spin * V, c * spin * V, hop, t, 1.6);
    hits[k] = !!r.star;
    if (r.star && r.b < bestB) { bestB = r.b; mid = a; }
  }
  let run = 0;
  for (let k = 0; k < N * 2; k++) {
    run = hits[k % N] ? run + 1 : 0;
    best = Math.max(best, Math.min(run, N));
  }
  return { width: (best / N) * TAU, angle: mid, b: bestB };
}

// ---------------------------------------------------------------- generation
// Which idea a hop uses. New ideas are common in their own region, then keep turning up.
function pickFeatures(i, rng) {
  const r = regionOf(i), k = i % REGION_LEN;
  const f = { planet: false, move: false, belt: false, pulse: false, hole: false, ember: false };
  if (i < 3 || k === 0) return f;
  const own = p => k === 1 || rng.chance(p);
  if (r === 1) f.planet = own(0.7);
  else if (r === 2) f.move = own(0.75);
  else if (r === 3) f.belt = own(0.65);
  else if (r === 4) f.pulse = own(0.7);
  else if (r === 5) f.hole = own(0.5);
  else if (r >= 6) {
    const pool = ['planet', 'move', 'belt', 'pulse', 'hole'];
    f[rng.pick(pool)] = true;
    if (rng.chance(0.35)) f[rng.pick(pool)] = true;
  }
  if (r >= 2 && r < 6 && !f.belt && !f.pulse && !f.hole && !f.move && rng.chance(0.35)) {
    f[rng.pick(['planet', 'move', 'belt', 'pulse'].slice(0, r))] = true;
  }
  if (f.hole) f.planet = false;
  if (f.belt) f.pulse = false; // a breathing ring inside a belt is unreadable
  if (i > 5 && !f.planet && !f.hole && !f.belt && rng.chance(0.2)) f.ember = true;
  return f;
}

function addBody(hop, from, star, i, rng, type) {
  const V = tune(i).V;
  const hole = type === 'hole';
  const body = hole ? 19 : rng.range(25, 38);
  const side = rng.sign(), at = rng.range(0.42, 0.58);
  const dx = star.bx - from.x, dy = star.by - from.y, L = Math.hypot(dx, dy);
  const nx = -dy / L, ny = dx / L;
  let off = body + rng.range(6, 34);
  const bend = hole ? rng.range(0.34, 0.46) : rng.range(0.18, 0.32);
  for (let tries = 0; tries < 9; tries++, off += 13) {
    const b = {
      type, body, seed: rng(),
      x: from.x + dx * at + nx * side * off,
      y: from.y + dy * at + ny * side * off,
      field: hole ? 150 : body * 3.7,
      gm: (bend * 74 * V * V) / 2,
      minD: 1e9, grazed: false,
    };
    // Never let a planet sit on either orbit.
    if (Math.hypot(b.x - from.x, b.y - from.y) < from.R0 + body + 16) continue;
    if (Math.hypot(b.x - star.bx, b.y - star.by) < star.R0 + body + 14) continue;
    hop.bodies = [b];
    const need = 0.6 * 2 * Math.asin(star.R0 / L);
    if (launchWindow(from, hop, 1, V).width >= need && launchWindow(from, hop, -1, V).width >= need) return true;
  }
  hop.bodies = [];
  return false;
}

function addMotes(hop, from, star, i, rng) {
  const V = tune(i).V;
  if (rng.chance(0.22) && i > 4) {
    // Greedy motes: they sit on the orbit, so taking them all burns your bar.
    const a0 = rng() * TAU;
    for (let k = 0; k < 3; k++) {
      const a = a0 + k * 0.42;
      star.motes.push({ a, on: true, x: 0, y: 0, orbit: true });
    }
    return;
  }
  if (!rng.chance(i < 3 ? 1 : 0.62)) return;
  const w = launchWindow(from, hop, rng.sign(), V, 0, 72);
  if (w.angle < 0) return;
  // Re-fly the best line and drop lights on it.
  for (const spin of [1, -1]) {
    const c = Math.cos(w.angle), s = Math.sin(w.angle);
    const pts = [];
    const r = trace(from.x + c * from.R0, from.y + s * from.R0, -s * spin * V, c * spin * V, hop, 0, 1.6, pts, 1);
    if (!r.star || Math.abs(r.b - w.b) > 1) continue;
    const n = pts.length / 2;
    for (const f of [0.5, 0.64, 0.78]) {
      const k = Math.floor(n * f) * 2;
      hop.motes.push({ x: pts[k], y: pts[k + 1], on: true });
    }
    return;
  }
}

// The next hop: one star to reach, sometimes a second, harder one, plus whatever is in the way.
export function genHop(seed, i, from, heading) {
  const rng = makeRng((seed ^ Math.imul(i, 0x9e3779b1)) >>> 0);
  const t = tune(i), f = pickFeatures(i, rng);
  const beacon = i % REGION_LEN === 0;
  const spread = beacon ? 0.25 : lerp(0.5, 1.0, t.d);
  const h = clamp(heading * 0.35 + rng.range(-spread, spread), -1.05, 1.05);
  const gap = (t.gap + rng.range(-18, 26)) * (f.planet || f.hole ? 1.12 : 1);
  // About one star in fifteen grants a wish. Nobody knows which wish.
  const kind = beacon ? 'beacon' : i > 6 && rng.chance(0.07) ? 'wish' : 'star';
  const star = makeStar(i, from.x + Math.cos(h) * gap, from.y + Math.sin(h) * gap, rng, kind);
  if (kind === 'wish') { const g = rng(); star.gift = g < 0.45 ? 'dust' : g < 0.7 ? 'nova' : g < 0.9 ? 'echo' : 'riches'; }
  const hop = { i, stars: [star], bodies: [], motes: [], heading: h };

  if (f.move) {
    const a = h + Math.PI / 2 + rng.range(-0.5, 0.5), amp = rng.range(26, 52);
    star.mv = { ax: Math.cos(a) * amp, ay: Math.sin(a) * amp, w: rng.range(1.0, 1.7), ph: rng() * TAU };
  }
  if (f.pulse) star.pulse = { a: 0.26, w: rng.range(1.9, 2.8), ph: rng() * TAU };
  if (f.belt) {
    const n = rng.chance(0.5) ? 2 : 3;
    star.belt = { n, half: (TAU / n) * rng.range(0.2, 0.27), w: rng.sign() * rng.range(0.7, 1.25), a0: rng() * TAU };
  }
  if (f.planet) addBody(hop, from, star, i, rng, 'planet');
  if (f.hole) addBody(hop, from, star, i, rng, 'hole');
  if (f.ember) {
    const a = h + rng.sign() * rng.range(0.8, 1.05);
    const e = makeStar(i, from.x + Math.cos(a) * gap * 1.02, from.y + Math.sin(a) * gap * 1.02, rng, 'ember');
    hop.stars.push(e);
  }
  if (!f.move) addMotes(hop, from, star, i, rng);
  return hop;
}

export function firstStar(seed) {
  const rng = makeRng(seed ^ 0x5bd1e995);
  const s = makeStar(0, 0, 0, rng);
  s.held = true;
  return s;
}
