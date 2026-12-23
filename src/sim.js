import { TAU, clamp, mod, wrapPi, damp } from './core.js';
import {
  DT, CAPTURE_PAD, COMET_R, REGION_LEN, tune, genHop, firstStar, placeStar, pull, trace,
  beltRadius, beltBlocks, regionOf,
} from './world.js';

// The whole game, with no idea that a screen exists. Fixed 120 Hz steps, seeded, repeatable.
// The view reads its fields and drains `events`.

export const BAR = 1.25;         // laps you may stay before flow halves: every launch angle comes round once
export const NOVA_TIME = 7;
const BEND_DRAIN = 0.62;         // light per second
const BEND_GRACE = 0.13;         // a tap is never a bend
const HOLD_LIMIT = 3.2;          // seconds in the dark before a flight is over

export class Sim {
  constructor({ seed, mode = 'drift', best = 0, teach = false }) {
    this.seed = seed >>> 0;
    this.mode = mode;
    this.best = best;
    this.beaten = false;
    this.teach = teach ? 0 : -1;
    this.zen = mode === 'zen';
    this.rush = mode === 'rush';
    this.t = 0;
    this.clock = this.rush ? 60 : 0;
    this.events = [];

    this.score = 0; this.flow = 1; this.streak = 0; this.light = 0.5; this.nova = 0;
    this.echoes = this.zen || this.rush ? Infinity : 1;
    this.stats = { stars: 0, hearts: 0, streak: 0, flow: 1, dust: 0, grazes: 0, novas: 0, embers: 0, bends: 0, rewinds: 0, region: 0, saves: 0, wishes: 0 };

    this.cur = firstStar(this.seed);
    this.hop = genHop(this.seed, 1, this.cur, 0);
    this.path = [{ x: 0, y: 0, h: 0 }];
    this.past = [];

    this.state = 'orbit';
    this.spin = 1;
    this.x = this.px = 0; this.y = this.py = -this.cur.R;
    this.vx = (TAU / this.cur.T) * this.cur.R; this.vy = 0;
    this.V = tune(1).V;
    this.bar = Infinity; this.life = Infinity; this.orbitT = 0;
    this.hold = false; this.heldFromLaunch = false;
    this.launchT = 0; this.bent = 0; this.bendK = 0; this.passed = this.doomed = false;
    this.trail = []; this.rw = null;
    this.slow = 1; this.dip = 0;
    this.cause = '';
  }

  emit(k, o = {}) { o.k = k; this.events.push(o); }
  get over() { return this.state === 'dead'; }

  // -------------------------------------------------------------- input: one key
  press() {
    this.hold = true;
    if (this.state !== 'orbit' || this.orbitT < 0.05) { this.heldFromLaunch = false; return; }
    if (this.teach >= 0 && this.teach < 2) {
      const r = this.look();
      if (!r.star) { this.emit('early'); return; } // you cannot fail the first two
    }
    this.launch();
  }
  release() { this.hold = false; this.heldFromLaunch = false; }

  launch(forced = false) {
    const sp = Math.hypot(this.vx, this.vy) || 1;
    this.from = { x: this.x, y: this.y, vx: this.vx, vy: this.vy };
    this.vx = (this.vx / sp) * this.V;
    this.vy = (this.vy / sp) * this.V;
    this.state = 'fly';
    this.launchT = this.t;
    this.heldFromLaunch = this.hold;
    this.bent = 0; this.bendK = 0; this.passed = this.doomed = false;
    this.trail = [this.x, this.y];
    for (const b of this.hop.bodies) { b.minD = 1e9; b.grazed = false; }
    if (this.teach >= 0) this.teach++;
    this.emit('launch', { x: this.x, y: this.y, forced });
  }

  // Where would letting go right now take you?
  look(pts = null, maxT = 1.5) {
    const sp = Math.hypot(this.vx, this.vy) || 1;
    return trace(this.x, this.y, (this.vx / sp) * this.V, (this.vy / sp) * this.V, this.hop, this.t, maxT, pts, 5);
  }

  // -------------------------------------------------------------- one tick
  step() {
    if (this.state === 'dead') return;
    this.t += DT;
    this.px = this.x; this.py = this.y;
    for (const s of this.hop.stars) placeStar(s, this.t);
    if (this.cur.R !== this.cur.R0) this.cur.R += (this.cur.R0 - this.cur.R) * damp(5, DT);

    if (this.nova > 0) {
      this.nova -= DT;
      this.light = 0.45 + 0.55 * clamp(this.nova / NOVA_TIME, 0, 1);
      if (this.nova <= 0) { this.nova = 0; this.emit('novaend'); }
    }
    let slow = 1;
    if (this.state === 'orbit') slow = this.stepOrbit();
    else if (this.state === 'fly') slow = this.stepFly();
    else if (this.state === 'rewind') this.stepRewind();

    if (this.rush && this.state !== 'dead') {
      this.clock -= DT;
      if (this.clock <= 0) { this.clock = 0; this.die('time'); }
    }
    if (this.dip > 0) { this.dip -= DT; slow = Math.min(slow, 0.34); }
    this.slow += (slow - this.slow) * damp(slow < this.slow ? 34 : 11, DT);
  }

  stepOrbit() {
    const c = this.cur, R = c.R;
    this.orbitT += DT;
    // Steer the velocity towards a circular flow around the star. Entering, orbiting and
    // leaving are one continuous motion: nothing ever snaps.
    const rx = this.x - c.x, ry = this.y - c.y, r = Math.hypot(rx, ry) || 1e-6;
    const nx = rx / r, ny = ry / r, s = this.spin;
    const U = (TAU / c.T) * R, lam = (this.V / R) * 0.95;
    const rad = clamp((R - r) * lam * 0.6, -this.V, this.V);
    const k = damp(lam, DT);
    const cf = ((U * U) / R) * Math.min(1, r / R) * DT;
    this.vx += (-ny * s * U + nx * rad - this.vx) * k - nx * cf;
    this.vy += (nx * s * U + ny * rad - this.vy) * k - ny * cf;
    this.x += this.vx * DT;
    this.y += this.vy * DT;

    for (const m of c.motes) if (m.on && this.orbitT > 0.2) this.tryMote(m, 15);

    if (!this.zen) {
      this.bar -= DT;
      if (this.bar <= 0 && this.flow > 1) {
        this.flow = this.flow >> 1;
        this.bar = c.T;
        this.emit('flowbreak', { flow: this.flow });
      }
      this.life -= DT;
      if (this.life <= 0) { this.emit('burnout'); this.launch(true); return 1; }
    }
    if (this.teach >= 0 && this.teach < 2) {
      const l = this.look();
      if (l.star && l.b < l.star.heart * 0.55) return 0.03;
    }
    return 1;
  }

  target() {
    const st = this.hop.stars;
    if (st.length === 1) return st[0];
    let best = st[0], bd = 9;
    for (const s of st) {
      const d = Math.abs(wrapPi(Math.atan2(s.y - this.y, s.x - this.x) - Math.atan2(this.vy, this.vx)));
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  stepFly() {
    const ft = this.t - this.launchT, nova = this.nova > 0;
    let slow = 1;
    pull(this.hop.bodies, this, DT);

    // Holding curves you home, and spends light.
    const want = this.hold && this.light > 0 && (!this.heldFromLaunch || ft > BEND_GRACE);
    this.bendK = clamp(this.bendK + (want ? DT * 9 : -DT * 12), 0, 1);
    if (this.bendK > 0) {
      const tg = this.target();
      const a = Math.atan2(this.vy, this.vx), to = Math.atan2(tg.y - this.y, tg.x - this.x);
      const w = (this.V / 112) * this.bendK * DT;
      const turn = clamp(wrapPi(to - a), -w, w);
      const c = Math.cos(turn), s = Math.sin(turn), vx = this.vx;
      this.vx = vx * c - this.vy * s;
      this.vy = vx * s + this.vy * c;
      if (this.bent === 0) { this.doomed = !trace(this.x, this.y, this.vx, this.vy, this.hop, this.t, 1.4).star; this.emit('bend'); } // was this flight lost without you?
      this.bent += DT * this.bendK;
      if (!nova && !this.zen) {
        this.light = Math.max(0, this.light - BEND_DRAIN * this.bendK * DT);
        if (this.light === 0) this.emit('dry');
      }
    }
    this.x += this.vx * DT;
    this.y += this.vy * DT;
    const tr = this.trail, n = tr.length;
    if (Math.hypot(this.x - tr[n - 2], this.y - tr[n - 1]) > 9) tr.push(this.x, this.y);

    for (const b of this.hop.bodies) {
      const d = Math.hypot(this.x - b.x, this.y - b.y);
      if (d < b.body + COMET_R * 0.6) { this.fail(b.type); return 1; }
      if (d < b.body + 34) {
        slow = Math.min(slow, 0.7);
        if (d > b.minD + 0.01 && !b.grazed) {
          b.grazed = true;
          const gain = this.gain(b.type === 'hole' ? 5 : 2);
          this.score += gain;
          this.stats.grazes++;
          this.addLight(0.14);
          this.emit('graze', { x: this.x, y: this.y, gain, body: b });
          this.checkBest();
        }
      }
      b.minD = Math.min(b.minD, d);
    }
    for (const m of this.hop.motes) if (m.on) this.tryMote(m, nova ? 60 : 21);

    let away = true, near = 1e9;
    for (const s of this.hop.stars) {
      const rx = this.x - s.x, ry = this.y - s.y, r = Math.hypot(rx, ry);
      const rv = rx * this.vx + ry * this.vy;
      if (s.belt && !nova && rv < 0 && r < beltRadius(s) && r > s.R + CAPTURE_PAD &&
          beltBlocks(s.belt, Math.atan2(ry, rx), this.t)) {
        const nx = rx / r, ny = ry / r, d = this.vx * nx + this.vy * ny;
        this.vx -= 2 * d * nx; this.vy -= 2 * d * ny;
        this.emit('bounce', { x: this.x, y: this.y });
        continue;
      }
      if (r <= s.R + CAPTURE_PAD + (nova ? 12 : 0)) { this.capture(s, rx, ry); return 1; }
      if (rv < 0) away = false;
      near = Math.min(near, r - s.R);
    }
    if (away && ft > 0.12) {
      if (!this.passed && near < 60) { this.passed = true; this.emit('close', { x: this.x, y: this.y }); }
      // Just missed: a heartbeat of slow time in which holding can still save you.
      if (near < 70 && (this.light > 0.04 || nova)) slow = Math.min(slow, 0.42);
      if (near > (this.bendK > 0 ? 420 : 210)) { this.fail('void'); return 1; }
    }
    if (ft > HOLD_LIMIT) { this.fail('void'); return 1; }
    if (this.teach === 3 && !this.hold && this.light > 0 && away) slow = Math.min(slow, 0.12);
    return slow;
  }

  tryMote(m, reach) {
    if (m.orbit) { m.x = this.cur.x + Math.cos(m.a) * this.cur.R; m.y = this.cur.y + Math.sin(m.a) * this.cur.R; }
    if (Math.hypot(this.x - m.x, this.y - m.y) > reach) return;
    m.on = false;
    this.stats.dust++;
    this.addLight(0.035);
    this.emit('mote', { x: m.x, y: m.y });
  }
  addLight(v) { if (this.nova <= 0) this.light = Math.min(1, this.light + v); }
  gain(base) { return base * this.flow * (this.nova > 0 ? 2 : 1); }
  checkBest() {
    if (!this.beaten && this.best > 0 && this.score > this.best) { this.beaten = true; this.emit('best'); }
  }

  capture(s, rx, ry) {
    const sp = Math.hypot(this.vx, this.vy), cross = rx * this.vy - ry * this.vx, b = Math.abs(cross) / sp;
    const clean = this.bent < 0.06;
    const heart = clean && b <= s.heart * (this.nova > 0 ? 1.6 : 1);
    const st = this.stats;
    const saved = this.doomed || this.passed;

    this.past.push(this.cur);
    if (this.past.length > 3) this.past.shift();
    s.bx = s.x; s.by = s.y; s.held = true; s.belt = null; s.mv = null;
    this.cur = s;
    for (const m of s.motes) { m.x = s.x + Math.cos(m.a) * s.R0; m.y = s.y + Math.sin(m.a) * s.R0; }
    st.stars++;
    this.path.push({ x: s.x, y: s.y, h: heart ? 1 : 0, e: s.kind === 'ember' ? 1 : 0 });
    this.hop = genHop(this.seed, s.i + 1, s, this.hop.heading);
    for (const q of this.hop.stars) placeStar(q, this.t);
    this.V = tune(s.i + 1).V;

    if (heart) { this.flow++; this.streak++; st.hearts++; this.dip = 0.045; this.addLight(0.17); }
    else { this.streak = 0; if (clean) this.addLight(0.05); }
    if (!clean) st.bends++;
    if (saved) st.saves++;
    st.streak = Math.max(st.streak, this.streak);
    st.flow = Math.max(st.flow, this.flow);
    const ember = s.kind === 'ember';
    if (ember) { st.embers++; this.addLight(0.2); }
    const gain = this.gain(ember ? 3 : 1);
    this.score += gain;
    if (this.rush && heart) this.clock = Math.min(60, this.clock + Math.max(0.25, 1 - this.stats.stars / 80)); // buys less and less, so it always ends

    // Which way round? Angular momentum decides, except dead centre, where we pick the kinder side.
    this.spin = cross >= 0 ? 1 : -1;
    if (b < s.R * 0.3) {
      const q = this.hop.stars[0], D = Math.hypot(q.x - s.x, q.y - s.y), al = Math.atan2(q.y - s.y, q.x - s.x);
      const beta = Math.acos(clamp(s.R / D, -1, 1)), out = Math.atan2(-ry, -rx);
      const wait = d => mod(d * (al - d * beta - out), TAU);
      const score = d => { const w = wait(d); return w < 0.9 ? w + TAU : w; };
      this.spin = score(1) <= score(-1) ? 1 : -1;
    }
    this.state = 'orbit';
    this.orbitT = 0;
    this.bar = s.T * BAR + 0.15;
    this.life = s.life;
    this.emit('catch', { x: s.x, y: s.y, star: s, heart, clean, ember, gain, saved, late: this.passed, streak: this.streak, flow: this.flow, cx: this.x, cy: this.y });

    if (s.gift) {
      let g = s.gift;
      if (g === 'echo' && this.echoes >= 3) g = 'dust';
      if (g === 'dust') st.dust += 10;
      if (g === 'riches') st.dust += 40;
      if (g === 'echo') this.echoes++;
      if (g === 'nova') this.light = 1;
      st.wishes++;
      this.emit('wish', { x: s.x, y: s.y, gift: g });
    }
    if ((heart || s.gift === 'nova') && this.light >= 1 && this.nova <= 0) {
      this.nova = NOVA_TIME; st.novas++;
      this.emit('nova', { x: s.x, y: s.y });
    } else if (heart && this.nova > 0) this.nova = Math.min(NOVA_TIME, this.nova + 0.8);
    if (s.i % REGION_LEN === 0) {
      const r = regionOf(s.i);
      st.region = Math.max(st.region, r);
      if (this.echoes < 3) this.echoes++;
      this.emit('region', { r });
    }
    if (this.teach > 4) { this.teach = -1; this.emit('taught'); }
    this.checkBest();
  }

  fail(why) {
    // An echo undoes any mistake but one: nothing rewinds a black hole.
    if (this.echoes > 0 && (why !== 'hole' || this.zen || this.rush)) {
      if (Number.isFinite(this.echoes)) this.echoes--;
      this.stats.rewinds++;
      this.flow = Math.max(1, this.flow >> 1);
      this.streak = 0;
      this.trail.push(this.x, this.y);
      this.rw = { t: 0, n: this.trail.length / 2, dur: 0.42 + Math.min(0.4, this.trail.length * 0.003) };
      this.state = 'rewind';
      this.emit('rewind', { why, left: this.echoes });
      return;
    }
    this.die(why);
  }

  stepRewind() {
    const w = this.rw;
    w.t += DT / w.dur;
    const e = clamp(w.t, 0, 1), q = (1 - e * e * (3 - 2 * e)) * (w.n - 1);
    const k = Math.min(w.n - 2, Math.floor(q)), f = q - k, tr = this.trail;
    this.x = tr[k * 2] + (tr[k * 2 + 2] - tr[k * 2]) * f;
    this.y = tr[k * 2 + 1] + (tr[k * 2 + 3] - tr[k * 2 + 1]) * f;
    if (w.t < 1) return;
    Object.assign(this, this.from);
    this.state = 'orbit';
    this.orbitT = 0;
    this.bar = this.cur.T * BAR;
    this.life = Math.max(this.life, this.cur.T * 2.5);
    if (this.light < 0.15) this.light = 0.15;
    this.rw = null;
    if (this.teach > 0) this.teach--;
    this.emit('back', { x: this.x, y: this.y });
  }

  die(why) {
    this.cause = why;
    this.state = 'dead';
    this.emit('dead', { why, x: this.x, y: this.y });
  }
}
