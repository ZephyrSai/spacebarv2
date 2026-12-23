import { clamp, lerp, hash } from './core.js';
import { DT, regionInfo, regionOf } from './world.js';
import { Sim } from './sim.js';
import { GL } from './gl.js';
import { View } from './view.js';
import { Sound } from './audio.js';
import { UI, $, TOUCH } from './ui.js';
import { load, save, settle, today, daySeed, goal, goalNow, melody, nameOf, pack, curl } from './meta.js';
import { cometById, paletteFor } from './looks.js';

const meta = load();
const set = meta.set;
if (set.calm === null) set.calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const LAB = /[?&]lab/.test(location.search); // tools for testing: window.__sb
const canvas = $('sky'), sound = new Sound();
sound.vol.music = set.music; sound.vol.fx = set.fx;

let gl, view, sim, state = 'title', mode = 'drift', day = today();
let last = 0, acc = 0, scale = 1, deadT = 0, result = null, song = null, songI = 0, songT = 0, said = new Set();
let ghostRec = [], ghostPlay = null, need = true, hintT = 0, fsNo = false, held = false, lock = null, padDown = false, pads = 0;

const PRAISE = ['', 'heart', 'again', 'lovely', 'beautiful', 'sublime', 'unreal', 'impossible', 'celestial'];
const KEYNAME = TOUCH ? 'the screen' : 'Space';
const LESSON = [
  `Press ${KEYNAME} when the dots reach the next star`,
  'Again. Aim for the bright heart.',
  `Off course? Keep holding ${KEYNAME} to bend home`,
  `Hold ${KEYNAME} to bend`,
  'Bending spends light. A clean heart earns it back.',
  'Leave before the ring burns away to keep your flow',
];

// ---------------------------------------------------------------- the one key
function down() {
  sound.unlock();
  if (document.body.dataset.sheet) return;
  if (state === 'play') sim.press();
  else if (state === 'title') begin(ui.mode);
  else if (state === 'pause') resume();
  else if (state === 'final' && deadT > 0.55) begin(mode);
}
function up() { if (state === 'play') sim.release(); }

addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.code, field = e.target.closest?.('button,input,a');
  if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter') {
    if (field && state !== 'play') return; // let a focused control have it
    e.preventDefault(); if (!e.repeat) down();
  } else if (k === 'Escape') { e.preventDefault(); if (ui.close()) return; if (state === 'play') pause(); else if (state === 'pause') resume(); else if (state === 'final') home(); }
  else if (e.repeat) return;
  else if (k === 'KeyP') { if (state === 'play') pause(); else if (state === 'pause') resume(); }
  else if (k === 'KeyR') { if (state !== 'title') act('restart'); }
  else if (k === 'KeyF') toggleFull();
  else if (k === 'KeyM') { sound.unlock(); const v = sound.muted = !sound.muted; sound.setVol('music', v ? 0 : set.music); sound.setVol('fx', v ? 0 : set.fx); }
  else if (state === 'title' && !document.body.dataset.sheet && /^Arrow(Left|Right)$/.test(k)) { const ks = ['drift', 'daily', 'rush', 'zen']; ui.pick(ks[(ks.indexOf(ui.mode) + (k === 'ArrowRight' ? 1 : 3)) % 4]); act('ui'); }
});
addEventListener('keyup', e => { if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') up(); });
canvas.addEventListener('pointerdown', e => { e.preventDefault(); if (document.body.dataset.sheet) { ui.close(); return; } if (e.button) return; try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ } down(); });
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('gamepadconnected', () => pads++); addEventListener('gamepaddisconnected', () => pads--);
function pollPads() {
  let on = false; for (const p of navigator.getGamepads?.() || []) if (p) for (let i = 0; i < 8; i++) if (p.buttons[i]?.pressed) on = true;
  if (on !== padDown) { padDown = on; on ? down() : up(); }
}
function buzz(ms, strong = 0.4) {
  if (!set.buzz) return;
  if (TOUCH) navigator.vibrate?.(ms);
  if (pads) for (const p of navigator.getGamepads()) p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: Array.isArray(ms) ? 260 : ms * 5, strongMagnitude: strong, weakMagnitude: strong }).catch(() => {});
}

// ---------------------------------------------------------------- full screen, wake lock
const inApp = matchMedia('(display-mode:fullscreen),(display-mode:standalone)').matches || navigator.standalone;
let fsAt = -1e9;
async function goFull() {
  if (!set.full || fsNo || inApp || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  fsAt = performance.now();
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await navigator.keyboard?.lock?.(['Escape']); } catch { /* refused: play in the window */ }
}
function toggleFull() { if (document.fullscreenElement) document.exitFullscreen(); else { fsNo = false; const f = set.full; set.full = true; goFull(); set.full = f; } }
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { fsNo = true; if (state === 'play') pause(); } });
async function awake(on) { try { if (on) lock ||= await navigator.wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch { lock = null; } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'play') pause(); sound.hold(true); } else { lock = null; if (state !== 'pause') sound.hold(false); need = true; } });
addEventListener('blur', () => { if (state === 'play' && performance.now() - fsAt > 1500) pause(); }); // some systems blur the window while it grows to full screen

// ---------------------------------------------------------------- flow of the whole thing
function newSim(m) {
  const seed = m === 'daily' ? daySeed(day) : (hash(String(Math.random()) + performance.now()) >>> 0);
  return new Sim({ seed, mode: m, best: m === 'daily' ? meta.days[day]?.best || 0 : meta.best[m] || 0, teach: !meta.taught && m !== 'rush' });
}
function begin(m) {
  mode = m; day = today(); goFull(); awake(true); sound.unlock(); sound.hold(false);
  const from = state;
  if (from !== 'title' || m === 'daily') { sim = newSim(m); view.reset(sim, true); }
  else { const s = newSim(m); s.x = sim.x; s.y = sim.y; s.px = sim.px; s.py = sim.py; s.vx = sim.vx; s.vy = sim.vy; if (s.cur.R0) { Object.assign(s.cur, { R0: sim.cur.R0, R: sim.cur.R, T: sim.cur.T, heart: sim.cur.heart, seed: sim.cur.seed, caughtAt: sim.cur.caughtAt }); } sim = s; } // the star you were watching is the one you leave
  view.titleK = 0; view.aimK = 0; view.aimStar = null; view.ghost = null; acc = 0; said.clear(); deadT = 0; result = null; song = null; hintT = 0;
  ghostRec = []; ghostPlay = m === 'daily' ? meta.days[day]?.ghost || null : null;
  ui.clear(); ui.colours(paletteFor(0)); set_('play');
  if (sim.teach < 0) { if (from !== 'final') ui.place(m === 'drift' ? regionInfo(0).name : ui.modeName(m), { drift: regionInfo(0).line, daily: 'the same sky for everyone', rush: 'sixty seconds', zen: 'stay as long as you like' }[m]); }
}
function set_(s) { state = s; ui.state(s); need = true; }
function pause() { if (state !== 'play') return; sim.release(); set_('pause'); sound.hold(true); awake(false); }
function resume() { if (state !== 'pause') return; sound.hold(false); awake(true); sim.slow = 0.15; last = 0; set_('play'); }
function home() {
  if (state === 'pause' && sim.zen && sim.stats.stars > 2) { sound.hold(false); return endRun(); } // a drift has no end, so leaving is the finale
  if (state === 'pause' || state === 'play') finish(true);
  sound.hold(false); sim = newSim('drift'); mode = 'drift'; view.reset(sim, true); view.titleK = 1; ui.clear(); ui.colours(paletteFor(0)); awake(false); set_('title');
}
function finish(quiet) { // bank the run
  if (result || sim.stats.stars === 0) return;
  if (!sim.over) sim.cause = 'quit';
  result = settle(meta, sim, { day, ghost: ghostRec.length > 8 ? ghostRec : null });
  if (!quiet) { ui.final(sim, result); if (result.levelUp) sound.on({ k: 'level' }); }
}
function act(what, arg) {
  if (what === 'ui' || what === 'level') { sound.unlock(); sound.on({ k: what }); }
  else if (what === 'tick') { sound.unlock(); sound.on({ k: 'tick', n: arg }); }
  else if (what === 'comet') view.setComet(cometById(meta.comet));
  else if (what === 'again') begin(mode);
  else if (what === 'restart') { finish(true); begin(mode); }
  else if (what === 'home') home();
  else if (what === 'pause') pause();
  else if (what === 'resume') resume();
  else if (what === 'share') share(arg);
  else if (what === 'set') { if (arg === 'music' || arg === 'fx') { sound.unlock(); sound.setVol(arg, set[arg]); if (arg === 'fx') sound.on({ k: 'ui' }); } if (arg === 'saver') resize(); if (arg === 'full') fsNo = false; view.calm = set.calm; }
}
const ui = new UI(meta, act);
ui.modeName = m => $('modes').querySelector(`[data-mode=${m}]`).textContent;

function events() {
  for (const e of sim.events) {
    view.on(e, sim); sound.on(e);
    if (state !== 'play') continue;
    const acc_ = 'var(--accent)';
    if (e.k === 'catch') {
      const st = e.star, y = st.y;
      if (!sim.zen) ui.float(st.x, y, `+${e.gain}`, e.ember ? 'golden' : e.heart ? PRAISE[Math.min(8, e.streak)] : e.late ? 'snatched back' : e.saved ? 'saved' : '', e.ember ? '#ffc14a' : e.heart ? acc_ : '', e.streak > 3 || e.ember, st.R0 + 30);
      else if (e.heart) ui.float(st.x, y, '', PRAISE[Math.min(8, e.streak)], acc_, false, st.R0 + 24);
      buzz(e.heart ? 14 : 6, e.heart ? 0.5 : 0.2); goals();
    } else if (e.k === 'graze') { if (!sim.zen) ui.float(e.x, e.y, `+${e.gain}`, e.body.type === 'hole' ? 'off the edge' : 'skimmed', acc_); buzz(10); goals(); }
    else if (e.k === 'region') { const r = regionInfo(e.r); ui.quiet(); ui.place(r.name, sim.zen || sim.rush ? r.line : `${r.line}. An echo joins you.`); ui.colours(paletteFor(e.r)); buzz([20, 40, 30], 0.7); }
    else if (e.k === 'nova') { ui.float(e.x, e.y, '', 'Nova', '#ffe08a', true, -110); buzz([10, 30, 60], 0.9); }
    else if (e.k === 'wish') ui.float(e.x, e.y, { dust: '+10 stardust', riches: '+40 stardust', echo: '+1 echo', nova: '' }[e.gift], 'a wish', '#fff', true, -110);
    else if (e.k === 'flowbreak') ui.float(sim.cur.x, sim.cur.y, `×${e.flow}`, 'too long', '#ff9a78');
    else if (e.k === 'best') ui.toast('New best', 'Every star from here is new');
    else if (e.k === 'rewind') { ui.float(sim.x, sim.y, '', 'rewind', ''); buzz(40, 0.6); }
    else if (e.k === 'dry') ui.float(sim.x, sim.y, '', 'no light left', '#ff9a78');
    else if (e.k === 'early') ui.hint('Wait for the dots to reach the next star');
    else if (e.k === 'taught') { meta.taught = true; save(meta); ui.hint('That is everything. Go far.'); hintT = 2.6; }
    else if (e.k === 'dead') { deadT = 0; buzz([60, 40, 90], 1); awake(false); }
  }
  sim.events.length = 0;
}
function goals() { for (const i of meta.goals) if (!sim.zen && !said.has(i) && goalNow(meta, i, { ...sim.stats, score: sim.score }) >= goal(i).n) { said.add(i); ui.toast('Goal reached', goal(i).text); sound.on({ k: 'goal' }); } }

function lesson(dt) {
  if (hintT > 0) { hintT -= dt; if (hintT <= 0) ui.hint(''); return; }
  if (sim.teach < 0) { if (state === 'play' && sim.stats.stars === 0 && sim.t > 5 && sim.state === 'orbit') ui.hint(`Press ${KEYNAME} to let go`); else if (sim.stats.stars > 0 || sim.state === 'fly') ui.hint(''); return; }
  if (sim.state === 'orbit') ui.hint(sim.teach < 2 && sim.slow < 0.3 ? 'Now' : LESSON[[0, 1, 2, 4, 5][Math.min(4, sim.teach)]]);
  else if (sim.state === 'fly' && sim.teach === 3) ui.hint(sim.hold ? 'Hold it' : LESSON[3]);
}

// ---------------------------------------------------------------- the loop
function frame(now) { requestAnimationFrame(frame); if (!held) tick(now); }
function tick(now) {
  if ((document.hidden && !held) || !view) return;
  if (state === 'pause') { if (!need) return; need = false; view.draw(sim, sim.x, sim.y); return; } // paused means zero work
  const cap = document.body.dataset.sheet ? 30 : set.saver || state !== 'play' ? 60 : 0;
  if (cap && last && now - last < 1000 / cap - 2) return;
  const raw = last ? (now - last) / 1000 : 1 / 60, dt = Math.min(0.05, raw); last = now;
  if (pads) pollPads();
  if (state === 'play') adapt(raw);

  if (!sim.over) { acc += dt * sim.slow; let n = 0; while (acc >= DT && n++ < 12) { sim.step(); acc -= DT; if (sim.over) break; } if (n > 12) acc = 0; }
  if (sim.events.length) events();
  const a = sim.over ? 1 : clamp(acc / DT, 0, 1), x = lerp(sim.px, sim.x, a), y = lerp(sim.py, sim.y, a);

  if (state === 'play') {
    ui.hud(sim); lesson(dt);
    if (sim.over) { deadT += dt; ui.hint(''); if (deadT > (sim.stats.stars ? 1.0 : 0.6)) { if (sim.stats.stars) endRun(); else begin(mode); } }
    if (mode === 'daily' && !sim.over) {
      const k = Math.floor(sim.t * 10); while (ghostRec.length < Math.min(k, 2400) * 2) ghostRec.push(Math.round(x), Math.round(y));
      if (ghostPlay) { const g = sim.t * 10, i = Math.floor(g) * 2, f = g % 1; view.ghost = i + 3 < ghostPlay.length ? { x: lerp(ghostPlay[i], ghostPlay[i + 2], f), y: lerp(ghostPlay[i + 1], ghostPlay[i + 3], f) } : null; }
    }
  } else if (state === 'final') {
    deadT += dt;
    if (song) { songT -= dt; if (songT <= 0 && songI < song.length) { sound.on({ k: 'tick', n: song[songI] }); view.final.lit = ++songI; view.final.pos = songI - 1; songT += clamp(4.5 / song.length, 0.06, 0.2); } }
  }
  const ka = state === 'title' || state === 'play' ? 1 : 0; view.keyA += (ka - view.keyA) * 0.12;
  sound.tick({ region: regionOf(sim.cur.i), flow: sim.flow, nova: sim.nova > 0, slow: state === 'final' ? 0.8 : sim.over ? 0.1 : clamp(sim.slow * 1.15, 0, 1), bend: sim.state === 'fly' ? sim.bendK : 0, playing: state === 'play' && !sim.over && (sim.stats.stars > 0) });
  view.update(dt, sim, x, y); view.draw(sim, x, y); ui.floats(dt, view);
}
function endRun() {
  finish(false); const p = curl(sim.path); view.final = { lit: 0, pos: -9, k: 0, p, now: sim.path.map(q => ({ ...q })) }; song = melody(p); songI = 0; songT = 0.9; deadT = 0; view.ghost = null; set_('final');
}

// If the machine cannot keep up, draw fewer pixels. Nobody should have to find a graphics menu.
let ema = 0, quick = 1, bad = 0;
function adapt(raw) {
  if (raw > 0.1) return; ema += (raw - ema) * 0.08; if (ema > 0.003) quick = Math.min(quick, ema);
  bad = ema > Math.max(quick * 1.4, 1 / 75) && ema > 1 / 58 ? bad + 1 : Math.max(0, bad - 2);
  if (bad > 50 && scale > 0.5) { scale *= 0.8; bad = 0; quick = 1; resize(); }
}
function resize() {
  const w = innerWidth, h = innerHeight; if (!w || !h) return;
  let d = Math.min(devicePixelRatio || 1, set.saver ? 1.25 : 2) * scale; const px = w * h * d * d, lim = set.saver ? 2.2e6 : 6.5e6; if (px > lim) d *= Math.sqrt(lim / px); // never shade more than a 3.4K screen
  view.safeB = Math.max(0, parseFloat(getComputedStyle($('keycap')).bottom) - 38) || 0;
  view.size(w, h, d, set.saver); need = true;
}
new ResizeObserver(() => view && resize()).observe(document.documentElement);

// ---------------------------------------------------------------- share a constellation as a picture
async function share(a) {
  a ||= { name: result?.name || nameOf(sim.path), score: sim.score, mode, p: pack(curl(sim.path)) };
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const x = c.getContext('2d');
  const g = x.createRadialGradient(540, 520, 40, 540, 620, 1000); g.addColorStop(0, '#12445a'); g.addColorStop(0.55, '#081a28'); g.addColorStop(1, '#03070f'); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  if (view) { // the sky you were under, drawn and copied in one go
    view.bare = true; view.draw(sim, sim.x, sim.y); view.bare = false; const s = Math.max(1080 / canvas.width, 1350 / canvas.height), w = canvas.width * s, h = canvas.height * s; x.drawImage(canvas, 540 - w / 2, 675 - h / 2, w, h); need = true;
    const v = x.createLinearGradient(0, 760, 0, 1350); v.addColorStop(0, 'rgba(3,7,15,0)'); v.addColorStop(0.45, 'rgba(3,7,15,.72)'); v.addColorStop(1, 'rgba(3,7,15,.9)'); x.fillStyle = v; x.fillRect(0, 700, 1080, 650);
  }
  for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(230,245,255,${Math.random() ** 3 * 0.8})`; x.beginPath(); x.arc(Math.random() * 1080, Math.random() * 1350, 0.6 + Math.random() * 1.7, 0, 7); x.fill(); }
  const xs = a.p.map(p => p[0]), ys = a.p.map(p => -p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = Math.min(840 / (x1 - x0 || 1), 640 / (y1 - y0 || 1), 3);
  const P = a.p.map((p, i) => [540 + (xs[i] - (x0 + x1) / 2) * k, 500 + (ys[i] - (y0 + y1) / 2) * k, p[2]]);
  x.strokeStyle = 'rgba(233,245,243,.5)'; x.lineWidth = 2.5; x.beginPath(); P.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.stroke();
  for (const p of P) { const r = (p[2] ? 26 : 15) * clamp(5 / Math.sqrt(P.length), 0.5, 1.2), q = x.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); q.addColorStop(0, '#fff'); q.addColorStop(0.22, p[2] ? '#ffe0a0' : '#dff6f2'); q.addColorStop(1, 'rgba(255,224,160,0)'); x.fillStyle = q; x.beginPath(); x.arc(p[0], p[1], r, 0, 7); x.fill(); }
  const cs = getComputedStyle(document.documentElement), serif = cs.getPropertyValue('--serif'), sans = cs.getPropertyValue('--sans');
  x.textAlign = 'center'; x.fillStyle = '#e9f5f3'; x.font = `italic 64px ${serif}`; x.fillText(a.name, 540, 1000, 980); x.font = `300 150px ${sans}`; x.fillText(a.score.toLocaleString('en'), 540, 1160); x.font = `400 34px ${sans}`; x.fillStyle = '#ffe0a0'; x.fillText(`SpaceBar${a.mode === 'daily' ? ', daily sky ' + (a.day || day) : ''}, ${a.p.length - 1} stars`, 540, 1240);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/png')), file = new File([blob], 'spacebar.png', { type: 'image/png' }), text = `I drew ${a.name} in SpaceBar: ${a.score.toLocaleString('en')} points.`;
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = `spacebar-${a.name.replace(/\W+/g, '-').toLowerCase()}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 4000);
}

// ---------------------------------------------------------------- start
try {
  gl = new GL(canvas, LAB); view = new View(gl); view.calm = set.calm; view.safeB = 0; view.setComet(cometById(meta.comet)); sim = newSim('drift'); resize(); view.reset(sim);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (state === 'play') pause(); view = null; });
  canvas.addEventListener('webglcontextrestored', () => { gl.init(); view = keep; keep.gl = gl; resize(); });
  const keep = view;
  requestAnimationFrame(frame);
} catch (e) {
  console.error(e); $('modeLine').textContent = 'This browser has no WebGL 2, which SpaceBar needs. Any current Chrome, Edge, Safari or Firefox will do.';
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (LAB) window.__sb = { get sim() { return sim; }, get view() { return view; }, get state() { return state; }, gl, meta, sound, ui, begin, tick, hold(v) { held = v; }, advance(sec, fly) { held = true; for (let i = 0; i < sec * 60; i++) { fly?.(sim); tick((last || 0) + 16.67); } }, setSim(s) { sim = s; }, get scale() { return scale; },
  // Jump to star n with a clumsy but immortal pilot.
  jump(n, seed = 7, m = 'drift') { const s = new Sim({ seed, mode: m }); s.echoes = 99; let g = 0; while (s.stats.stars < n && g++ < 4e5) { if (s.state === 'orbit' && s.orbitT > 0.3) { const l = s.look(); if (l.star && l.b < l.star.heart * 0.8) { s.press(); s.release(); } } if (s.state === 'dead') throw new Error('pilot died'); s.step(); } s.echoes = 2; s.events.length = 0; sim = s; mode = m; view.titleK = 0; view.reset(s); gl.fresh = true; view.setRegion(regionOf(s.cur.i), 0, 0, true); ui.clear(); ui.colours(paletteFor(regionOf(s.cur.i))); state = 'play'; ui.state('play'); return s.stats.stars; } };
