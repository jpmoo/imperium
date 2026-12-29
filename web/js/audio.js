// Every sound in the game, made on the spot from noise and oscillators: no files to load.
// Sounds on the map are placed: panned by where they are on screen, and quieter, duller and
// more echoing the farther the camera is from them.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), R = (a, b) => a + Math.random() * (b - a);

export class Sound {
  /** Pass an OfflineAudioContext to render sounds for measurement. */
  constructor(ctx = null) { this.vol = { fx: 0.8, amb: 0.6 }; this.muted = false; this.live = 0; this.last = {}; if (ctx) this.build(ctx); }

  /** Browsers allow sound only after a click or key. */
  wake() { if (!this.c) { const A = globalThis.AudioContext; if (!A) return; this.build(new A({ latencyHint: 'interactive' })); } if (this.c.state === 'suspended' && !globalThis.document?.hidden) this.c.resume(); }
  build(c) {
    this.c = c; const g = (v, to) => { const n = c.createGain(); n.gain.value = v; n.connect(to); return n; };
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -14; lim.knee.value = 10; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.22; lim.connect(c.destination);
    this.master = g(this.muted ? 0 : 1, lim); this.fx = g(this.vol.fx, this.master); this.amb = g(this.vol.amb, this.master);
    const len = c.sampleRate * 3, mk = (f) => { const b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0); f(d); return b; };
    this.white = mk((d) => { for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; });
    this.brown = mk((d) => { let v = 0; for (let i = 0; i < len; i++) { v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = v * 3.5; } const n = 2000; for (let i = 0; i < n; i++) d[len - n + i] = d[len - n + i] * (1 - i / n) + d[i] * (i / n); });
    // a valley's worth of echo
    const rv = c.createConvolver(), rl = Math.floor(c.sampleRate * 2.6), ir = c.createBuffer(2, rl, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < rl; i++) { const t = i / rl; lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * t); d[i] = lp * Math.pow(1 - t, 3.2) * (i < 300 ? i / 300 : 1); } }
    rv.buffer = ir; rv.connect(g(0.75, this.fx)); this.verb = rv;
  }
  setVolume(k, v) { this.vol[k] = v; if (this.c) this[k].gain.setTargetAtTime(v, this.c.currentTime, 0.05); }
  mute(on) { this.muted = on; if (this.c) this.master.gain.setTargetAtTime(on ? 0 : 1, this.c.currentTime, 0.05); }

  // ---- parts ------------------------------------------------------------------------------
  /** Somewhere for a sound to come out: { gain, pan, dull, echo } → an input node. */
  out({ gain = 1, pan = 0, dull = 20000, echo = 0.15 } = {}) {
    const c = this.c, i = c.createGain(), f = c.createBiquadFilter(), p = c.createStereoPanner(), e = c.createGain();
    i.gain.value = gain; f.type = 'lowpass'; f.frequency.value = dull; f.Q.value = 0.3; p.pan.value = clamp(pan, -0.9, 0.9); e.gain.value = echo; i.connect(f).connect(p); p.connect(this.fx); p.connect(e).connect(this.verb); return i;
  }
  /** Volume over time from [seconds, level] points. */
  env(pts, t, to) { const n = this.c.createGain(); n.gain.setValueAtTime(0.0001, t); for (const [s, v] of pts) n.gain.exponentialRampToValueAtTime(Math.max(0.0001, v), t + s); n.connect(to); return n; }
  noise(t, dur, to, { type = 'lowpass', f = [1000, 1000], q = 0.7, brown = false, env, rate = 1 }) {
    const c = this.c, s = c.createBufferSource(), b = c.createBiquadFilter(); s.buffer = brown ? this.brown : this.white; s.loop = true; s.playbackRate.value = rate; b.type = type; b.Q.value = q;
    b.frequency.setValueAtTime(f[0], t); b.frequency.exponentialRampToValueAtTime(f[1], t + (f[2] || dur)); s.connect(b).connect(this.env(env, t, to)); s.start(t, Math.random() * 2.5); s.stop(t + dur); this.count(s); return b;
  }
  tone(t, dur, to, { type = 'sine', f = [440, 440], env, cut = 0, detune = 0 }) {
    const c = this.c, o = c.createOscillator(); o.type = type; o.detune.value = detune; o.frequency.setValueAtTime(f[0], t); o.frequency.exponentialRampToValueAtTime(f[1], t + (f[2] || dur)); let n = this.env(env, t, to);
    if (cut) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.setValueAtTime(cut * 0.4, t); l.frequency.linearRampToValueAtTime(cut, t + 0.09); l.frequency.exponentialRampToValueAtTime(cut * 0.35, t + dur); l.connect(n); n = l; } o.connect(n); o.start(t); o.stop(t + dur); this.count(o); return o;
  }
  count(n) { this.live++; n.onended = () => { this.live--; }; }

  /** play(name, where, options). Too many at once, or too faint to matter, and it is skipped. */
  play(name, at = {}, o = {}) {
    const c = this.c; if (!c || (at.gain ?? 1) < 0.012 || (this.live > 90 && name !== 'nuke')) return; if (c.state === 'suspended') return;
    const t = c.currentTime + (o.delay || 0), gap = GAP[name] || 0; if (gap && t - (this.last[name] ?? -9) < gap && t >= (this.last[name] ?? -9)) return; this.last[name] = t;
    BANK[name](this, t, this.out({ ...at, gain: (at.gain ?? 1) * (LEVEL[name] ?? 1), echo: at.echo ?? ECHO[name] ?? 0.15 }), o);
  }

  // ---- the world around the camera ----------------------------------------------------------
  startAmbience() {
    const c = this.c, loop = (buf, type, f, q) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(this.amb); s.start(); return { g: g.gain, f: b.frequency }; };
    this.a = { wind: loop(this.white, 'bandpass', 420, 1.1), surf: loop(this.white, 'lowpass', 900, 0.4), town: loop(this.brown, 'lowpass', 260, 0.5), rain: loop(this.white, 'highpass', 2600, 0.3) };
    // a slow, dark chord under everything
    const pad = c.createGain(), l = c.createBiquadFilter(); pad.gain.value = 0; l.type = 'lowpass'; l.frequency.value = 260; l.Q.value = 1.2; l.connect(pad).connect(this.amb); this.pad = { g: pad.gain, f: l.frequency, o: [0, 7, 12, 19].map((n, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = i % 2 ? 'triangle' : 'sawtooth'; o.detune.value = R(-7, 7); g.gain.value = [0.5, 0.3, 0.22, 0.12][i]; o.connect(g).connect(l); o.start(); return { p: o.frequency, n }; }) }; this.root = 0; this.turn = 0;
  }
  /** Each frame: { height 0 (ground) to 1 (whole map), sea 0..1, town 0..1, world }. */
  ambience(dt, s) {
    const c = this.c; if (!c || c.state !== 'running') return; if (!this.a) this.startAmbience(); this.at = (this.at || 0) + dt; if ((this.tick = (this.tick || 0) + dt) < 0.1) return; this.tick = 0;
    const T = this.at, now = c.currentTime, to = (p, v, k = 0.4) => p.setTargetAtTime(v, now, k), low = 1 - s.height, gust = 0.6 + 0.4 * Math.sin(T * 0.31) * Math.sin(T * 0.13 + 1), harsh = s.world === 'ice' ? 1.7 : s.world === 'arid' ? 1.4 : 1;
    to(this.a.wind.g, (0.025 + 0.05 * s.height) * gust * harsh); to(this.a.wind.f, 260 + 260 * gust + 200 * s.height);
    to(this.a.surf.g, 0.11 * s.sea * low * low * (0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(T * 0.8), 2)), 0.5); to(this.a.surf.f, 500 + 700 * (0.5 + 0.5 * Math.sin(T * 0.8)));
    to(this.a.town.g, 0.5 * s.town * low * low); to(this.a.rain.g, 0.05 * (s.rain || 0) * (0.35 + 0.65 * low), 1);
    if ((this.turn -= 0.1) <= 0) { this.turn = 14; this.root = [0, -4, 3, -2, -5][Math.floor(Math.random() * 5)]; for (const o of this.pad.o) to(o.p, 55 * 2 ** ((o.n + this.root) / 12), 1.8); }
    to(this.pad.g, 0.05 + 0.05 * s.height, 2); to(this.pad.f, 200 + 150 * Math.sin(T * 0.09) + 120 * s.height, 1);
    if (low > 0.45 && s.sea < 0.8 && s.town < 0.4 && (s.world === 'temperate' || s.world === 'ocean') && Math.random() < 0.028) this.bird(low);
  }
  bird(k) { const t = this.c.currentTime, p = this.c.createStereoPanner(), g = this.c.createGain(); g.gain.value = 0.05 * k; p.pan.value = R(-0.8, 0.8); g.connect(p).connect(this.amb); const f = R(2300, 3900), n = 2 + Math.floor(R(0, 4)); for (let i = 0; i < n; i++) this.tone(t + i * R(0.1, 0.16), 0.11, g, { f: [f * R(0.9, 1.1), f * R(1.1, 1.45)], env: [[0.02, 1], [0.1, 0.001]] }); }
}

const GAP = { rifle: 0.05, boom: 0.035, cannon: 0.04, jet: 0.12, tank: 0.12, wheels: 0.12, march: 0.2, howitzer: 0.1, shell: 0.1, buzz: 0.2, ship: 0.15, prop: 0.2, click: 0.03, spotted: 0.4 };
const ECHO = { boom: 0.35, cannon: 0.3, naval: 0.5, nuke: 0.8, spotted: 0.6, taken: 0.4, fallen: 0.45, victory: 0.5, defeat: 0.5, click: 0, order: 0.05, deny: 0, tank: 0.04, wheels: 0.04, march: 0.02, howitzer: 0.6, shell: 0.3, buzz: 0.08, day: 0.4 };
/** The mix: guns over engines, engines under everything. */
const LEVEL = { rifle: 1.3, cannon: 2, naval: 1.6, boom: 1.6, splash: 1.3, torpedo: 1.5, nuke: 1.3, tank: 0.42, wheels: 0.45, march: 1.1, howitzer: 1.8, shell: 0.9, buzz: 0.6, ship: 0.38, horn: 0.6, jet: 0.8, prop: 0.7, ready: 1.5, click: 7, order: 2.2, taken: 0.8, fallen: 0.8 };
const NOTE = (n) => 220 * 2 ** (n / 12);
/** Horns: two detuned saws opening and closing a filter. */
const brass = (s, t, to, n, dur, v = 0.2) => { for (const d of [-6, 6]) s.tone(t, dur, to, { type: 'sawtooth', f: [NOTE(n), NOTE(n)], detune: d, cut: 1900, env: [[0.04, v], [dur * 0.6, v * 0.7], [dur, 0.001]] }); };
const drum = (s, t, to, v = 0.8) => { s.tone(t, 0.5, to, { f: [105, 44, 0.12], env: [[0.004, v], [0.45, 0.001]] }); s.noise(t, 0.1, to, { f: [900, 200], env: [[0.002, v * 0.35], [0.09, 0.001]] }); };

const BANK = {
  // fighting
  rifle(s, t, to) { const n = 3 + Math.floor(R(0, 4)), gap = R(0.062, 0.085); for (let i = 0; i < n; i++) { const u = t + i * gap, v = R(0.35, 0.55); s.noise(u, 0.09, to, { type: 'bandpass', f: [R(2200, 3000), 700], q: 0.6, env: [[0.001, v], [0.03, v * 0.25], [0.085, 0.001]] }); s.tone(u, 0.06, to, { f: [240, 80], env: [[0.001, v * 0.5], [0.055, 0.001]] }); } },
  cannon(s, t, to) { s.noise(t, 0.5, to, { f: [5200, 160], env: [[0.002, 0.9], [0.08, 0.35], [0.48, 0.001]] }); s.tone(t, 0.4, to, { f: [170, 42, 0.14], env: [[0.003, 0.9], [0.38, 0.001]] }); },
  naval(s, t, to) { s.noise(t, 1.6, to, { f: [3600, 70], env: [[0.004, 1], [0.16, 0.5], [1.55, 0.001]] }); s.tone(t, 1, to, { f: [120, 28, 0.35], env: [[0.005, 1], [0.95, 0.001]] }); s.noise(t + 0.25, 1.8, to, { brown: true, f: [340, 60], env: [[0.12, 0.5], [1.75, 0.001]] }); },
  boom(s, t, to, { size = 1 }) { const z = clamp(size, 0.3, 3), d = 0.45 + z * 0.75; s.noise(t, d, to, { f: [4200 / Math.sqrt(z), 65], env: [[0.003, 0.55 + z * 0.15], [d * 0.18, 0.3], [d * 0.98, 0.001]] }); s.tone(t, d * 0.7, to, { f: [130 / Math.sqrt(z), 30, d * 0.3], env: [[0.004, 0.5 + z * 0.15], [d * 0.68, 0.001]] }); if (z > 0.6) for (let i = 0; i < 5; i++) s.noise(t + R(0.1, d), 0.05, to, { type: 'bandpass', f: [R(900, 2800), 500], q: 2, env: [[0.002, 0.13], [0.045, 0.001]] }); },
  splash(s, t, to) { s.noise(t + 0.05, 1.3, to, { type: 'bandpass', f: [700, 2600, 0.35], q: 0.5, env: [[0.12, 0.4], [1.25, 0.001]] }); },
  torpedo(s, t, to) { s.noise(t, 0.42, to, { type: 'bandpass', f: [320, 1500], q: 1.6, env: [[0.06, 0.4], [0.36, 0.5], [0.41, 0.001]] }); s.tone(t, 0.4, to, { type: 'triangle', f: [90, 210], env: [[0.05, 0.25], [0.39, 0.001]] }); },
  nuke(s, t, to) {
    s.noise(t, 0.5, to, { type: 'highpass', f: [1200, 300], env: [[0.002, 1], [0.12, 0.3], [0.48, 0.001]] }); s.tone(t, 5, to, { f: [90, 22, 1.4], env: [[0.01, 1.3], [1.2, 0.8], [4.9, 0.001]] });
    s.noise(t + 0.08, 8, to, { f: [2400, 60, 5], env: [[0.12, 1.1], [1.4, 0.7], [7.9, 0.001]] }); s.noise(t + 0.7, 7, to, { brown: true, f: [500, 70], env: [[0.7, 1.4], [2.5, 0.8], [6.9, 0.001]] });
  },
  // moving
  tank(s, t, to, { dur = 0.8 }) { const d = clamp(dur, 0.5, 3); s.tone(t, d + 0.3, to, { type: 'sawtooth', f: [44, 56, d * 0.4], cut: 420, env: [[0.12, 0.42], [d, 0.34], [d + 0.28, 0.001]] }); s.tone(t, d + 0.3, to, { type: 'square', f: [29, 37, d * 0.4], cut: 260, env: [[0.12, 0.25], [d + 0.28, 0.001]] }); for (let u = 0.05; u < d; u += 0.075) s.noise(t + u, 0.05, to, { type: 'bandpass', f: [R(1300, 2300), 900], q: 3, env: [[0.004, 0.07], [0.045, 0.001]] }); },
  /** An APC: a diesel climbing through its gears, and tyres. */
  wheels(s, t, to, { dur = 0.8 }) { const d = clamp(dur, 0.5, 3); s.tone(t, d + 0.3, to, { type: 'sawtooth', f: [62, 104, d * 0.45], cut: 620, env: [[0.1, 0.34], [d, 0.28], [d + 0.28, 0.001]] }); s.tone(t, d + 0.3, to, { type: 'triangle', f: [124, 208, d * 0.45], env: [[0.1, 0.12], [d + 0.28, 0.001]] }); s.noise(t, d + 0.3, to, { type: 'bandpass', f: [700, 1100, d], q: 0.7, env: [[0.15, 0.13], [d, 0.1], [d + 0.28, 0.001]] }); },
  /** Boots, not quite in step. */
  march(s, t, to, { dur = 0.8 }) { const d = clamp(dur, 0.5, 3); for (let u = 0; u < d; u += 0.15) for (let i = 0; i < 2; i++) s.noise(t + u + R(0, 0.06), 0.07, to, { type: 'bandpass', f: [R(380, 760), 220], q: 1, env: [[0.004, R(0.14, 0.28)], [0.065, 0.001]] }); },
  howitzer(s, t, to) { s.noise(t, 1.1, to, { f: [4400, 90], env: [[0.002, 1], [0.12, 0.45], [1.05, 0.001]] }); s.tone(t, 0.7, to, { f: [150, 34, 0.22], env: [[0.003, 1], [0.66, 0.001]] }); s.tone(t + 0.02, 0.3, to, { type: 'triangle', f: [910, 860], env: [[0.002, 0.08], [0.28, 0.001]] }); },
  /** A shell on its way down. */
  shell(s, t, to) { s.tone(t, 0.6, to, { f: [1750, 620, 0.58], env: [[0.12, 0.1], [0.5, 0.16], [0.59, 0.001]] }); s.noise(t, 0.6, to, { type: 'bandpass', f: [2600, 900, 0.58], q: 4, env: [[0.2, 0.2], [0.55, 0.3], [0.59, 0.001]] }); },
  buzz(s, t, to, { dur = 1.6 }) { for (const f of [186, 193, 371, 562]) s.tone(t, dur + 0.2, to, { type: 'sawtooth', f: [f * 0.94, f * 1.05, dur * 0.5], cut: 1900, env: [[0.25, 0.07], [dur * 0.7, 0.06], [dur + 0.15, 0.001]] }); },
  ship(s, t, to, { dur = 1 }) { const d = clamp(dur, 0.8, 4); s.tone(t, d + 0.6, to, { type: 'triangle', f: [41, 50, d * 0.5], env: [[0.3, 0.45], [d, 0.35], [d + 0.55, 0.001]] }); s.noise(t, d + 0.8, to, { type: 'bandpass', f: [500, 900], q: 0.4, env: [[0.35, 0.16], [d, 0.12], [d + 0.75, 0.001]] }); },
  horn(s, t, to) { for (const [n, v] of [[-19, 0.3], [-12, 0.2], [-7, 0.1]]) s.tone(t, 1.7, to, { type: 'sawtooth', f: [NOTE(n), NOTE(n)], cut: 700, env: [[0.12, v], [1.3, v], [1.65, 0.001]] }); },
  jet(s, t, to, { dur = 0.8 }) { const d = clamp(dur, 0.6, 2.6); s.noise(t, d + 0.9, to, { type: 'bandpass', f: [2600, 520, d + 0.5], q: 0.8, env: [[d * 0.35, 0.5], [d + 0.85, 0.001]] }); s.noise(t, d + 1.2, to, { brown: true, f: [900, 180], env: [[d * 0.45, 0.6], [d + 1.15, 0.001]] }); s.tone(t, d + 0.5, to, { type: 'sawtooth', f: [1150, 480], cut: 1700, env: [[d * 0.3, 0.035], [d + 0.45, 0.001]] }); },
  prop(s, t, to, { dur = 1.4 }) { const d = clamp(dur, 1, 3.5); for (const f of [62, 63.4, 93]) s.tone(t, d + 1, to, { type: 'sawtooth', f: [f * 1.06, f * 0.94], cut: 520, env: [[d * 0.4, 0.2], [d + 0.95, 0.001]] }); },
  // news
  ready(s, t, to) { for (const [d, f] of [[0, 1870], [0.13, 2210]]) { s.tone(t + d, 0.3, to, { type: 'triangle', f: [f, f * 0.985], env: [[0.002, 0.16], [0.28, 0.001]] }); s.noise(t + d, 0.05, to, { type: 'bandpass', f: [3200, 2000], q: 3, env: [[0.001, 0.3], [0.045, 0.001]] }); } },
  spotted(s, t, to) { s.tone(t, 1.5, to, { f: [1245, 1225], env: [[0.008, 0.3], [0.25, 0.1], [1.45, 0.001]] }); s.tone(t + 0.24, 1.2, to, { f: [1245, 1225], env: [[0.008, 0.12], [1.15, 0.001]] }); },
  taken(s, t, to) { drum(s, t, to); brass(s, t, to, -10, 0.24); brass(s, t + 0.2, to, -3, 0.24); drum(s, t + 0.4, to); for (const n of [-10, 2, 6, 9]) brass(s, t + 0.4, to, n, 1.3, 0.13); },
  fallen(s, t, to) { drum(s, t, to, 1); for (const n of [-3, 0]) brass(s, t, to, n, 0.5, 0.16); drum(s, t + 0.5, to, 1); for (const n of [-14, -7, -4, -2]) brass(s, t + 0.5, to, n, 1.8, 0.13); },
  victory(s, t, to) { [[0, [-10]], [0.22, [-10]], [0.33, [-10]], [0.44, [-3, -10]], [0.88, [2, -3]], [1.32, [6, 2, -3]], [1.76, [9, 6, 2, -10, -22]]].forEach(([d, c], i) => { drum(s, t + d, to, 0.7); for (const n of c) brass(s, t + d, to, n, i === 6 ? 3 : 0.42, 0.13); }); },
  defeat(s, t, to) { [[0, [-3, -7]], [0.8, [-5, -8]], [1.6, [-7, -10]], [2.4, [-22, -10, -7, -3]]].forEach(([d, c], i) => { drum(s, t + d, to, 1); for (const n of c) brass(s, t + d, to, n, i === 3 ? 3.4 : 0.85, 0.14); }); },
  // the panels
  click(s, t, to) { s.noise(t, 0.035, to, { type: 'bandpass', f: [2600, 1500], q: 2.5, env: [[0.001, 0.4], [0.03, 0.001]] }); },
  order(s, t, to) { s.tone(t, 0.06, to, { type: 'square', f: [880, 880], cut: 2600, env: [[0.004, 0.09], [0.05, 0.001]] }); s.tone(t + 0.065, 0.09, to, { type: 'square', f: [1174, 1174], cut: 2600, env: [[0.004, 0.09], [0.08, 0.001]] }); s.noise(t + 0.15, 0.05, to, { type: 'highpass', f: [2500, 2500], env: [[0.002, 0.07], [0.045, 0.001]] }); },
  deny(s, t, to) { for (const d of [0, 0.11]) s.tone(t + d, 0.09, to, { type: 'square', f: [138, 130], cut: 900, env: [[0.004, 0.22], [0.085, 0.001]] }); },
  day(s, t, to) { drum(s, t, to, 0.75); drum(s, t + 0.28, to, 0.4); s.noise(t, 1.2, to, { type: 'bandpass', f: [240, 700, 0.6], q: 0.8, env: [[0.5, 0.14], [1.15, 0.001]] }); },
};
export const SOUNDS = Object.keys(BANK);
