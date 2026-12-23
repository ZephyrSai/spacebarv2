// Small shared helpers. No DOM, no WebGL: the simulation must run in Node too.
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const mod = (a, n) => ((a % n) + n) % n;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
export const wrapPi = a => { a = mod(a + Math.PI, TAU); return a - Math.PI; };

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

// mulberry32: tiny, fast, good enough, and the same on every machine.
export function makeRng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.chance = p => r() < p;
  r.sign = () => (r() < 0.5 ? -1 : 1);
  r.pick = list => list[Math.floor(r() * list.length)];
  return r;
}
