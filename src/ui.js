import { clamp } from './core.js';
import { COMETS } from './looks.js';
import { goal, goalNow, goalReward, rank, save, buy, wipe, melody, today } from './meta.js';

export const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = n => Math.round(n).toLocaleString('en');
export const TOUCH = matchMedia('(pointer:coarse)').matches;

export const MODES = {
  drift: { name: 'Drift', line: m => (m.best.drift ? `Best ${num(m.best.drift)}, ${m.far} stars out` : 'How far can you go?') },
  daily: { name: 'Daily', line: m => { const d = m.days[today()]; return d ? `Today's best ${num(d.best)}. Race your ghost.` : 'One sky a day, the same for everyone.'; } },
  rush: { name: 'Rush', line: m => (m.best.rush ? `Best ${num(m.best.rush)} in sixty seconds` : 'Sixty seconds. Hearts buy time.') },
  zen: { name: 'Zen', line: () => 'No score, no end. Just drift.' },
};

export function drawPath(p) { // packed path → small SVG
  const xs = p.map(q => q[0]), ys = p.map(q => -q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = 100 / Math.max(x1 - x0, (y1 - y0) * 1.25, 1), ox = 50 - ((x0 + x1) / 2) * s, oy = 40 - ((y0 + y1) / 2) * s;
  const P = p.map((q, i) => [xs[i] * s + ox, ys[i] * s + oy, q[2]]), r = clamp(9 / Math.sqrt(p.length), 0.7, 2);
  return `<svg class="sky" viewBox="-6 -6 112 92"><path d="M${P.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L')}"/>${P.map(q => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${(q[2] ? r * 1.5 : r).toFixed(1)}"${q[2] ? ` class="${q[2] === 2 ? 'e' : 'h'}"` : ''}/>`).join('')}</svg>`;
}
const bar = (label, value, k, k0 = 0, done = false) => `<div class="bar${done ? ' done' : ''}"><span>${label}</span><span>${value}</span><em style="--k:${k.toFixed(3)};--k0:${k0.toFixed(3)}"></em></div>`;

export class UI {
  constructor(meta, act) {
    this.m = meta; this.act = act; this.mode = 'drift'; this.pool = []; this.fi = 0;
    for (let i = 0; i < 8; i++) { const d = document.createElement('div'); d.className = 'fl'; d.innerHTML = '<span></span>'; $('floats').append(d); this.pool.push({ d, s: d.firstChild, t: 9, x: 0, y: 0, life: 1 }); }
    $('modes').innerHTML = Object.entries(MODES).map(([k, v]) => `<button role="radio" data-mode="${k}">${v.name}</button>`).join('');
    $('keycap').textContent = TOUCH ? 'tap' : 'space';
    document.addEventListener('click', e => this.click(e));
    $('sheetB').addEventListener('input', e => this.input(e));
    this.pick('drift');
  }
  state(s) { document.body.dataset.s = s; $('paused').hidden = s !== 'pause'; $('final').hidden = s !== 'final'; if (s === 'title') this.pick(this.mode); }
  pick(k) {
    this.mode = k; for (const b of $('modes').children) b.setAttribute('aria-checked', b.dataset.mode === k);
    $('modeLine').textContent = MODES[k].line(this.m);
    document.querySelector('[data-open=comets]').classList.toggle('new', COMETS.some(c => c.cost && !this.m.owned.includes(c.id) && this.m.dust >= c.cost));
  }
  colours(p) { const r = document.documentElement.style; r.setProperty('--accent', p.css); }

  click(e) {
    const b = e.target.closest('button'); if (!b) return;
    b.blur(); // so that Space always means Space
    const d = b.dataset;
    if (d.mode) { this.act('ui'); this.pick(d.mode); }
    else if (d.open) this.open(d.open);
    else if (b.id === 'sheetC') this.close();
    else if (b.id === 'again') this.act('again');
    else if (b.id === 'homeB' || b.id === 'quitB') this.act('home');
    else if (b.id === 'restartB') this.act('restart');
    else if (b.id === 'resume') this.act('resume');
    else if (b.id === 'pauseB') this.act('pause');
    else if (b.id === 'shareB') this.act('share');
    else if (d.comet) {
      const c = COMETS.find(q => q.id === d.comet);
      if (this.m.owned.includes(c.id)) { this.m.comet = c.id; save(this.m); this.act('ui'); } else if (buy(this.m, c)) this.act('level'); else return;
      this.act('comet'); this.open('comets', true);
    } else if (d.star) this.sing(b, this.m.atlas[+d.star]);
    else if (d.share) this.act('share', this.m.atlas[+d.share]);
    else if (d.wipe) { if (d.wipe === '1') { b.dataset.wipe = '2'; b.textContent = 'Erase scores, comets and atlas? Press again to confirm'; } else { wipe(); location.reload(); } }
  }
  input(e) {
    const k = e.target.dataset.set; if (!k) return;
    this.m.set[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value; save(this.m); this.act('set', k);
  }

  sing(el, a) { // play a constellation back, star by star
    clearInterval(this.singT); const dots = el.querySelectorAll('circle'), n = melody(a.p.map(q => ({ x: q[0], y: q[1], h: q[2] }))); let i = 0;
    this.singT = setInterval(() => { dots[i - 1]?.classList.remove('lit'); if (i >= dots.length || !el.isConnected) return clearInterval(this.singT); dots[i].classList.add('lit'); this.act('tick', n[i]); i++; }, clamp(5000 / dots.length, 70, 190));
  }

  open(what, still) {
    const m = this.m, s = m.set, B = $('sheetB'), top = still ? B.scrollTop : 0; let x = '';
    if (what === 'comets') {
      x = `${num(m.dust)} stardust`;
      B.innerHTML = '<p>Gather stardust as you fly. Comets change how you look, never how you play.</p><div class="grid">' + COMETS.map(c => {
        const own = m.owned.includes(c.id), can = !own && !c.feat && m.dust >= c.cost;
        return `<button class="comet${own ? '' : ' locked'}" data-comet="${c.id}" aria-pressed="${m.comet === c.id}" style="--a:${c.c[0]};--b:${c.c[1]}"><i></i>${c.name}<small class="${can ? 'can' : ''}">${own ? (m.comet === c.id ? 'Flying' : 'Yours') : c.how || (can ? `Get for ${c.cost}` : `${c.cost} stardust`)}</small></button>`;
      }).join('') + '</div>';
    } else if (what === 'atlas') {
      const days = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const k = m.days[today(d)]; days.push(`<span><b>${k ? num(k.best) : '·'}</b>${d.toLocaleDateString(undefined, { weekday: 'short' })}</span>`); }
      const L = m.life, h = Math.floor((L.time || 0) / 3600), mi = Math.floor(((L.time || 0) % 3600) / 60);
      B.innerHTML = '<p>Every run draws a constellation. The best are kept here. Touch one to hear it.</p>' +
        (m.atlas.length ? `<div class="grid">${m.atlas.map((a, i) => `<button class="star" data-star="${i}">${drawPath(a.p)}<b>${esc(a.name)}</b><small>${num(a.score)} on ${new Date(a.day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${a.mode === 'drift' ? '' : ', ' + MODES[a.mode]?.name}</small></button>`).join('')}</div>` : '<p>Catch five stars in one run to draw your first.</p>') +
        `<h3>Daily skies this week</h3><div class="days">${days.join('')}</div><h3>Your voyage so far</h3><dl class="facts"><dt>Stars caught</dt><dd>${num(L.stars || 0)}</dd><dt>Hearts</dt><dd>${num(L.hearts || 0)}</dd><dt>Longest run of hearts</dt><dd>${num(L.streak || 0)}</dd><dt>Highest flow</dt><dd>×${num(L.flow || 1)}</dd><dt>Novas</dt><dd>${num(L.novas || 0)}</dd><dt>Runs</dt><dd>${num(m.runs)}</dd><dt>Time among the stars</dt><dd>${h ? h + ' h ' : ''}${mi} min</dd></dl>`;
    } else if (what === 'goals') {
      const r = rank(m.xp); x = `Rank ${r.level}`;
      B.innerHTML = bar(r.name, `${num(r.left)} stars to go`, r.k) + '<h3>Now</h3><div id="goalL" style="display:grid;gap:14px">' + m.goals.map(i => { const g = goal(i), v = goalNow(m, i); return bar(g.text, `${num(v)} of ${num(g.n)}, +${goalReward(i)}`, v / g.n); }).join('') + '</div>' +
        `<h3>How to fly</h3><p>Press ${TOUCH ? 'the screen' : 'Space'} to let go of a star. Keep holding to bend towards the next one: that spends light, shown in the bar.</p><p>Fly straight through a star's <b>heart</b> and your flow goes up by one. Flow multiplies everything.</p><p>The ring burns down behind you. Leave before it is gone or your flow halves.</p><p>A heart with the bar full ignites <b>Nova</b>: double points and free bending.</p><p>The small lights circling you are echoes. Miss, and one rewinds you. Nothing rewinds a black hole.</p><p>Golden embers are worth triple. Shimmering stars grant a wish.</p>`;
    } else if (what === 'settings') {
      const row = (k, t, d) => `<label class="set"><span>${t}${d ? `<small>${d}</small>` : ''}</span><input type="checkbox" data-set="${k}" ${s[k] ? 'checked' : ''}></label>`;
      B.innerHTML = `<label class="set"><span>Music</span><input type="range" min="0" max="1" step=".05" data-set="music" value="${s.music}"></label><label class="set"><span>Sound</span><input type="range" min="0" max="1" step=".05" data-set="fx" value="${s.fx}"></label>` +
        row('full', 'Full screen', 'Goes full screen when you start') + ('vibrate' in navigator ? row('buzz', 'Vibration') : '') + row('calm', 'Calm effects', 'No camera kicks, ripples or flashes') + row('saver', 'Battery saver', 'Sixty frames a second, softer picture') +
        `<h3>Keys</h3><p>${TOUCH ? 'Touch anywhere to let go, hold to bend.' : 'Space, Enter, a click or any gamepad button to fly. Esc or P pauses, R restarts, F is full screen, M is mute.'}</p><p><button class="textb" data-wipe="1">Start over</button></p><p>Made with ❤️ by ZSai from 🇮🇳<br><a href="https://github.com/ZephyrSai/" target="_blank" rel="noreferrer">github.com/ZephyrSai</a> and <a href="mailto:blackvinta@duck.com">blackvinta@duck.com</a></p>`;
    }
    $('sheetT').textContent = { comets: 'Comets', atlas: 'Atlas', goals: 'Goals', settings: 'Settings' }[what]; $('sheetX').textContent = x;
    if (!still) { this.act('ui'); $('sheet').hidden = false; document.body.dataset.sheet = what; $('title').inert = true; }
    B.scrollTop = top;
  }
  close() { if ($('sheet').hidden) return false; $('sheet').hidden = true; delete document.body.dataset.sheet; $('title').inert = false; clearInterval(this.singT); this.pick(this.mode); this.act('ui'); return true; }

  // -------------------------------------------------------------- during play: touch the page only when a value changes
  hud(sim) {
    if (sim.score !== this.sc) { const el = $('score'); if (sim.score > (this.sc ?? 0)) this.pop(el); this.sc = sim.score; el.textContent = sim.zen ? '' : num(sim.score); }
    if (sim.flow !== this.fw) { const el = $('flow'); if (sim.flow > (this.fw ?? 0) && sim.flow > 1) this.pop(el); this.fw = sim.flow; if (!sim.zen) el.textContent = sim.flow > 1 ? `×${sim.flow}` : ''; }
    if (sim.zen && sim.stats.stars !== this.zs) { this.zs = sim.stats.stars; $('flow').textContent = this.zs ? `${this.zs} star${this.zs === 1 ? '' : 's'}` : ''; }
    const c = sim.rush ? Math.ceil(sim.clock) : ''; if (c !== this.ck) { this.ck = c; $('clock').textContent = c; $('clock').classList.toggle('low', c !== '' && c <= 10); }
  }
  pop(el) { el.getAnimations().forEach(a => a.cancel()); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  float(x, y, big, small, col, large, lift = 0) {
    const f = this.pool[this.fi = (this.fi + 1) % this.pool.length];
    f.x = x; f.y = y; f.up = lift; f.t = 0; f.life = large ? 1.5 : 1.05; f.s.innerHTML = (small ? `<i>${esc(small)}</i>` : '') + (big ? `<b>${esc(big)}</b>` : ''); f.d.style.color = col || ''; f.d.classList.toggle('big', !!large);
  }
  floats(dt, view) {
    for (const f of this.pool) {
      if (f.t > f.life) { if (f.on) { f.d.style.opacity = 0; f.on = false; } continue; }
      f.t += dt; f.on = true; const k = f.t / f.life, [px, py] = view.toCss(f.x, f.y), s = k < 0.12 ? 0.6 + k * 4.2 : 1.1 - Math.min(0.1, (k - 0.12) * 0.6);
      f.d.style.transform = `translate(${clamp(px, 70, view.cw - 70).toFixed(1)}px,${clamp(py - f.up * view.cam.z / view.dpr - k * 40, 118, view.ch - 90).toFixed(1)}px) scale(${s.toFixed(3)})`; f.d.style.opacity = k < 0.7 ? 1 : Math.max(0, (1 - k) / 0.3).toFixed(2);
    }
  }
  quiet() { for (const f of this.pool) f.t = 99; } // the name of a new region gets the stage
  place(name, line) { const p = $('place'); p.children[0].textContent = name; p.children[1].textContent = line; p.classList.remove('on'); void p.offsetWidth; p.classList.add('on'); }
  hint(t) { if (t === this.ht) return; this.ht = t; const h = $('hint'); if (t) h.textContent = t; h.classList.toggle('on', !!t); }
  toast(b, t) { const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = `<b>${esc(b)}</b>${esc(t)}`; d.addEventListener('animationend', () => d.remove()); $('toasts').append(d); }
  clear() { this.sc = this.fw = this.ck = this.zs = undefined; $('score').textContent = ''; $('flow').textContent = ''; $('place').classList.remove('on'); $('toasts').textContent = ''; this.hint(''); this.quiet(); }

  final(sim, r) {
    $('place').classList.remove('on'); $('toasts').textContent = '';
    const st = sim.stats, m = this.m, zen = sim.zen;
    $('fWhy').textContent = { void: 'Lost to the dark', planet: 'Met a giant', hole: 'Nothing rewinds a black hole', time: 'Out of time', quit: 'Until next time' }[sim.cause] || 'Until next time';
    $('fName').textContent = r.name;
    $('fScore').textContent = zen ? num(st.stars) : num(sim.score);
    const gap = r.prev - sim.score;
    $('fBest').textContent = zen ? 'stars' : r.newBest ? (r.prev ? `New best, up from ${num(r.prev)}` : 'Your first best') : gap === 0 ? 'Level with your best' : gap <= Math.max(5, r.prev * 0.2) ? `Only ${num(gap)} short of your best` : `Best ${num(r.prev)}`;
    $('fStats').textContent = `${st.stars} star${st.stars === 1 ? '' : 's'}, ${st.hearts} heart${st.hearts === 1 ? '' : 's'}, ${zen ? '' : `flow ×${st.flow}, `}${r.dust} stardust`;
    const rows = [];
    if (r.levelUp) rows.push(bar(`Rank ${r.rank1.level}: ${r.rank1.name}`, 'Rank up', 1, r.rank0.k, true));
    for (const g of r.goals) rows.push(bar(g.text, `+${g.r}`, 1, 0.4, true));
    for (const c of r.unlocked) rows.push(bar(`New comet: ${c.name}`, 'Yours', 1, 0.5, true));
    const near = m.goals.map(i => { const g = goal(i), v = goalNow(m, i); return { g, v, k: v / g.n }; }).sort((a, b) => b.k - a.k);
    if (!zen) for (const n of near) rows.push(bar(n.g.text, `${num(n.v)} of ${num(n.g.n)}`, n.k));
    if (r.nextComet) { const c = r.nextComet, k = Math.min(1, m.dust / c.cost); rows.push(bar(`${c.name} comet`, k >= 1 ? 'Ready in Comets' : `${num(m.dust)} of ${c.cost}`, k, Math.max(0, m.dust - r.dust) / c.cost, k >= 1)); }
    if (!r.levelUp) rows.push(bar(`Rank ${r.rank1.level}: ${r.rank1.name}`, `${num(r.rank1.left)} stars to go`, r.rank1.k, r.rank0.k));
    $('fBars').innerHTML = rows.slice(0, 5).join('');
  }
}
