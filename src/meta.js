import { hash, makeRng, clamp } from './core.js';
import { COMETS } from './looks.js';

// What survives a run: bests, stardust, goals, rank, comets, constellations.
const KEY = 'spacebar3';
const FRESH = {
  v: 1, best: { drift: 0, daily: 0, rush: 0 }, far: 0, dust: 0, xp: 0, runs: 0, taught: false,
  owned: ['spark'], comet: 'spark', goals: [0, 1, 2], goalNext: 3, prog: {}, life: {}, top: {},
  days: {}, atlas: [], seen: { region: 0 },
  set: { music: 0.7, fx: 0.8, buzz: true, calm: null, saver: false, full: true },
};
export function load() {
  let s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* private mode: play without a memory */ }
  const m = structuredClone(FRESH);
  for (const k in m) if (s[k] !== undefined && typeof s[k] === typeof m[k]) m[k] = Array.isArray(m[k]) || typeof m[k] !== 'object' ? s[k] : { ...m[k], ...s[k] };
  return m;
}
export function save(m) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* full or blocked */ } }
export function wipe() { try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ } }

export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daySeed = day => hash('spacebar ' + day);

// ---------------------------------------------------------------- goals: three at a time, always one nearly done
// run: best within one run.  all: added up over runs.
const G = (text, stat, n, how = 'run') => ({ text, stat, n, how });
export const GOALS = [
  G('Catch 5 stars in a run', 'stars', 5), G('Go through 5 hearts', 'hearts', 5, 'all'), G('Gather 15 stardust', 'dust', 15, 'all'),
  G('Chain 2 hearts in a row', 'streak', 2), G('Reach The Giants', 'region', 1), G('Score 50 in a run', 'score', 50),
  G('Ignite Nova', 'novas', 1), G('Save a miss by bending', 'saves', 1, 'all'), G('Skim 3 planets', 'grazes', 3, 'all'),
  G('Reach flow ×6', 'flow', 6), G('Catch a golden ember', 'embers', 1, 'all'), G('Catch 100 stars', 'stars', 100, 'all'),
  G('Chain 4 hearts in a row', 'streak', 4), G('Reach The Drifters', 'region', 2), G('Score 150 in a run', 'score', 150),
  G('Find a wishing star', 'wishes', 1, 'all'), G('Gather 25 stardust in a run', 'dust', 25), G('Skim 3 planets in a run', 'grazes', 3),
  G('Ignite Nova twice in a run', 'novas', 2), G('Go through 100 hearts', 'hearts', 100, 'all'), G('Reach flow ×12', 'flow', 12),
  G('Reach The Belts', 'region', 3), G('Score 400 in a run', 'score', 400), G('Catch 5 embers', 'embers', 5, 'all'),
  G('Chain 6 hearts in a row', 'streak', 6), G('Catch 10 wishing stars', 'wishes', 10, 'all'), G('Reach The Pulsars', 'region', 4),
  G('Catch 500 stars', 'stars', 500, 'all'), G('Score 1,000 in a run', 'score', 1000), G('Reach flow ×20', 'flow', 20),
  G('Reach The Maw', 'region', 5), G('Skim 30 planets', 'grazes', 30, 'all'), G('Chain 9 hearts in a row', 'streak', 9),
  G('Reach Deep Field', 'region', 6), G('Score 3,000 in a run', 'score', 3000), G('Ignite Nova 5 times in a run', 'novas', 5),
];
// After the list runs out, goals keep coming, a little bigger each time.
export function goal(i) {
  if (i < GOALS.length) return GOALS[i];
  const k = i - GOALS.length, n = 1 + Math.floor(k / 4);
  return [G(`Score ${(2000 + n * 1000).toLocaleString('en')} in a run`, 'score', 2000 + n * 1000), G(`Catch ${n * 300} stars`, 'stars', n * 300, 'all'), G(`Go through ${n * 120} hearts`, 'hearts', n * 120, 'all'), G(`Chain ${8 + n} hearts in a row`, 'streak', 8 + n)][k % 4];
}
export const goalReward = i => 10 + Math.min(40, Math.floor(i / 3) * 4);
export function goalNow(m, i, run) { const g = goal(i); const base = m.prog[i] || 0; return Math.min(g.n, g.how === 'all' ? base + (run?.[g.stat] || 0) : Math.max(base, run?.[g.stat] || 0)); }

// ---------------------------------------------------------------- rank: every star ever caught counts, so no run is wasted
const RANKS = ['Drifter', 'Lamplighter', 'Stargazer', 'Navigator', 'Pathfinder', 'Tidecaller', 'Skywright', 'Cartographer', 'Lightkeeper', 'Voyager', 'Constellar', 'Astronomer', 'Luminary', 'Celestial'];
export const xpFor = l => Math.round(12 * Math.pow(l, 1.65)); // total needed to reach level l
export function rank(xp) { let l = 0; while (xp >= xpFor(l + 1)) l++; const a = xpFor(l), b = xpFor(l + 1); return { level: l + 1, name: RANKS[Math.min(RANKS.length - 1, Math.floor(l / 2))], k: (xp - a) / (b - a), left: b - xp }; }

// ---------------------------------------------------------------- a name for the shape you drew
const ADJ = 'Patient Sleeping Crooked Laughing Silver Wandering Quiet Burning Hollow Drowsy Salted Velvet Restless Gentle Forgotten Lantern Northern Tangled Brave Thirsty Paper Winter Copper Dancing Barefoot Stubborn Moonlit Runaway Humming Little Midnight Golden Broken Curious Lonely Rising Tilted Whispering Untamed Sunken'.split(' ');
const NOUN = 'Heron Kettle Fox Ladder Whale Lantern Tiger Harp Anchor Peacock Kite Otter Compass Spider Bridge Elephant Fiddle Swan Key Dragonfly Boat Crane Mountain Serpent Bell Rabbit Archer Loom Feather Lion Teacup Oar Mongoose Umbrella Cobra Bicycle Turtle Plough Sparrow Weaver Stag Comb River Goat Needle Drum Lotus Hourglass'.split(' ');
export function nameOf(path) { let h = 17; for (const p of path) h = (Math.imul(h, 31) + Math.round(p.x) * 7 + Math.round(p.y)) >>> 0; const r = makeRng(h); r(); return `The ${r.pick(ADJ)} ${r.pick(NOUN)}`; }

// A run always travels forwards, so its raw path is a long, flat line. Exaggerating every turn folds the same
// stars and the same turns into a constellation. It folds towards the last star.
export function curl(path) {
  const amp = clamp(1.9 + path.length / 60, 2, 3.4), out = path.slice(0, 1).map(p => ({ x: p.x, y: p.y, h: p.h, e: p.e }));
  for (let i = 1; i < path.length; i++) {
    const p = path[i], q = path[i - 1], o = out[i - 1], dx = p.x - q.x, dy = p.y - q.y, L = Math.hypot(dx, dy), a = clamp(Math.atan2(dy, dx) * amp, -2.7, 2.7);
    out.push({ x: o.x + Math.cos(a) * L, y: o.y + Math.sin(a) * L, h: p.h, e: p.e });
  }
  const A = path.at(-1), B = out.at(-1), sx = A.x - B.x, sy = A.y - B.y; for (const p of out) { p.x += sx; p.y += sy; }
  return out;
}

// A note for each star: turning up climbs, turning down falls, hearts ring higher.
export function melody(path) { let n = 4; return path.map((p, i) => { if (i) { const q = path[i - 1], a = Math.atan2(p.y - q.y, p.x - q.x); n = clamp(n + Math.round(a * 1.3 - (n - 6) * 0.15) + (p.h ? 1 : 0), 0, 13); } return n; }); }

// The next goal worth having: what you have already done in a single run is not a goal.
function nextGoal(m) { let i = m.goalNext, n = 0; for (; n < 60; n++, i++) { const g = goal(i); if (g.how === 'all' || (m.top[g.stat] || 0) < g.n) break; } m.goalNext = i + 1; return i; }

const STEP_CAP = 90;
export function pack(path) { // keep every star up to a limit, then thin out evenly
  const k = Math.max(1, Math.ceil(path.length / STEP_CAP));
  return path.filter((_, i) => i % k === 0 || i === path.length - 1).map(p => [Math.round(p.x), Math.round(p.y), p.e ? 2 : p.h]);
}

// ---------------------------------------------------------------- settle a finished run
export function settle(m, sim, extra = {}) {
  const st = { ...sim.stats, score: sim.score }, out = { goals: [], unlocked: [], newBest: false, dust: st.dust, levelUp: false };
  const mode = sim.mode;
  m.runs++;
  out.rank0 = rank(m.xp);
  if (mode !== 'zen') {
    out.prev = m.best[mode] || 0;
    if (sim.score > out.prev) { m.best[mode] = sim.score; out.newBest = true; }
    m.far = Math.max(m.far, st.stars);
  }
  m.xp += st.stars;
  for (const k of ['stars', 'hearts', 'grazes', 'novas', 'embers', 'wishes', 'saves', 'rewinds']) m.life[k] = (m.life[k] || 0) + st[k];
  if (mode !== 'zen') for (const k of ['region', 'flow', 'streak']) m.life[k] = Math.max(m.life[k] || 0, st[k]);
  m.life.time = (m.life.time || 0) + sim.t;
  if (mode !== 'zen') for (const k in st) if (typeof st[k] === 'number') m.top[k] = Math.max(m.top[k] || 0, st[k]);
  m.goals = m.goals.map(i => {
    if (mode === 'zen') return i;
    const v = goalNow(m, i, st), g = goal(i);
    if (v >= g.n) { delete m.prog[i]; const r = goalReward(i); out.goals.push({ text: g.text, r }); out.dust += r; return nextGoal(m); }
    if (v) m.prog[i] = v; return i;
  });
  out.rank1 = rank(m.xp);
  if (out.rank1.level > out.rank0.level) { out.levelUp = true; out.dust += 10 + out.rank1.level * 2; }
  if (mode === 'daily') {
    const d = m.days[extra.day] ||= { best: 0, n: 0, stars: 0 };
    if (!d.n) { out.firstToday = true; out.dust += 10; }
    d.n++; if (sim.score >= d.best) { d.best = sim.score; d.stars = st.stars; if (extra.ghost) d.ghost = extra.ghost; }
    const keys = Object.keys(m.days).sort(); while (keys.length > 60) delete m.days[keys.shift()];
    for (const k of keys) if (k !== extra.day) delete m.days[k]?.ghost; // ghosts are bulky: today's is enough
  }
  m.dust += out.dust;
  for (const c of COMETS) if (c.feat && !m.owned.includes(c.id) && Object.entries(c.feat).every(([k, n]) => (m.life[k] || 0) >= n)) { m.owned.push(c.id); out.unlocked.push(c); }
  out.name = nameOf(sim.path);
  if (mode !== 'zen' && st.stars >= 5) {
    const a = { name: out.name, score: sim.score, mode, day: today(), p: pack(curl(sim.path)) };
    m.atlas.push(a); m.atlas.sort((p, q) => q.score - p.score); m.atlas.length = Math.min(m.atlas.length, 24);
    out.kept = m.atlas.includes(a);
  }
  out.nextComet = COMETS.find(c => c.cost > 0 && !m.owned.includes(c.id));
  save(m);
  return out;
}
export function buy(m, c) { if (m.owned.includes(c.id) || c.feat || m.dust < c.cost) return false; m.dust -= c.cost; m.owned.push(c.id); m.comet = c.id; save(m); return true; }
