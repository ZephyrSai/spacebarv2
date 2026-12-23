import { clamp, lerp } from './core.js';

// Generated music and sound: no files. The rule that makes it satisfying: every sound you cause is a
// note of the chord that is playing, and a streak walks up the scale.
const hz = n => 440 * Math.pow(2, (n - 69) / 12);
const LYD = [0, 2, 4, 6, 7, 9, 11], MAJ = [0, 2, 4, 5, 7, 9, 11], DOR = [0, 2, 3, 5, 7, 9, 10], MIN = [0, 2, 3, 5, 7, 8, 10], PHR = [0, 1, 3, 5, 7, 8, 10];
const SONGS = [ // root, scale, chord roots (scale degrees), tempo, five safe degrees for melody
  { root: 50, sc: MAJ, ch: [0, 4, 5, 3], bpm: 88, mel: [0, 1, 2, 4, 5] },
  { root: 45, sc: DOR, ch: [0, 3, 6, 3], bpm: 92, mel: [0, 2, 3, 4, 6] },
  { root: 52, sc: MAJ, ch: [0, 2, 3, 4], bpm: 96, mel: [0, 1, 2, 4, 5] },
  { root: 47, sc: MIN, ch: [0, 5, 2, 6], bpm: 100, mel: [0, 2, 3, 4, 6] },
  { root: 49, sc: LYD, ch: [0, 1, 4, 0], bpm: 104, mel: [0, 1, 2, 4, 5] },
  { root: 40, sc: PHR, ch: [0, 1, 0, 6], bpm: 100, mel: [0, 2, 3, 4, 6] },
  { root: 48, sc: LYD, ch: [0, 4, 1, 5], bpm: 108, mel: [0, 1, 2, 4, 5] },
];

export class Sound {
  constructor() { this.ctx = null; this.vol = { music: 0.7, fx: 0.8 }; this.song = SONGS[0]; this.step = 0; this.next = 0; this.heat = 0; this.nova = 0; this.moteN = 0; this.quiet = true; }

  unlock() { // browsers only allow sound after a key or a tap
    if (this.ctx) { if (this.ctx.state === 'suspended' && !this.held) this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const x = this.ctx = new AC({ latencyHint: 'interactive' });
    const G = v => { const g = x.createGain(); g.gain.value = v; return g; };
    const F = (t, f, q = 0.7) => { const b = x.createBiquadFilter(); b.type = t; b.frequency.value = f; b.Q.value = q; return b; };
    const comp = x.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3.5; comp.release.value = 0.2;
    this.out = G(0.9); comp.connect(this.out); this.out.connect(x.destination);
    this.lp = F('lowpass', 1800); this.music = G(this.vol.music); this.music.connect(this.lp); this.lp.connect(comp);
    this.fx = G(this.vol.fx); this.fx.connect(comp);
    // Space: two crossed echoes, much lighter than a convolution reverb.
    this.send = G(0.42); const d1 = x.createDelay(1), d2 = x.createDelay(1), f1 = G(0.44), f2 = G(0.44), t = F('lowpass', 2600), p1 = x.createStereoPanner(), p2 = x.createStereoPanner();
    d1.delayTime.value = 0.255; d2.delayTime.value = 0.34; p1.pan.value = -0.6; p2.pan.value = 0.6;
    this.send.connect(t); t.connect(d1); t.connect(d2); d1.connect(f1); f1.connect(d2); d2.connect(f2); f2.connect(d1); d1.connect(p1); d2.connect(p2); p1.connect(comp); p2.connect(comp);
    const n = x.createBuffer(1, x.sampleRate, x.sampleRate), nd = n.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.noiseBuf = n;
    // Pad: four voices that never stop, only change note.
    this.padF = F('lowpass', 700, 0.4); this.padG = G(0.0001); this.padF.connect(this.padG); this.padG.connect(this.music); this.padG.connect(this.send);
    this.pad = [0, 1, 2, 3].map(i => { const o = x.createOscillator(), g = G(i ? 0.07 : 0.11), p = x.createStereoPanner(); p.pan.value = [0, -0.5, 0.5, 0.15][i]; o.type = i === 0 ? 'triangle' : 'sawtooth'; o.detune.value = [0, -7, 6, 3][i]; o.connect(g); g.connect(p); p.connect(this.padF); o.start(); return o; });
    // The pull: a low hum that swells while you bend.
    this.pullG = G(0); this.pullF = F('bandpass', 300, 2.2); this.pullF.connect(this.pullG); this.pullG.connect(this.fx); this.pullG.connect(this.send);
    this.pullO = [0, 1].map(i => { const o = x.createOscillator(); o.type = 'sawtooth'; o.detune.value = i ? 9 : -9; o.frequency.value = 110; o.connect(this.pullF); o.start(); return o; });
    this.next = x.currentTime + 0.05;
  }
  setVol(k, v) { this.vol[k] = v; if (this.ctx) (k === 'music' ? this.music : this.fx).gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  hold(on) { this.held = on; if (this.ctx) on ? this.ctx.suspend() : this.ctx.resume(); }

  deg(d, oct = 0) { const s = this.song, n = s.sc.length; return s.root + s.sc[((d % n) + n) % n] + 12 * (Math.floor(d / n) + oct); }
  mel(i, oct = 1) { const m = this.song.mel; return this.deg(m[((i % 5) + 5) % 5], oct + Math.floor(i / 5)); }

  note(n, t, len, v, type = 'sine', bus = this.fx, wet = 0.5, slide = 0) {
    const x = this.ctx, o = x.createOscillator(), g = x.createGain();
    o.type = type; o.frequency.setValueAtTime(hz(n), t); if (slide) o.frequency.exponentialRampToValueAtTime(hz(n + slide), t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0004, t + len);
    o.connect(g); g.connect(bus); if (wet) { const w = x.createGain(); w.gain.value = wet * (bus === this.music ? this.vol.music : this.vol.fx); g.connect(w); w.connect(this.send); }
    o.start(t); o.stop(t + len + 0.02);
  }
  bell(n, t, v, len = 0.9) { this.note(n, t, len, v, 'sine', this.fx, 0.8); this.note(n + 12, t, len * 0.5, v * 0.45, 'sine', this.fx, 0.6); this.note(n + 19.02, t, len * 0.22, v * 0.28, 'triangle', this.fx, 0.3); }
  noise(t, len, v, f0, f1, q = 1, bus = this.fx) {
    const x = this.ctx, s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + Math.min(0.03, len * 0.3)); g.gain.exponentialRampToValueAtTime(0.0004, t + len);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + len + 0.02);
  }

  on(e) {
    const x = this.ctx; if (!x || x.state !== 'running') return; const t = x.currentTime;
    switch (e.k) {
      case 'launch': this.noise(t, 0.26, 0.12, 700, 3200, 0.9); this.note(this.mel(0, 1), t, 0.12, 0.09, 'triangle', this.fx, 0.3, 7); break;
      case 'catch': {
        const k = Math.min(e.streak, 15);
        this.note(this.deg(0, -1) + 12, t, 0.22, 0.32, 'sine', this.fx, 0, -14);
        if (e.heart) { this.bell(this.mel(k + 1, 1), t, 0.24); if (k > 2) this.bell(this.mel(k + 3, 1), t + 0.07, 0.12, 0.6); if (k > 5) this.bell(this.mel(k + 5, 1), t + 0.14, 0.09, 0.5); }
        else this.note(this.mel(e.flow % 5, 1), t, 0.4, 0.14, 'triangle', this.fx, 0.7);
        if (e.saved) this.note(this.mel(4, 1), t + 0.09, 0.4, 0.12, 'triangle', this.fx, 0.8, 5);
        if (e.ember) for (let i = 0; i < 5; i++) this.bell(this.mel(4 + i * 2, 1), t + i * 0.055, 0.12, 0.5);
        break; }
      case 'mote': this.bell(this.mel(7 + (this.moteN++ % 6), 1), t, 0.075, 0.35); break;
      case 'graze': this.noise(t, 0.4, 0.16, 500, 5200, 2); this.bell(this.mel(9, 1), t + 0.05, 0.13, 0.5); break;
      case 'close': this.note(this.deg(0, 0), t, 0.5, 0.12, 'sine', this.fx, 0.6, -3); break;
      case 'bounce': this.note(38, t, 0.16, 0.3, 'triangle', this.fx, 0.3, -10); this.noise(t, 0.12, 0.2, 2200, 500, 1); break;
      case 'flowbreak': this.note(this.mel(3, 0), t, 0.3, 0.14, 'triangle', this.fx, 0.4, -5); break;
      case 'burnout': this.noise(t, 0.5, 0.2, 900, 120, 0.8); break;
      case 'nova': this.noise(t, 1.1, 0.26, 300, 7000, 0.7); [0, 2, 4, 7, 9].forEach((d, i) => { this.note(this.deg(d, 1), t + i * 0.035, 1.5, 0.12, 'sawtooth', this.fx, 0.7); }); this.note(this.deg(0, -1), t, 1.2, 0.4, 'sine', this.fx, 0); break;
      case 'novaend': this.note(this.mel(4, 1), t, 0.7, 0.1, 'triangle', this.fx, 0.7, -12); break;
      case 'wish': for (let i = 0; i < 12; i++) this.bell(this.mel(3 + ((i * 7) % 12), 1), t + i * 0.05, 0.1, 0.6); break;
      case 'region': [0, 4, 7, 9, 11, 14].forEach((d, i) => this.bell(this.deg(d, 1), t + 0.1 + i * 0.09, 0.15, 1.6)); this.noise(t, 1.6, 0.12, 200, 3000, 0.6); break;
      case 'best': [0, 2, 4, 7].forEach((d, i) => this.bell(this.deg(d, 2), t + i * 0.08, 0.17, 1)); break;
      case 'goal': [4, 7, 11].forEach((d, i) => this.bell(this.deg(d, 1), t + i * 0.07, 0.13, 0.8)); break;
      case 'rewind': this.noise(t, 0.6, 0.24, 4200, 260, 1.4); this.note(this.mel(6, 1), t, 0.6, 0.12, 'sawtooth', this.fx, 0.5, -19); break;
      case 'dead': this.note(this.deg(0, -1), t, 1.8, 0.45, 'sine', this.fx, 0.2, -9); this.noise(t, 1.2, 0.16, 1500, 80, 0.7); break;
      case 'tick': this.bell(this.mel(e.n, 1), t, 0.11, 0.7); break;
      case 'ui': this.note(this.mel(2, 1), t, 0.12, 0.05, 'sine', this.fx, 0.4); break;
      case 'level': [0, 2, 4, 7, 9, 11, 14].forEach((d, i) => this.bell(this.deg(d, 1), t + i * 0.06, 0.15, 1.2)); break;
    }
  }

  // s: {region, flow, nova, slow, bend, playing}. Called every frame; schedules a little ahead.
  tick(s) {
    const x = this.ctx; if (!x || x.state !== 'running') return;
    const t = x.currentTime, song = SONGS[s.region % SONGS.length];
    this.pending = song;
    const want = !s.playing ? 0 : s.nova ? 1 : clamp((s.flow - 1) / 8, 0.12, 0.85);
    this.heat += (want - this.heat) * 0.04;
    const h = this.heat, st = (p, v, k) => p.setTargetAtTime(v, t, k);
    if ((this.frame = (this.frame | 0) + 1) % 4 === 0) {
      st(this.lp.frequency, lerp(420, lerp(1500, 9500, h), s.slow), 0.07);
      st(this.padF.frequency, 420 + h * 1500, 0.3); st(this.padG.gain, 0.5 + h * 0.2, 0.5);
      st(this.pullG.gain, s.bend * 0.16, 0.03); st(this.pullF.frequency, 260 + s.bend * 900, 0.08); for (const o of this.pullO) st(o.frequency, hz(this.deg(0, 0)) * (1 + s.bend * 0.5), 0.1);
    }
    if (this.next < t - 0.3) this.next = t + 0.05;
    const len = 60 / (song.bpm + (s.nova ? 14 : h * 8)) / 4;
    while (this.next < t + 0.14) { this.beat(this.next, len, h, s); this.next += len; this.step++; }
  }

  beat(t, len, h, s) {
    const k = this.step % 16;
    if (k === 0) {
      this.song = this.pending; const d = this.chord = this.song.ch[(this.step >> 4) % 4];
      [this.deg(d, -1), this.deg(d + 2, 0), this.deg(d + 4, 0), this.deg(d + 6, 0)].forEach((n, i) => this.pad[i].frequency.setTargetAtTime(hz(n), t, 0.12));
    }
    const d = this.chord ?? 0, M = this.music;
    if (h < 0.05) { if (k % 8 === 4 && Math.random() < 0.6) this.note(this.mel((Math.random() * 6) | 0, 1), t, 1.4, 0.05, 'sine', M, 0.9); return; }
    if (k === 0 || k === 6 || (k === 10 && h > 0.3)) this.note(this.deg(d, -1), t, len * 3.4, 0.26 + h * 0.1, 'triangle', M, 0);
    if (h > 0.2 && (k === 0 || k === 8 || (h > 0.6 && k % 4 === 0))) this.note(36, t, 0.2, 0.55, 'sine', M, 0, -18);
    if (h > 0.34 && k % 4 === 2) this.noise(t, 0.05, 0.07 + h * 0.05, 8000, 9500, 1.2, M);
    if (h > 0.55 && (k === 4 || k === 12)) this.noise(t, 0.14, 0.16, 1900, 1300, 0.9, M);
    if (h > 0.12) { const p = [0, 2, 4, 7, 4, 2, 9, 7][(k + (this.step >> 4) * 3) % 8]; if (k % 2 === 0 || h > 0.5) this.note(this.deg(d + p, 1), t, len * (s.nova ? 2.6 : 1.7), 0.035 + h * 0.055, s.nova ? 'sawtooth' : 'triangle', M, 0.55); }
  }
}
