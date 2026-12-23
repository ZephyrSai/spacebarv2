import { TAU, clamp, lerp, mod, damp, smooth } from './core.js';
import { beltRadius, tune, regionOf } from './world.js';
import { TAIL_N, STRANDS } from './gl.js';
import { paletteFor, HOT, GOLD, WHITE, hue } from './looks.js';

// Turns the state of the simulation into light. Owns the camera and every effect; decides nothing.

const SPARKS = 240;
const mix3 = (a, b, t, o) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

export class View {
  constructor(gl) {
    this.gl = gl;
    this.cam = { x: 0, y: 0, z: 1, vx: 0, vy: 0, vz: 0 };
    this.bg = { x: 0, y: 0, z: 1 };
    this.flu = { x: 0, y: 0, z: 1 };
    this.rot = 0; this.t = 0; this.acc = 0;
    this.sp = new Float32Array(SPARKS * 7); this.spc = new Array(SPARKS).fill(WHITE); this.spi = 0;
    this.ripples = Array.from({ length: 12 }, () => ({ on: false })); this.ri = 0;
    this.shocks = Array.from({ length: 3 }, () => ({ a: 0, t: 9 })); this.si = 0;
    this.imps = [];
    this.tx = new Float32Array(TAIL_N); this.ty = new Float32Array(TAIL_N); this.tdx = new Float32Array(TAIL_N); this.tdy = new Float32Array(TAIL_N);
    this.th = 0; this.tc = 0; this.tAcc = 0;
    this.pal = paletteFor(0); this.palPrev = this.pal;
    this.c = { bg0: [0, 0, 0], bg1: [0, 0, 0], ink: [1, 1, 1], accent: [1, 1, 1] };
    this.wave = { x: 0, y: 0, r: 9, on: 0 };
    this.novaK = 0; this.press = 0; this.dim = 1; this.keyA = 0; this.aimK = 0; this.lightK = 0.5; this.hurt = 0;
    this.pts = [];
    this.calm = false; this.titleK = 1; this.final = null; this.ghost = null;
    this.u = { re: new Float32Array(4), seg: new Float32Array(4), push: new Float32Array(3), imp: new Float32Array(12), impC: new Float32Array(9), hole: new Float32Array(3), neb: new Float32Array(4), wave: new Float32Array(4), ink: new Float32Array(4), shock: new Float32Array(12), lens: new Float32Array(4) };
    this.head = [1, 1, 1]; this.tail1 = [1, 1, 1];
    this.cometPx = 0; this.cometPy = 0;
  }

  size(cssW, cssH, dpr, lite) {
    this.dpr = dpr; this.cw = cssW; this.ch = cssH;
    this.gl.resize(Math.max(2, Math.round(cssW * dpr)), Math.max(2, Math.round(cssH * dpr)), lite);
    const rot = cssW >= cssH ? 0 : Math.PI / 2; // the course always runs along the long side
    if (rot !== this.rot) { this.rot = rot; this.gl.fresh = true; }
    this.cr = Math.cos(rot); this.sr = Math.sin(rot);
  }

  setComet(c) { this.comet = c; }

  reset(sim, keep = false) {
    const f = this.frameFor(sim), c = this.cam;
    if (!keep) { c.x = f.x; c.y = f.y; c.z = f.z; }
    else { // glide in: shift the old sky so that the new star lands where we already are
      c.vx = c.vy = c.vz = 0; c.x = f.x - 60; c.y = f.y; c.z = f.z * 0.8;
    }
    c.vx = c.vy = c.vz = 0;
    this.tc = 0; this.th = 0; this.final = null; this.dim = 1; this.hurt = 0;
    for (const r of this.ripples) r.on = false;
    for (let i = 0; i < SPARKS; i++) this.sp[i * 7 + 4] = 0;
    this.cometPx = sim.x; this.cometPy = sim.y;
    this.setRegion(0, sim.x, sim.y, !keep);
    this.jump = true;
    if (!keep) { this.nx = 3.1; this.ny = 7.4; } else { this.nx += Math.random() * 40; this.ny += Math.random() * 40; } // a different sky every run
  }

  // -------------------------------------------------------------- space conversions
  uv(x, y, out, o = 0) {
    const c = this.cam, g = this.gl, dx = x - c.x, dy = y - c.y;
    out[o] = ((dx * this.cr - dy * this.sr) * c.z) / g.W + 0.5;
    out[o + 1] = ((dx * this.sr + dy * this.cr) * c.z) / g.H + 0.5;
    return out;
  }
  toCss(x, y) { const a = this.uv(x, y, [0, 0]); return [a[0] * this.cw, (1 - a[1]) * this.ch]; }
  fromPx(px, py, out) { // device px from the centre, y up → world
    const c = this.cam; out[0] = c.x + (px * this.cr + py * this.sr) / c.z; out[1] = c.y + (-px * this.sr + py * this.cr) / c.z; return out;
  }

  // Frame the star you are on and wherever you might go next.
  frameFor(sim) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    const put = (x, y, r) => {
      const u = x * this.cr - y * this.sr, v = x * this.sr + y * this.cr;
      x0 = Math.min(x0, u - r); x1 = Math.max(x1, u + r); y0 = Math.min(y0, v - r); y1 = Math.max(y1, v + r);
    };
    const W = this.gl.W, H = this.gl.H, cap = Math.min(W, H) / 470;
    const at = (u, v, z) => ({ x: u * this.cr + v * this.sr, y: -u * this.sr + v * this.cr, z });
    if (this.final) { // the whole constellation, beside the words (wide) or above them (tall)
      for (const p of this.final.p) put(p.x, p.y, 50);
      const wide = W > H, z = Math.min((W * (wide ? 0.5 : 0.8)) / (x1 - x0), (H * (wide ? 0.7 : 0.36)) / (y1 - y0), cap * 0.8);
      return at((x0 + x1) / 2 + (wide ? (0.19 * W) / z : 0), (y0 + y1) / 2 - (wide ? 0 : (0.25 * H) / z), z);
    }
    if (this.titleK > 0.5) { const low = W > H && this.ch <= 520, z = cap * 1.25; return at(low ? (0.27 * W) / z : 0, low ? (-0.05 * H) / z : 0, z); } // short screens: the star sits beside the menu
    const c = sim.cur;
    if (sim.state !== 'fly' || sim.t - sim.launchT < 0.25) put(c.x, c.y, c.R0 + 34); else put(sim.x, sim.y, 50);
    for (const s of sim.hop.stars) put(s.bx, s.by, s.R0 + 40);
    for (const b of sim.hop.bodies) put(b.x, b.y, b.body + 20);
    const z = Math.min((W * 0.9) / (x1 - x0), (H * 0.74) / (y1 - y0), cap);
    const u = (x0 + x1) / 2, v = (y0 + y1) / 2 - ((H * 0.012) / z);
    return at(u, v, z);
  }

  setRegion(r, x, y, now = false) {
    const p = paletteFor(r);
    if (now) { this.pal = this.palPrev = p; this.wave.on = 0; this.wave.r = 9; for (const k in this.c) this.c[k] = p[k].slice(); return; }
    if (p === this.pal) return;
    this.palPrev = this.pal; this.pal = p; this.wave = { x, y, r: 0, on: 1 };
  }

  // -------------------------------------------------------------- effects
  spark(x, y, vx, vy, life, size, col) {
    const i = this.spi = (this.spi + 1) % SPARKS, o = i * 7, s = this.sp;
    s[o] = x; s[o + 1] = y; s[o + 2] = vx; s[o + 3] = vy; s[o + 4] = life; s[o + 5] = life; s[o + 6] = size; this.spc[i] = col;
  }
  burst(x, y, n, sp, col, life = 0.7, size = 5) {
    if (this.calm) n = n >> 1;
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = sp * (0.25 + Math.random() * 0.9); this.spark(x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.5 + Math.random() * 0.7), size * (0.5 + Math.random()), col); }
  }
  ripple(x, y, r0, r1, dur, col, w = 1.6, delay = 0) { Object.assign(this.ripples[this.ri = (this.ri + 1) % 12], { on: true, x, y, r0, r1, dur, col, w, t: -delay }); }
  shock(x, y, a) { if (!this.calm) Object.assign(this.shocks[this.si = (this.si + 1) % 3], { x, y, a, t: 0 }); }
  impulse(x, y, str, rad, col, k) { if (this.imps.length < 3) this.imps.push({ x, y, str, rad, col, k }); }
  kick(vx, vy, k) { if (!this.calm) { this.cam.vx += vx * k; this.cam.vy += vy * k; } }

  on(e, sim) {
    const ac = this.c.accent, ink = this.c.ink;
    switch (e.k) {
      case 'launch':
        this.burst(e.x, e.y, 7, 90, this.tail1, 0.4, 4);
        this.kick(sim.vx, sim.vy, 0.1);
        this.impulse(e.x, e.y, 0.5, 0.05, this.tail1, 0.25);
        break;
      case 'catch': {
        const s = e.star, col = e.ember ? GOLD : e.heart ? ac : ink, big = e.heart ? 1 : 0.55;
        s.caughtAt = this.t;
        this.ripple(s.x, s.y, s.R, s.R * (2.0 + big * 1.6), 0.55 + big * 0.35, col, 1.2 + big * 1.4);
        if (e.heart) {
          this.ripple(s.x, s.y, s.R * 0.4, s.R * 2.4, 0.7, WHITE, 1, 0.07);
          const n = Math.min(12, e.streak);
          this.burst(s.x, s.y, 18 + n * 2, 230 + n * 14, col, 0.85, 6);
          this.shock(s.x, s.y, 0.55 + Math.min(0.7, n * 0.06));
          this.impulse(s.x, s.y, 1.5 + n * 0.08, 0.14, ac, 0.34 - this.novaK * 0.2);
        } else {
          this.burst(e.cx, e.cy, 8, 120, col, 0.5, 4);
          this.impulse(s.x, s.y, 0.7, 0.11, this.tail1, 0.35);
        }
        if (e.ember) this.burst(s.x, s.y, 26, 260, GOLD, 1, 6);
        this.kick(sim.vx, sim.vy, 0.12 * big);
        break;
      }
      case 'region':
        this.setRegion(e.r, sim.cur.x, sim.cur.y);
        this.shock(sim.cur.x, sim.cur.y, 1.5);
        for (let i = 0; i < 3; i++) this.ripple(sim.cur.x, sim.cur.y, 40, 420 + i * 60, 1.5, ac, 2, i * 0.13);
        this.burst(sim.cur.x, sim.cur.y, 60, 420, this.pal.accent, 1.5, 7);
        this.impulse(sim.cur.x, sim.cur.y, 2.6, 0.3, this.pal.b, 0.5);
        break;
      case 'nova':
        this.shock(e.x, e.y, 1.7); this.burst(e.x, e.y, 90, 560, GOLD, 1.4, 8);
        for (let i = 0; i < 3; i++) this.ripple(e.x, e.y, 20, 520, 0.9, GOLD, 3, i * 0.09);
        this.impulse(e.x, e.y, 3, 0.26, GOLD, 0.5);
        break;
      case 'wish':
        for (let i = 0; i < 44; i++) { const a = Math.random() * TAU, v = 120 + Math.random() * 300; this.spark(e.x, e.y, Math.cos(a) * v, Math.sin(a) * v, 0.7 + Math.random() * 0.9, 7, hue(Math.random())); }
        this.shock(e.x, e.y, 1); this.impulse(e.x, e.y, 2, 0.2, hue(this.t), 0.9);
        break;
      case 'mote': this.burst(e.x, e.y, 5, 70, ac, 0.4, 4); break;
      case 'graze': this.burst(e.x, e.y, 14, 190, ac, 0.6, 5); this.shock(e.x, e.y, 0.5); break;
      case 'bounce': this.burst(e.x, e.y, 16, 200, ink, 0.6, 5); this.kick(sim.vx, sim.vy, 0.3); this.hurt = 0.4; break;
      case 'flowbreak': this.ripple(sim.cur.x, sim.cur.y, sim.cur.R, sim.cur.R * 0.4, 0.4, HOT, 2); this.hurt = 0.5; break;
      case 'burnout': this.burst(sim.cur.x, sim.cur.y, 40, 200, HOT, 1, 6); this.impulse(sim.cur.x, sim.cur.y, 1.8, 0.14, HOT, 0.6); break;
      case 'rewind': this.hurt = 0.7; this.shock(sim.x, sim.y, -1.1); break;
      case 'back': this.ripple(e.x, e.y, 60, 6, 0.35, this.tail1, 2); break;
      case 'best': this.burst(sim.x, sim.y, 50, 360, GOLD, 1.3, 7); this.shock(sim.x, sim.y, 1); break;
      case 'dead':
        this.burst(e.x, e.y, 46, 240, e.why === 'hole' ? HOT : this.tail1, 1.3, 6);
        this.shock(e.x, e.y, e.why === 'hole' ? -1.8 : 0.8); this.impulse(e.x, e.y, 1.2, 0.12, this.tail1, 0.8); this.hurt = 1;
        break;
    }
  }

  // -------------------------------------------------------------- per frame
  update(dt, sim, x, y) {
    const c = this.cam, g = this.gl;
    this.t += dt;
    const sdt = dt * sim.slow;
    // Critically damped springs: the camera never overshoots and never snaps.
    const f = this.frameFor(sim), wp = this.final ? 1.9 : 4.1, wz = this.final ? 1.7 : 2.7;
    c.vx += ((f.x - c.x) * wp * wp - 2 * wp * c.vx) * dt; c.vy += ((f.y - c.y) * wp * wp - 2 * wp * c.vy) * dt;
    const ox = c.x, oy = c.y;
    c.x += c.vx * dt; c.y += c.vy * dt;
    const lz = Math.log(c.z), tz = Math.log(f.z);
    c.vz += ((tz - lz) * wz * wz - 2 * wz * c.vz) * dt; c.z = Math.exp(lz + c.vz * dt);
    // The sky has its own zoom floor so that the finale does not turn it into noise.
    const floor = (Math.min(g.W, g.H) / 470) * 0.55;
    this.bg.z = Math.max(c.z, floor);
    if (this.jump) this.jump = false;
    else { const k = c.z / this.bg.z; this.bg.x += (c.x - ox) * k; this.bg.y += (c.y - oy) * k; }

    if (this.final) { // the route folds itself into a constellation, last star first
      const F = this.final, n = F.p.length; F.k = Math.min(2, F.k + dt * 0.8);
      for (let i = 0; i < n; i++) { const e = smooth(F.k - (1 - i / n) * 0.7), a = sim.path[i], b = F.p[i]; F.now[i].x = lerp(a.x, b.x, e); F.now[i].y = lerp(a.y, b.y, e); }
    }

    this.novaK += ((sim.nova > 0 ? 1 : 0) - this.novaK) * damp(sim.nova > 0 ? 7 : 2, dt);
    this.press += ((sim.hold ? 1 : 0) - this.press) * damp(sim.hold ? 40 : 14, dt);
    this.lightK += (sim.light - this.lightK) * damp(12, dt);
    this.hurt = Math.max(0, this.hurt - dt * 1.8);
    this.dim += ((this.final ? 0.74 : 1) - this.dim) * damp(1.6, dt); // words need a quiet sky
    const w = this.wave; if (w.on) { w.r += dt * (0.35 + w.r * 0.9); if (w.r > 3) { w.on = 0; w.r = 9; this.palPrev = this.pal; } }
    const pk = damp(1.1, dt); for (const k in this.c) mix3(this.c[k], this.pal[k], pk, this.c[k]);

    const cm = this.comet;
    if (cm.shift) { hue(this.t * 0.12, this.tail1); mix3(cm.head, this.tail1, 0.2, this.head); } else { mix3(cm.head, GOLD, this.novaK * 0.3, this.head); mix3(cm.tail, GOLD, this.novaK * 0.7, this.tail1); }

    // Tail history, in game time, so that slow motion stretches with everything else.
    this.tAcc += sdt;
    if (this.tc === 0) { this.tc = 1; this.tx[0] = x; this.ty[0] = y; this.th = 0; }
    while (this.tAcc >= 1 / 90) {
      this.tAcc -= 1 / 90;
      this.th = (this.th + 1) % TAIL_N; this.tx[this.th] = x; this.ty[this.th] = y;
      const k = sim.state === 'fly' ? 0.05 : 0.02; this.tdx[this.th] = sim.vx * k; this.tdy[this.th] = sim.vy * k;
      this.tc = Math.min(TAIL_N, this.tc + 1);
    }
    this.tx[this.th] = x; this.ty[this.th] = y;
    for (let i = 0; i < this.tc; i++) { this.tx[i] += this.tdx[i] * sdt; this.ty[i] += this.tdy[i] * sdt; }

    const s = this.sp, dr = Math.exp(-2.6 * sdt);
    for (let i = 0; i < SPARKS; i++) { const o = i * 7; if (s[o + 4] <= 0) continue; s[o + 4] -= sdt; s[o] += s[o + 2] * sdt; s[o + 1] += s[o + 3] * sdt; s[o + 2] *= dr; s[o + 3] *= dr; }
    for (const r of this.ripples) if (r.on) { r.t += dt; if (r.t > r.dur) r.on = false; }
    for (const h of this.shocks) h.t += dt;

    // Fluid at a steady 60 Hz, whatever the display does.
    this.acc += dt;
    if (this.acc > 1 / 61) { const st = Math.min(this.acc, 1 / 30); this.acc = 0; this.stir(st, sim, x, y); }
  }

  reproject(from, to, out) { // map this frame's screen onto an older camera's
    const g = this.gl, dx = (from.x - to.x) * to.z, dy = (from.y - to.y) * to.z;
    out[0] = to.z / from.z; out[1] = (dx * this.cr - dy * this.sr) / g.W; out[2] = (dx * this.sr + dy * this.cr) / g.H; out[3] = 0; return out;
  }

  stir(dt, sim, x, y) {
    const u = this.u, g = this.gl, z = this.cam.z, k = z / g.H, slow = lerp(0.45, 1, sim.slow);
    this.reproject(this.bg, this.flu, u.re); this.flu.x = this.bg.x; this.flu.y = this.bg.y; this.flu.z = this.bg.z;
    this.uv(this.cometPx, this.cometPy, u.seg, 0); this.uv(x, y, u.seg, 2); this.cometPx = x; this.cometPy = y;
    const alive = sim.state !== 'dead';
    const vx = sim.vx * this.cr - sim.vy * this.sr, vy = sim.vx * this.sr + sim.vy * this.cr, back = sim.state === 'rewind' ? -1.4 : 1;
    const boost = 1.05 + this.novaK * 0.5;
    u.push[0] = alive ? vx * k * boost * back : 0; u.push[1] = alive ? vy * k * boost * back : 0;
    u.push[2] = alive ? (17 + this.novaK * 12) * k : 1e-4;
    const speed = Math.hypot(sim.vx, sim.vy) / 500, ia = alive ? (0.9 + speed * 2.2 + this.novaK * 1.2) * (sim.bendK > 0 && sim.state === 'fly' ? 1.6 : 1) : 0;
    u.ink[0] = this.tail1[0]; u.ink[1] = this.tail1[1]; u.ink[2] = this.tail1[2]; u.ink[3] = ia;
    u.imp.fill(0); u.impC.fill(0);
    for (let i = 0; i < 3; i++) {
      u.imp[i * 4 + 3] = 0.1; u.imp[i * 4] = -9;
      const m = this.imps[i]; if (!m) continue;
      this.uv(m.x, m.y, u.imp, i * 4); u.imp[i * 4 + 2] = m.str * 0.9; u.imp[i * 4 + 3] = m.rad;
      u.impC[i * 3] = m.col[0] * m.k; u.impC[i * 3 + 1] = m.col[1] * m.k; u.impC[i * 3 + 2] = m.col[2] * m.k;
    }
    this.imps.length = 0;
    u.hole[2] = 0; for (const b of sim.hop.bodies) if (b.type === 'hole') { this.uv(b.x, b.y, u.hole); u.hole[2] = 1; }
    const nz = g.H / this.bg.z / 500;
    u.neb[0] = this.bg.x / 500 + this.nx; u.neb[1] = this.bg.y / 500 + this.ny; u.neb[2] = this.cr * nz; u.neb[3] = this.sr * nz;
    if (this.wave.on) this.uv(this.wave.x, this.wave.y, u.wave); else u.wave[0] = u.wave[1] = 0.5;
    u.wave[2] = this.wave.r; u.wave[3] = this.wave.on;
    g.fluid({ dt: dt * slow, t: this.t, re: u.re, seg: u.seg, push: u.push, imp: u.imp, impC: u.impC, hole: u.hole, ink: u.ink, fade: this.final ? 1.3 : 0.26, inkR: (9 + this.novaK * 8) * k, neb: u.neb, wave: u.wave, pal0: this.palPrev, pal1: this.pal });
  }

  buildTail(sim) {
    const out = this.gl.tail, n = this.tc; let o = 0;
    if (n < 3 || sim.state === 'dead') { this.gl.tailN = 0; return; }
    const nova = this.novaK, W = [4.6 + nova * 3.4, 2.1 + nova, 1.7 + nova], A = [1.5, 9, 13];
    for (let j = 0; j < STRANDS; j++) {
      for (let i = 0; i < n; i++) {
        const a = mod(this.th - i, TAIL_N), b = mod(this.th - Math.min(n - 1, i + 1), TAIL_N), p = mod(this.th - Math.max(0, i - 1), TAIL_N);
        let dx = this.tx[p] - this.tx[b], dy = this.ty[p] - this.ty[b]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const q = i / (TAIL_N - 1), off = Math.sin(q * 10 - this.t * 5 + j * 2.3) * A[j] * q + (j ? (j === 1 ? 1 : -1) * 2.2 * smooth(q * 5) : 0);
        const w = W[j] * Math.pow(1 - q, 0.7) * (0.35 + 0.65 * smooth(i / 2.5)), x = this.tx[a] - dy * off, y = this.ty[a] + dx * off;
        if (j && i === 0) { out[o++] = x; out[o++] = y; out[o++] = 1; out[o++] = 1; }
        out[o++] = x - dy * w; out[o++] = y + dx * w; out[o++] = -1; out[o++] = q;
        out[o++] = x + dy * w; out[o++] = y - dx * w; out[o++] = 1; out[o++] = q;
        if (j < STRANDS - 1 && i === n - 1) { out[o++] = x; out[o++] = y; out[o++] = 1; out[o++] = 1; }
      }
    }
    this.gl.tailN = o / 4;
  }

  drawStar(sim, s, role, px) {
    const g = this.gl, C = this.c;
    if (s.vb === undefined) s.vb = this.t;
    const born = this.t - s.vb, grow = role === 'next' ? smooth(born / 0.5) : 1;
    const pop = role === 'next' ? 1 + Math.sin(Math.min(1, born / 0.6) * Math.PI) * 0.12 : 1;
    let col = C.ink;
    if (s.kind === 'ember') col = GOLD; else if (s.kind === 'wish') col = hue(this.t * 0.35 + s.seed); else if (s.kind === 'beacon') col = C.accent;
    const R = s.R * grow * pop;
    if (role === 'next') {
      const aim = this.aimStar === s ? this.aimK : 0;
      const near = clamp(1 - (Math.hypot(sim.x - s.x, sim.y - s.y) - s.R) / 150, 0, 1) * (sim.state === 'fly' ? 1 : 0);
      g.add(1, s.x, s.y, R + 26, R + 26, col, grow * (0.62 + aim * 0.4 + near * 0.5), R, 0.8 + aim * 0.5 + near, 7 + near * 8, 0, 7);
      if (s.kind === 'beacon') g.add(1, s.x, s.y, R + 30, R + 30, col, 0.35 * grow, R + 9 + Math.sin(this.t * 2) * 2, 0.7, 5, 0, 7);
      if (s.kind === 'wish') for (let k = 0; k < 3; k++) { const a = this.t * 1.7 + (k * TAU) / 3; g.add(7, s.x + Math.cos(a) * R, s.y + Math.sin(a) * R, 15, 15, col, grow); }
      const cr = s.heart * (1 + aim * 0.12);
      g.add(4, s.x, s.y, cr * 4.4, cr * 4.4, mix3(col, C.accent, 0.45, [0, 0, 0]), grow * (0.85 + aim * 0.45), cr * grow, s.seed, 0.8 + aim * 0.6);
      if (s.belt) { const b = s.belt, br = beltRadius(s); g.add(5, s.x, s.y, br + 16, br + 16, mul3(C.b || this.pal.b, 0.9), grow, br, s.seed, 0, b.a0 + b.w * sim.t, b.n, b.half * 2); }
      return;
    }
    // The star you are on: its ring is a fuse, burning down behind you.
    const a = Math.atan2(sim.y - s.y, sim.x - s.x), rem = sim.zen || !Number.isFinite(sim.bar) ? 9 : (Math.max(0, sim.bar) / s.T) * TAU;
    const inOrbit = sim.state === 'orbit', since = this.t - (s.caughtAt ?? -9), fl = Math.max(0, 1 - since * 1.6);
    const risk = inOrbit && sim.flow > 1 ? clamp(1 - rem / 2.2, 0, 1) : 0;
    const life = Number.isFinite(sim.life) && !sim.zen ? clamp(sim.life / (s.T * 1.2), 0, 1) : 1;
    const flick = life < 1 ? 0.55 + 0.45 * Math.sin(this.t * (26 - life * 14)) * (1 - life) + life * 0.45 : 1;
    const rc = mix3(col, HOT, risk * 0.8, [0, 0, 0]);
    if (inOrbit) {
      g.add(1, s.x, s.y, s.R + 28, s.R + 28, rc, (0.95 + fl) * flick, s.R, 0.95 + fl * 1.4, 7 + fl * 8, a, rem >= TAU ? 7 : rem, sim.spin, 0.15);
      if (rem < TAU && rem > 0.02) {
        const b = a + sim.spin * rem, bx = s.x + Math.cos(b) * s.R, by = s.y + Math.sin(b) * s.R;
        g.add(0, bx, by, 15, 15, mix3(C.accent, HOT, risk, [0, 0, 0]), 0.9, 2.4);
        if (Math.random() < 0.35) this.spark(bx, by, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, 0.35, 3, risk > 0.3 ? HOT : C.accent);
      }
      for (const m of s.motes) if (m.on) g.add(7, s.x + Math.cos(m.a) * s.R, s.y + Math.sin(m.a) * s.R, 14, 14, C.accent, 0.9);
    } else g.add(1, s.x, s.y, s.R + 20, s.R + 20, col, 0.22, s.R, 0.8, 5, 0, 7);
    const cr = s.heart * (1 + fl * 0.45 + Math.sin(this.t * 2.1) * 0.03);
    g.add(4, s.x, s.y, cr * 4.4, cr * 4.4, mix3(col, C.accent, 0.4, [0, 0, 0]), (0.9 + fl * (0.7 - this.novaK * 0.3)) * flick, cr, s.seed, 1 + fl * 0.7);
  }

  draw(sim, x, y) {
    const g = this.gl, C = this.c, c = this.cam, px = 1 / c.z, u = this.u;
    const play = !this.final;
    g.begin();
    // Where you have been: the constellation so far.
    const P = this.final ? this.final.now : sim.path, lit = this.final ? this.final.lit : P.length, from = this.final ? 1 : Math.max(1, P.length - 5);
    for (let i = from; i < P.length; i++) {
      const a = P[i - 1], b = P[i], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) / 2, on = i < lit ? 1 : 0;
      const w = this.final ? (on ? 2.2 : 0.8) * px * this.dpr : 1.2 * px * this.dpr;
      g.add(6, (a.x + b.x) / 2, (a.y + b.y) / 2, L * 0.97, w * 1.6, this.final && on ? C.accent : C.ink, this.final ? 0.18 + on * 0.75 : 0.2, 0, 0, 0, Math.atan2(dy, dx));
    }
    for (let i = this.final ? 0 : Math.max(0, P.length - 6); i < P.length - (play ? 1 : 0); i++) {
      const p = P[i], on = i < lit, fl = this.final ? Math.max(0, 1 - Math.abs(this.final.pos - i) * 0.5) : 0, r = this.final ? (p.h ? 13 : 8) * px * this.dpr * (1 + fl * 1.6) : 14;
      g.add(this.final && p.h ? 7 : 0, p.x, p.y, r * 1.3, r * 1.3, p.e ? GOLD : p.h ? C.accent : C.ink, (this.final ? (on ? 1 : 0.3) : 0.5) + fl, 2.5);
    }

    if (play) {
      this.buildTail(sim);
      if (sim.state === 'orbit' && !(this.titleK > 0.5)) {
        const n = this.pts; n.length = 0;
        const r = sim.look(n, 1.4), gd = sim.zen ? 1 : tune(sim.cur.i).guide, want = r.star ? clamp(1.5 - r.b / r.star.heart, 0.35, 1) * clamp(1 - (sim.cur.i - 6) / 30, 0.25, 1) : 0;
        this.aimStar = r.star || this.aimStar; this.aimK += (want - this.aimK) * 0.35;
        const cnt = n.length / 2, max = Math.max(5, cnt * gd), sh = mod(this.t * 7, 1);
        for (let i = 1; i < max && i < cnt; i++) { const f = i / max; g.add(0, n[i * 2], n[i * 2 + 1], (4.2 - f * 1.4) * Math.max(1, px * this.dpr), (4.2 - f * 1.4) * Math.max(1, px * this.dpr), r.star ? C.accent : C.ink, (1 - f * f) * (r.star ? 1.1 : 0.62) * clamp(sim.orbitT * 4, 0, 1) * (0.75 + 0.25 * Math.sin((f * 9 - sh * TAU))), 1.6); }
      } else this.aimK *= 0.9;
      this.drawStar(sim, sim.cur, 'cur', px);
      if (this.titleK < 0.98) for (const s of sim.hop.stars) this.drawStar(sim, s, 'next', px);
      let hole = null;
      if (this.titleK < 0.98) for (const b of sim.hop.bodies) {
        if (b.vb === undefined) b.vb = this.t;
        const k = smooth((this.t - b.vb) / 0.6), near = clamp(1 - (Math.hypot(x - b.x, y - b.y) - b.body) / 70, 0, 1);
        if (b.type === 'hole') { hole = b; g.add(3, b.x, b.y, b.body * 6.2 * k, b.body * 6.2 * k, this.pal.b, 1, b.body * k); }
        else {
          const la = Math.atan2(sim.cur.y - b.y, sim.cur.x - b.x);
          g.add(2, b.x, b.y, b.body * 2.3 * k, b.body * 2.3 * k, hue(b.seed * 0.9 + 0.02).map((v, i) => lerp(v, this.pal.b[i], 0.45) * 0.95), 1 + near, b.body * k, b.seed, b.seed > 0.55 ? 1 : 0, Math.cos(la), Math.sin(la));
        }
        g.add(1, b.x, b.y, b.field * 0.62, b.field * 0.62, C.ink, 0.1 * k + near * 0.25, b.body + 30, 0.6, 3 + near * 10, 0, 7);
      }
      for (const m of sim.hop.motes) if (m.on && this.titleK < 0.5) g.add(7, m.x, m.y, 17, 17, C.accent, 0.75 + 0.25 * Math.sin(this.t * 5 + m.x));
      this.lens = hole;
      if (sim.state === 'fly' && sim.bendK > 0.01) { // the thread that pulls you home
        const t = sim.target(), dx = t.x - x, dy = t.y - y, L = Math.hypot(dx, dy) / 2;
        g.add(6, x + dx / 2, y + dy / 2, L, 3.5 + Math.sin(this.t * 40) * 0.6, this.tail1, 0.55 * sim.bendK, 0.6, 0, 0, Math.atan2(dy, dx));
        g.add(1, x, y, 60, 60, this.tail1, 0.6 * sim.bendK, 16 + 22 * mod(-this.t * 3, 1), 0.8, 4, 0, 7);
      }
    } else { g.tailN = 0; this.lens = null; }

    for (const r of this.ripples) if (r.on && r.t > 0) { const k = r.t / r.dur, e = 1 - (1 - k) ** 3, R = lerp(r.r0, r.r1, e), f = (1 - k) ** 1.6; g.add(1, r.x, r.y, R + 24, R + 24, r.col, f * 1.1, R, r.w * (1 - k * 0.6), 5 + 6 * f, 0, 7); }
    const s = this.sp; for (let i = 0; i < SPARKS; i++) { const o = i * 7; if (s[o + 4] <= 0) continue; const k = s[o + 4] / s[o + 5]; g.add(0, s[o], s[o + 1], s[o + 6] * (0.5 + k), s[o + 6] * (0.5 + k), this.spc[i], k * 1.2, 1.7); }

    if (this.ghost && play) { const q = this.ghost; g.add(0, q.x, q.y, 16, 16, C.ink, 0.35, 2.2); g.add(1, q.x, q.y, 16, 16, C.ink, 0.4, 7, 0.6, 2, 0, 7); }
    if (play && sim.state !== 'dead') {
      const nv = this.novaK, tw = 1 + Math.sin(this.t * 17) * 0.05;
      g.add(0, x, y, (42 + nv * 46) * tw, (42 + nv * 46) * tw, this.tail1, 0.5 + nv * 0.35, 2.6);
      g.add(0, x, y, 13 + nv * 5, 13 + nv * 5, this.head, 1.6, 1.15);
      if (nv > 0.05) g.add(7, x, y, 80 * nv, 80 * nv, GOLD, 0.9 * nv);
      if (Number.isFinite(sim.echoes)) for (let k = 0; k < sim.echoes; k++) { const a = this.t * 3.1 + (k * TAU) / sim.echoes; g.add(0, x + Math.cos(a) * 15, y + Math.sin(a) * 15, 5.5, 5.5, C.ink, 1, 1.3); }
    }
    if (this.keyA > 0.01) {
      const d = this.dpr, w = Math.min(300, this.cw * 0.62) / 2, h = 13, o = [0, 0];
      this.fromPx(0, -g.H / 2 + (this.safeB + 38 - this.press * 2) * d, o);
      const full = sim.light > 0.985 && sim.nova <= 0 ? 0.5 + 0.5 * Math.sin(this.t * 8) : 0;
      g.add(8, o[0], o[1], (w + 14) * d * px, (h + 14) * d * px, mix3(mix3(this.tail1, C.accent, 0.35, [0, 0, 0]), HOT, sim.light < 0.12 ? 0.6 : 0, [0, 0, 0]), this.keyA, sim.zen ? 1 : this.lightK, this.press, Math.max(this.novaK, full), -this.rot);
    }

    // Post: shock rings, the lens of a black hole, slow-motion dim.
    u.shock.fill(0);
    this.shocks.forEach((h, i) => { if (h.t > 1.1 || !h.a) return; this.uv(h.x, h.y, u.shock, i * 4); u.shock[i * 4 + 2] = 0.03 + (1 - (1 - h.t / 1.1) ** 2) * 0.85; u.shock[i * 4 + 3] = h.a * (1 - h.t / 1.1) ** 2; });
    u.lens.fill(0); if (this.lens) { this.uv(this.lens.x, this.lens.y, u.lens); u.lens[2] = (this.lens.body * 2.1 * c.z) / g.H; u.lens[3] = smooth((this.t - this.lens.vb) / 0.8); }
    if (this.bare) { g.n = g.tailN = 0; } // just the sky, for the picture you share
    const re = this.reproject(this.bg, this.flu, u.re), st = this.calm ? 0 : 0.02 + this.novaK * 0.035;
    g.frame({
      x: c.x, y: c.y, z: c.z, rot: this.rot, bx: this.bg.x, by: this.bg.y, bz: this.bg.z, sx: c.vx * st, sy: c.vy * st, t: this.t, re,
      nova: this.novaK, dim: this.dim * (1 - this.hurt * 0.12), bg0: C.bg0, bg1: C.bg1, warm: GOLD, shock: u.shock, lens: u.lens,
      tail0: this.head, tail1: this.tail1, tailGain: 1.25 + this.novaK * 0.6, pt: 1.5 * this.dpr, grain: 1,
    });
  }
}
export { regionOf };
