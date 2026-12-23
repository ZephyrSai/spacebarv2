// Browser checks. Open /?lab and run: const lab = await import('./test/lab.js')
// Everything runs through the real page (loop, picture, interface, sound), on a clock this file owns.
const sb = () => window.__sb, $ = id => document.getElementById(id);
export const errors = [];
addEventListener('error', e => errors.push(e.message));
addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
addEventListener('blur', e => e.stopImmediatePropagation(), true); // tools steal focus; the game would pause
sb().meta.set.full = false;

// Lets go when the predicted path passes within `k` of the heart's radius.
export const fly = (k = 0.5) => s => { if (s.state === 'orbit' && s.orbitT > 0.25) { const l = s.look(); if (l.star && l.b < l.star.heart * k) { s.press(); s.release(); } } };
// Lets go when the path reaches nothing at all.
export const miss = s => { if (s.state === 'orbit' && s.orbitT > 0.3) { const l = s.look(); if (!l.star && !l.body) { s.press(); s.release(); } } };
export const until = (test, pilot, max = 60, step = 0.05) => { for (let t = 0; t < max; t += step) { if (test(sb().sim)) return true; sb().advance(step, pilot); } return test(sb().sim); };
export const die = () => { until(s => s.state === 'dead', miss, 60); return sb().sim.cause; };

// Overlaps, clipped text and things off the screen, for whatever is showing.
export function layout() {
  const bad = [], W = innerWidth, H = innerHeight, seen = [];
  for (const el of document.querySelectorAll('button,h1,h2,h3,p,#score,#flow,#clock,.bar,.set,dd,dt,small,#hint.on,#place.on b')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[aria-hidden=true]') && !el.closest('#hud')) continue;
    if (document.body.dataset.sheet && !el.closest('#sheet')) continue;
    let r = el.getBoundingClientRect(); if (/^(score|flow|clock|modeLine)$/.test(el.id)) { const g = document.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect(); } if (!r.width || !el.textContent.trim() && !el.querySelector('svg')) continue;
    const n = el.id || el.className || el.tagName, inSheet = el.closest('#sheetB');
    if (r.left < -1 || r.right > W + 1 || (!inSheet && (r.top < -1 || r.bottom > H + 1))) bad.push(`${n} off screen ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') bad.push(`${n} clipped: ${el.textContent.trim().slice(0, 30)}`);
    if (el.tagName === 'BUTTON' && matchMedia('(pointer:coarse)').matches && r.height < 40) bad.push(`${n} only ${Math.round(r.height)} px tall`);
    if (!inSheet) { for (const [o, q, m] of seen) if (!o.contains(el) && !el.contains(o) && r.left < q.right - 2 && r.right > q.left + 2 && r.top < q.bottom - 2 && r.bottom > q.top + 2) bad.push(`${n} overlaps ${m}`); seen.push([el, r, n]); }
  }
  return bad;
}

// Plays the whole page at random, fast: runs, pauses, sheets, restarts, a clumsy or a good pilot. Resolves to what broke.
export async function soak(seconds = 300, seed = 1) {
  let a = seed; const rnd = () => (a = (a * 48271) % 2147483647) / 2147483647, S = sb(), bad = new Set(), n = { runs: 0, finals: 0, pauses: 0, sheets: 0, stars: 0 }, modes = ['drift', 'daily', 'rush', 'zen'], key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  const gl0 = S.gl.gl, px = new Uint8Array(4);
  let k = 0.5, idle = 0;
  for (let t = 0, c = 0; t < seconds; t += 0.5) {
    if (++c % 8 === 0) { gl0.readPixels(0, 0, 1, 1, gl0.RGBA, gl0.UNSIGNED_BYTE, px); await new Promise(r => setTimeout(r)); } // let the GPU and the page breathe
    const r = rnd(), before = S.sim.stats.stars;
    if (S.state === 'title') { if (r < 0.25) { document.querySelector(`[data-open=${['comets', 'atlas', 'goals', 'settings'][(rnd() * 4) | 0]}]`).click(); n.sheets++; S.advance(0.2); key('keydown', 'Escape'); } else { S.ui.pick(modes[(rnd() * 4) | 0]); key('keydown', 'Space'); key('keyup', 'Space'); n.runs++; k = 0.2 + rnd() * 1.4; } }
    else if (S.state === 'pause') key('keydown', r < 0.6 ? 'Space' : r < 0.8 ? 'KeyR' : 'Escape'), key('keyup', 'Space'), r > 0.93 && $('quitB').click();
    else if (S.state === 'final') { n.finals++; S.advance(0.7); if (r < 0.7) { key('keydown', 'Space'); key('keyup', 'Space'); n.runs++; k = 0.2 + rnd() * 1.4; } else key('keydown', 'Escape'); }
    else if (r < 0.02) { key('keydown', 'Escape'); n.pauses++; }
    S.advance(0.5, rnd() < 0.08 ? s => { if (rnd() < 0.05) s.press(); else if (rnd() < 0.1) s.release(); } : fly(k));
    n.stars += Math.max(0, S.sim.stats.stars - before);
    idle = S.state === 'play' && S.sim.stats.stars === before ? idle + 0.5 : 0; if (idle > 45) { bad.add(`stuck in ${S.sim.mode} ${S.sim.state} at star ${S.sim.stats.stars}`); idle = 0; }
    for (const v of [S.sim.x, S.sim.y, S.view.cam.x, S.view.cam.y, S.view.cam.z, S.sim.score, S.meta.dust]) if (!Number.isFinite(v)) bad.add('not a number');
    if (S.state === 'play' && S.sim.state === 'orbit' && S.sim.orbitT > 1.2) { const [x, y] = S.view.toCss(S.sim.x, S.sim.y); if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) bad.add(`comet off screen in ${S.sim.mode} at star ${S.sim.stats.stars}`); }
  }
  const e = gl0.getError(); if (e) bad.add('gl error ' + e);
  return { ...n, dust: S.meta.dust, rank: S.meta.xp, atlas: S.meta.atlas.length, bad: [...bad], errors };
}
