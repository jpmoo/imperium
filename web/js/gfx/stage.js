// The stage: camera, lights, and everything that moves. It reads the game and plays back the
// game's events; it never changes the game.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UNITS, N8 } from '../engine/game.js';
import { hash2 } from '../engine/rng.js';
import { S, PALETTES, TEAM, uniforms, makeNoise } from './shared.js';
import { World } from './world.js';
import { Pools } from './models.js';
import { Effects } from './effects.js';
import { FogPass } from './fog.js';
import { makeRelief } from './materials.js';
import { LensPass } from './lens.js';
import { Sky } from './sky.js';
import { Weather } from './weather.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const PACE = { army: 1.5, apc: 2.6, tank: 2.1, artillery: 1.3, transport: 2.6, destroyer: 3.4, submarine: 2.1, carrier: 2.4, battleship: 2.4, fighter: 11, bomber: 7, nuke: 7, airlift: 6.5 };   // sectors a second
export const QUALITY = { high: { px: 2, least: 1.5, msaa: 4, steps: 34, shadow: 4096, fog: 0.5, grass: 150000, ao: 16, bokeh: 40, relief: 4096, ssr: 1 }, medium: { px: 2, least: 1, msaa: 4, steps: 24, shadow: 4096, fog: 0.45, grass: 85000, ao: 10, bokeh: 22, relief: 2048, ssr: 1 }, low: { px: 0.75, least: 0, msaa: 0, steps: 14, shadow: 1024, fog: 0.4, grass: 16000, ao: 0, bokeh: 0, relief: 1024, ssr: 0 } };
const PAINT = ['#c8cdd0', '#8f1f1c', '#23415f', '#d9b13a', '#2b2d30', '#5d7a68', '#b9562c'].map((c) => new THREE.Color(c));

/** Where the vehicles of a unit stand, in the order they are lost from the end: [across, along]. As many as its strength. */
const RANKS = { tank: [[0, 0.95], [-0.86, -0.55], [0.86, -0.55]], apc: [[-0.78, 0.45], [0.78, -0.5]] };
const HULL = { battleship: [3, 1.1], carrier: [3.2, 1], transport: [2, 0.8], destroyer: [1.9, 0.7], submarine: [1.2, 0.4] };      // how far fires reach fore and aft, and the height of the deck

export class Stage {
  constructor(canvas, quality = 'medium') {
    this.canvas = canvas; this.q = QUALITY[quality] || QUALITY.medium;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    uniforms.uNoise.value = makeNoise(512); uniforms.uDet.value = makeRelief(r, this.q.relief); this.hours = 'hours';
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 6000);
    this.cam = { x: 0, z: 0, dist: 120, yaw: 0, tilt: 0 }; this.goal = { ...this.cam };
    this.vis = new Map(); this.ghosts = []; this.time = 0;
  }
  // ---- a new planet -------------------------------------------------------------------------
  setGame(g) {
    this.g = g; this.sky?.dispose(); this.sky = new Sky(this.renderer, g.world); this.sky.mode = this.hours; this.pal = this.sky.pal; this.wrecks = []; this.bombs = []; this.vis.clear(); this.last = null;
    const sc = (this.scene = new THREE.Scene()); sc.background = this.pal.sky.clone();
    uniforms.uMap.value.set(g.w * S, g.h * S); uniforms.uCells.value.set(g.w, g.h); uniforms.uCloudDark.value.copy(this.pal.cloudDark).lerp(this.pal.cloud, 0.55).multiplyScalar(0.8);
    this.fogData = new Uint8Array(g.w * g.h * 4); this.fogNow = new Float32Array(g.w * g.h * 2);
    this.fogTex = new THREE.DataTexture(this.fogData, g.w, g.h, THREE.RGBAFormat); this.fogTex.magFilter = this.fogTex.minFilter = THREE.LinearFilter; uniforms.uFog.value = this.fogTex;
    this.sun = new THREE.DirectionalLight(this.pal.sun, 3.3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05;
    this.hemi = new THREE.HemisphereLight(this.pal.sky, this.pal.dry.clone().multiplyScalar(0.7), 0.6); sc.add(this.sun, this.sun.target, this.hemi); this.sky.step(0, { sun: this.sun, hemi: this.hemi, scene: sc, renderer: this.renderer }); this.weather = new Weather(sc, g.world, g.seed);
    this.world = new World(g, sc, this.q.grass, this.pal); this.pools = new Pools(sc); this.fx = new Effects(sc); this.fx.hear = (...a) => this.hear(...a); this.planCities();
    this.composer?.dispose(); this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.q.msaa, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.composer = new EffectComposer(this.renderer); this.fogPass = new FogPass(this.rt, this.camera, this.pal); this.fogPass.march.defines.STEPS = this.q.steps; this.fogPass.scale = this.q.fog; this.fogPass.shade = this.q.ao > 0; this.fogPass.ao.defines.TAPS = Math.max(4, this.q.ao);
    this.composer.addPass(this.fogPass); this.fogPass.mix.uniforms.uSSR.value = this.q.ssr; if (this.q.bokeh) this.composer.addPass((this.lens = new LensPass(this.rt, this.camera, this.q.bokeh))); this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.26, 0.6, 1.1)); this.composer.addPass(new OutputPass());
    this.resize(); this.refog(true);
  }
  resize() {
    const w = innerWidth, h = innerHeight, px = Math.max(this.q.least, Math.min(devicePixelRatio || 1, this.q.px)) * (this.ease ?? 1);
    this.w = w; this.h = h; this.renderer.setPixelRatio(px); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.rt) { this.rt.setSize(Math.floor(w * px), Math.floor(h * px)); this.composer.setPixelRatio(px); this.composer.setSize(w, h); }
  }
  /** Too slow for this screen: draw fewer pixels until it is smooth. Pauses and hidden tabs do not count. */
  pace(dt) {
    if (dt > 0.12) return; this.slow = (this.slow ?? 0.016) * 0.985 + dt * 0.015; this.paced = (this.paced || 0) + 1;
    if (this.paced > 150 && this.slow > 0.025 && (this.ease ?? 1) > 0.6) { this.ease = (this.ease ?? 1) * 0.86; this.paced = 0; this.slow = 0.016; this.resize(); }
  }
  X(x) { return this.world.X(x); } Z(y) { return this.world.Z(y); }

  // ---- sound --------------------------------------------------------------------------------
  /** How something at a point on the map should sound from where the camera is. */
  earshot(x, z) {
    const c = this.cam, d = Math.hypot(x - c.x, z - c.z, c.dist * 0.55), p = this.project(x, 1, z), known = this.sight?.length;
    return { gain: known ? 1 / (1 + (d / 75) ** 1.7) : 0, pan: p ? (p.x / this.w * 2 - 1) * 0.8 : x < c.x ? -0.8 : 0.8, dull: Math.max(500, 15000 * Math.exp(-d / 130)), echo: 0.12 + Math.min(0.6, d / 260) };
  }
  hear(name, x, z, o) { if (this.sound?.c) this.sound.play(name, this.earshot(x, z), o); }
  /** An engine note as a piece sets off, lasting about as long as its trip. */
  setOff(v) {
    const n = v.q.filter((q) => q.k === 'go').length, dur = n / PACE[v.type]; if (this.time - (v.heard ?? -9) < 0.45) return; v.heard = this.time + dur * 0.8;
    this.hear({ army: 'march', apc: 'wheels', tank: 'tank', artillery: 'wheels', fighter: 'jet', bomber: 'jet', nuke: 'jet', airlift: 'prop' }[v.type] || 'ship', v.x, v.z, { dur });
  }
  /** What surrounds the camera, for the background sound. */
  surroundings() {
    const { g, cam: c } = this, [x, y] = this.world.cellAt(c.x, c.z); let sea = 0, n = 0, town = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (g.inside(x + a, y + b)) { n++; if (!g.isLand(x + a, y + b)) sea++; const q = g.city(x + a, y + b); if (q && g.sides[0].known[q.id] >= 0) town = Math.max(town, 1 - Math.hypot(this.X(q.x) - c.x, this.Z(q.y) - c.z) / 22); }
    return { height: clamp((Math.log(c.dist) - Math.log(8)) / (Math.log(500) - Math.log(8)), 0, 1), sea: n ? Math.min(1, sea / n * 1.8) : 1, town: Math.max(0, town), world: g.world, rain: uniforms.uWet.value > 0.05 && this.weather.wetWorld ? this.weather.rain : 0 };
  }

  // ---- fog of war ---------------------------------------------------------------------------
  refog(now = false) { this.sight = this.clear ? new Uint8Array(this.g.w * this.g.h).fill(1) : this.g.sight(0); this.fogLive = 1; this.world.layRoads(this.g.sides[0].known, this.g.sides[0].seen); if (now) { this.stepFog(99); } }
  stepFog(dt) {
    if (!this.fogLive) return; const { g } = this, seen = g.sides[0].seen, N = this.fogNow, D = this.fogData, k = Math.min(1, dt * 2.6); let left = 0;
    for (let i = 0; i < seen.length; i++) for (let c = 0; c < 2; c++) { const t = c ? this.sight[i] : seen[i], j = i * 2 + c, d = t - N[j]; if (d) { N[j] = Math.abs(d) < 0.01 ? t : N[j] + d * k; left++; } D[i * 4 + c] = N[j] * 255; }
    // poisoned ground spreads under the mushroom cloud, not before it
    if (this.ash && (this.ash.t -= dt) <= 0) this.ash = null; const hold = this.ash?.e; for (let i = 0; i < seen.length; i++) D[i * 4 + 2] = g.dead[i] && !(hold && Math.abs(i % g.w - hold.x) < 2 && Math.abs(((i / g.w) | 0) - hold.y) < 2) ? 255 : 0; for (let i = 0; i < seen.length; i++) D[i * 4 + 3] = g.ice[i] ? 255 : 0; if (this.ash) left++;
    this.fogTex.needsUpdate = true; this.fogLive = left; if (!this.ash) this.world.fell();
  }

  // ---- camera -------------------------------------------------------------------------------
  look(x, y, dist) { this.goal.x = this.X(x); this.goal.z = this.Z(y); if (dist) this.goal.dist = dist; }
  jump() { Object.assign(this.cam, this.goal); }
  inView(x, y, margin = 0.14) { const p = this.project(this.X(x), 1, this.Z(y)); return p && p.x > this.w * margin && p.x < this.w * (1 - margin) && p.y > this.h * margin && p.y < this.h * (1 - margin - 0.1); }
  far() { return Math.max(this.g.h * S * 1.75, this.g.w * S * 1.02 / this.camera.aspect * 1.75); }
  pan(dx, dy) { const k = this.goal.dist * 2 * Math.tan(this.camera.fov * Math.PI / 360) / this.h, c = Math.cos(this.goal.yaw), s = Math.sin(this.goal.yaw); this.goal.x += (-dx * c - dy * s) * k; this.goal.z += (dx * s - dy * c) * k * 1.15; }
  zoom(f, px, py) {
    const a = this.goal, d0 = a.dist; a.dist = clamp(a.dist * f, 6.5, this.far()); if (px == null) return; const p = this.ground(px, py); if (!p) return;
    const k = 1 - a.dist / d0; a.x += (p.x - this.cam.x) * k; a.z += (p.z - this.cam.z) * k;
  }
  turn(dx, dy) { this.goal.yaw -= dx * 0.005; this.goal.tilt = clamp(this.goal.tilt + dy * 0.004, -0.75, 0.7); }
  moveCamera(dt) {
    const c = this.cam, a = this.goal, k = 1 - Math.exp(-dt * 7.5), W = this.world.W / 2, H = this.world.H / 2; a.x = clamp(a.x, -W, W); a.z = clamp(a.z, -H, H);
    for (const n of ['x', 'z', 'yaw', 'tilt']) c[n] = lerp(c[n], a[n], k); c.dist = Math.exp(lerp(Math.log(c.dist), Math.log(a.dist), k));
    // steep from orbit, low and close among the soldiers
    const f = clamp((Math.log(c.dist) - Math.log(7)) / (Math.log(420) - Math.log(7)), 0, 1), tilt = clamp(lerp(0.36, 1.32, Math.pow(f, 0.8)) + c.tilt, 0.13, 1.5);
    const gy = Math.max(0.2, this.world.height(c.x, c.z)) + 0.35, h = Math.sin(tilt) * c.dist, r = Math.cos(tilt) * c.dist, x = c.x + Math.sin(c.yaw) * r, z = c.z + Math.cos(c.yaw) * r, q = this.fx.shake;
    const y = Math.max(gy + h, Math.max(0, this.world.height(x, z)) + 1.1); this.camera.position.set(x + (Math.random() - 0.5) * q, y + (Math.random() - 0.5) * q, z); this.camera.lookAt(c.x, gy, c.z); this.camera.updateMatrixWorld();
    this.camera.near = Math.max(0.25, c.dist * 0.02); this.camera.updateProjectionMatrix();
    const s = clamp(c.dist * 0.85, 14, 210), sh = this.sun.shadow.camera, snap = s * 2 / this.q.shadow, tx = Math.round(c.x / snap / 8) * snap * 8, tz = Math.round(c.z / snap / 8) * snap * 8;
    this.sun.target.position.set(tx, 0, tz); this.sun.position.copy(uniforms.uSun.value).multiplyScalar(260).add(this.sun.target.position); if (sh.right !== s) { sh.left = sh.bottom = -s; sh.right = sh.top = s; sh.near = 1; sh.far = 560; sh.updateProjectionMatrix(); }
    this.sun.shadow.normalBias = snap * 1.2;
  }
  project(X, Y, Z) { const v = (this._v ||= new THREE.Vector3()).set(X, Y, Z).project(this.camera); return v.z > 1 || v.z < -1 ? null : { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h }; }
  /** Where the pointer meets the ground. */
  ground(px, py) {
    const o = this.camera.position, d = (this._d ||= new THREE.Vector3()).set(px / this.w * 2 - 1, 1 - py / this.h * 2, 0.5).unproject(this.camera).sub(o).normalize(); if (d.y > -0.01) return null;
    let t = Math.max(0, (o.y - 9) / -d.y); const end = o.y / -d.y, n = 40, st = (end - t) / n;
    for (let i = 0; i < n; i++) { const X = o.x + d.x * t, Y = o.y + d.y * t, Z = o.z + d.z * t, [cx, cy] = this.world.cellAt(X, Z); const known = this.g.inside(cx, cy) && this.g.sides[0].seen[cy * this.g.w + cx]; if (known && Y <= this.world.height(X, Z)) break; t += st; }
    t = Math.min(t, end); return { x: o.x + d.x * t, z: o.z + d.z * t };
  }
  pick(px, py) { const p = this.ground(px, py); if (!p) return null; const [x, y] = this.world.cellAt(p.x, p.z); return this.g.inside(x, y) ? { x, y } : null; }

  // ---- cities -------------------------------------------------------------------------------
  planCities() {
    this.plans = this.g.cities.map((c) => {
      const rnd = (n, k = 0) => hash2(c.x * 97 + n, c.y * 57 + k, this.g.seed % 7919), X = this.X(c.x), Z = this.Z(c.y), parts = []; let sea = null;
      for (const [a, b] of [...N8].sort((p, q) => Math.hypot(...p) - Math.hypot(...q))) if (this.g.inside(c.x + a, c.y + b) && !this.g.isLand(c.x + a, c.y + b)) { sea = [a, b]; break; }
      // ships lie where the water is deep enough, and the pier reaches out to them
      let berth = 8; if (sea) { const l = Math.hypot(...sea), wet = (d) => [-2, 0, 2].every((e) => this.world.height(X + sea[0] / l * (d + e), Z + sea[1] / l * (d + e)) < -0.3); while (berth < 13 && !wet(berth)) berth += 0.4; }
      const put = (m, x, z, o = {}) => parts.push([m, X + x, 1.2, Z + z, o]);
      parts.push(['plaza', X, 0.1, Z, { sx: 9, sy: 1.1, sz: 9 }]);
      // streets run between the lots; the south side is kept open for troops and aircraft
      for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
        const n = j * 6 + i, x = -3.7 + i * 1.48, z = -3.75 + j * 1.35, mid = Math.exp(-(x * x + (z + 1.6) ** 2) / 5), r = rnd(n); if (r < 0.13 && this.g.world !== 'ice') { put('park', x, z, { yaw: Math.floor(rnd(n, 6) * 4) * Math.PI / 2 }); continue; }
        const w = 0.85 + rnd(n, 1) * 0.28, d = 0.8 + rnd(n, 2) * 0.24, h = 0.45 + rnd(n, 3) * 0.7 + mid * (1.2 + rnd(n, 4) * 2.4);
        if (r > 0.9 && mid < 0.5) put('stack', x, z, { s: 1.5 + rnd(n, 5) * 0.5, smoke: true }); else if (r > 0.82 && mid < 0.6) put('dome', x, z, { s: 0.55 }); else if (r > 0.7 && mid < 0.6) put('shed', x, z, { sx: w, sy: 0.7, sz: d * 1.1 });
        else if (mid > 0.55) put(r > 0.52 ? 'tower' : r > 0.3 ? 'glass' : 'block2', x, z, { sx: w, sy: h * 1.25, sz: d }); else put(r > 0.5 ? 'block' : r > 0.3 ? 'block3' : 'block2', x, z, { sx: w, sy: h, sz: d });
      }
      if (!parts.some((p) => p[4].smoke)) put('stack', 3.9, 1.5, { s: 1.7, smoke: true });
      for (let i = 0; i < 6; i++) put('lamp', -3.7 + i * 1.48, 1.74, { yaw: Math.PI / 2 }); put('flag', 0, 1.9, { yaw: 0.9 });
      if (sea) { const [a, b] = sea, l = Math.hypot(a, b), yaw = Math.atan2(a, b), X0 = X, Z0 = Z; { const X = X0 + a / l * (berth - 8), Z = Z0 + b / l * (berth - 8); parts.push(['slab', X + a / l * 5.4, 0.1, Z + b / l * 5.4, { sx: 1.5, sy: 0.85, sz: 3.6, yaw }]); parts.push(['crane', X + a / l * 5 + b / l * 0.5, 0.95, Z + b / l * 5 - a / l * 0.5, { s: 1.1, yaw }]); for (let i = 0; i < 5; i++) { const o = -1.25 + (i % 3) * 0.66, q = 0.42; parts.push(['crate', X + a / l * (5.4 + o) - b / l * q, 0.95 + (i > 2 ? 0.24 : 0), Z + b / l * (5.4 + o) + a / l * q, { yaw, paint: PAINT[Math.floor(rnd(i, 9) * 7)] }]); } } }
      return { parts, sea, berth };
    });
  }
  drawCities(dt) {
    const { g, pools } = this, known = g.sides[0].known;
    g.cities.forEach((c, i) => {
      const own = known[c.id]; if (own === undefined) return; const gone = c.ruin && !this.ash, team = TEAM[own < 0 ? 2 : own], lit = own < 0 ? 0 : 1, live = own >= 0 && (own === 0 || this.sight[g.cell(c.x, c.y)]);
      for (const [m, x, y, z, o] of this.plans[i].parts) {
        if (m === 'flag' && own < 0) continue;
        if (gone) {       // stumps and rubble
          if (!['plaza', 'slab', 'tower', 'glass', 'block', 'block2', 'block3', 'stack', 'shed'].includes(m)) continue; const r = hash2(Math.round(x * 31), Math.round(z * 31), 7), flat = m === 'plaza' || m === 'slab'; if (!flat && r < 0.3) continue;
          pools.put(m, x, y, z, { ...o, sy: (o.sy ?? 1) * (flat ? 1 : 0.12 + r * 0.3), roll: flat ? 0 : (r - 0.6) * 0.5, team, lit: 0, char: 0.93 }); continue;
        }
        pools.put(m, x, y, z, { ...o, team: o.paint || team, lit });
        if (o.smoke && live && this.cam.dist < 260 && Math.random() < dt * 5) this.fx.smoke(x, y + o.s * 0.98, z, { s0: 0.25, s1: 1.5, a: 0.3 });
      }
      // traffic, when the camera is near enough to see it
      const X = this.X(c.x), Z = this.Z(c.y); if (!live || this.cam.dist > 90 || Math.hypot(X - this.cam.x, Z - this.cam.z) > 60) return;
      for (let k = 0; k < 14; k++) {
        const s = k % 2 ? 1 : -1, t = ((this.time * (0.45 + hash2(k, i, 3) * 0.3) + hash2(k, i, 4) * 8.6) % 8.6) - 4.3, lane = 0.065 * s, team2 = PAINT[Math.floor(hash2(k, i, 5) * 7)];
        if (k < 5) pools.put('car', X + t * s, 1.2, Z + 1.42 + lane * 1.7, { yaw: s * Math.PI / 2, team: team2 }); else if (k < 10) pools.put('car', X + t * s, 1.2, Z - 3.075 + (k % 4) * 1.35 + lane, { yaw: s * Math.PI / 2, team: team2, s: 0.8 }); else { const u = -4.2 + ((t + 4.3) / 8.6) * 5.4; pools.put('car', X - 2.96 + (k - 10) * 1.48 - lane, 1.2, Z + (s > 0 ? u : -3 - u), { yaw: s > 0 ? 0 : Math.PI, team: team2, s: 0.8 }); }
      }
    });
  }
  /** Farms, traffic on the country roads, and birds. */
  drawCountry(dt) {
    const { g, pools, world, cam: c } = this, seen = g.sides[0].seen, team = TEAM[2]; if (c.dist > 260) return;
    for (const f of world.farms) if (seen[f.k] && !g.dead[f.k]) { pools.put('farm', f.x, f.y, f.z, { yaw: f.yaw, team }); if (f.mill) { const x = f.x - Math.cos(f.yaw) * 1.5, z = f.z + Math.sin(f.yaw) * 1.5, y = world.height(x, z) - 0.05; pools.put('mill', x, y, z, { yaw: 0.6, team }); pools.put('rotor', x + Math.sin(0.6) * 0.24, y + 2.52, z + Math.cos(0.6) * 0.24, { yaw: 0.6, roll: this.time * 1.5 + f.x, team }); } }
    if (c.dist < 110) world.roads.forEach((r, i) => { const n = r.length - 1, m = r[n >> 1]; if (Math.hypot(m[0] - c.x, m[1] - c.z) > 110) return; for (let k = 0; k < Math.max(1, n / 14); k++) { const s = (i + k) % 2 ? 1 : -1, t = 3.5 + ((this.time * 1.5 + hash2(i, k, 81) * 900) % (n - 7)), u = s > 0 ? t : n - t, j = Math.floor(u), f = u - j, a = r[j], b = r[Math.min(n, j + 1)], yaw = Math.atan2((b[0] - a[0]) * s, (b[1] - a[1]) * s), x = a[0] + (b[0] - a[0]) * f - Math.cos(yaw) * 0.17, z = a[1] + (b[1] - a[1]) * f + Math.sin(yaw) * 0.17, dx = Math.sin(yaw) * 0.2, dz = Math.cos(yaw) * 0.2; { const [cx, cy] = world.cellAt(x, z); if (g.inside(cx, cy) && g.dead[g.cell(cx, cy)]) continue; } pools.put(k % 3 ? 'car' : 'truck', x, world.height(x, z) + 0.01, z, { yaw, team: PAINT[Math.floor(hash2(i, k, 82) * 7)], pitch: Math.atan2(world.height(x - dx, z - dz) - world.height(x + dx, z + dz), 0.4), s: k % 3 ? 0.95 : 1.05 }); if (c.dist < 45 && Math.random() < dt * 3) this.fx.dust(x, 0.05 + world.height(x, z), z); } });
    if (c.dist < 120 && uniforms.uNight.value < 0.8) for (let i = 0; i < 16; i++) { const fl = i >> 3, a = this.time * (0.16 + fl * 0.05) + fl * 2.4, R = 9 + fl * 8, ox = Math.round(c.x / 40) * 40, oz = Math.round(c.z / 40) * 40, lag = ((i % 8) + 1 >> 1) * 0.07, sd = (i % 2 ? 1 : -1) * ((i % 8) + 1 >> 1) * 0.55, q = a - lag; pools.put('bird', ox + Math.cos(q) * (R + sd) + fl * 9, 5.4 + fl * 1.6 + Math.sin(this.time * 0.7 + i) * 0.25, oz + Math.sin(q) * (R + sd), { yaw: -q, roll: -0.25, team, phase: this.time * (Math.sin(this.time * 0.5 + i) > 0.2 ? 11 : 2.5) + i, s: 0.9 }); }
  }
  /** What is left of a lost piece: tanks burn where they stood, ships go down, aircraft fall. */
  wreck(v) { if (v.type === 'army') return; if (this.wrecks.length > 40) this.wrecks.shift(); this.wrecks.push({ type: v.type, side: v.side, x: v.x, y: v.y || 0, z: v.z, head: v.head, speed: v.speed || 6, t: 0, k: UNITS[v.type].domain === 'sea' ? 'sink' : UNITS[v.type].domain === 'air' && (v.y || 0) > 2 ? 'fall' : 'burn', lean: hash2(v.id, 5, 9) > 0.5 ? 1 : -1 }); }
  drawBombs(dt) {
    this.bombs = this.bombs.filter((b) => { const y0 = (b.y0 ??= b.y); b.t += dt; const f = Math.min(1, b.t / b.T); b.x += b.vx * dt; b.z += b.vz * dt; b.y = lerp(y0, b.y1, f * f); this.pools.put('bomb', b.x, b.y, b.z, { team: TEAM[2], yaw: b.head, pitch: 0.2 + f * 1.1, s: b.s }); if (f >= 1) { b.hit(); return false; } return true; });
    if (this.held && (this.held.t -= dt) <= 0) { const h = this.held; this.held = null; if (Math.abs(this.goal.tilt + 0.5) < 0.01) this.goal.tilt = h.tilt; if (Math.abs(this.goal.dist - 118) < 1) this.goal.dist = h.dist; }
  }
  drawWrecks(dt) {
    const { pools, world, fx } = this, near = this.cam.dist < 260;
    this.wrecks = this.wrecks.filter((w) => {
      w.t += dt; const o = { team: TEAM[w.side], yaw: w.head, char: Math.min(0.94, w.t * 2) }, gust = (n) => near && Math.random() < dt * n;
      if (w.k === 'sink') {
        const s = Math.max(0, w.t - 0.6), L = { battleship: 3.4, carrier: 3.6 }[w.type] || 2.3, hot = w.t < 5; pools.put(w.type, w.x, -0.035 * s * s - 0.05 * s, w.z, { ...o, char: Math.min(0.7, w.t), pitch: -0.055 * s * Math.min(1, s / 3), roll: w.lean * 0.075 * s });
        const a = (Math.random() - 0.5) * 2 * L, x = w.x + Math.sin(w.head) * a, z = w.z + Math.cos(w.head) * a; if (hot && gust(26)) { fx.smoke(x, 0.7, z, { r: 0.07, gr: 0.065, b: 0.065, a: 0.7, s0: 0.5, s1: 2.6, vy: 1.3 }); fx.fires.add({ x, y: 0.7, z, vy: 1.1, s0: 0.7, s1: 0.2, life: 0.5, r: 2.6, gr: 2.2, b: 1.8 }); } if (gust(24)) fx.wake(x, 0.05, z, (Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 1.3); return w.t < 10;
      }
      if (w.k === 'fall') {
        w.vy = (w.vy || 0) + 7 * dt; w.y -= w.vy * dt; w.head += dt * 3.4 * w.lean; w.x += Math.sin(w.head) * w.speed * 0.35 * dt; w.z += Math.cos(w.head) * w.speed * 0.35 * dt; pools.put(w.type, w.x, w.y, w.z, { ...o, char: 0.4, s: 0.72, pitch: 0.7, roll: w.t * 5 * w.lean }); if (near) { fx.smoke(w.x, w.y, w.z, { r: 0.09, gr: 0.085, b: 0.085, a: 0.6, s0: 0.3, s1: 1.4, vy: 0.3, life: 2.6 }); fx.fires.add({ x: w.x, y: w.y, z: w.z, s0: 0.6, s1: 0.2, life: 0.25, r: 2.8, gr: 2.3, b: 1.8 }); }
        const h = Math.max(0, world.height(w.x, w.z)); if (w.y < h + 0.2) { const [cx, cy] = world.cellAt(w.x, w.z), land = this.g.inside(cx, cy) && this.g.isLand(cx, cy); fx.explode(w.x, h + 0.3, w.z, 1.1, !land); if (!land) return false; w.k = 'burn'; w.t = 0; w.y = h; w.flat = true; } return true;
      }
      const h = world.height(w.x, w.z), gone = Math.max(0, w.t - 42) * 0.12; pools.put(w.type, w.x, h - gone - (w.flat ? -0.05 : 0.04), w.z, { ...o, pitch: w.flat ? 0.25 : 0.05, roll: 0.09 * w.lean, s: w.flat ? 0.72 : 1 });
      const f = 1 - w.t / 40; if (f > 0) { if (gust(16 * f + 3)) fx.smoke(w.x + Math.random() * 0.4 - 0.2, h + 0.6, w.z, { r: 0.06, gr: 0.057, b: 0.057, a: 0.62, s0: 0.35, s1: 2.6, vy: 1.4, life: 5 }); if (f > 0.3 && gust(24)) fx.fires.add({ x: w.x + Math.random() * 0.7 - 0.35, y: h + 0.45, z: w.z + Math.random() * 0.7 - 0.35, vy: 1.3, s0: 0.6 * f + 0.2, s1: 0.12, life: 0.45, r: 2.6, gr: 2.2, b: 1.8 }); } return w.t < 48;
    });
  }
  /** The nearest pools of light after dark: towns, campfires, burning wrecks. */
  lights() {
    const n = uniforms.uNight.value, L = [], c = this.cam, add = (x, z, r, s) => { const d = Math.hypot(x - c.x, z - c.z); if (d < c.dist * 1.6 + 60) L.push([d, x, z, r, s]); };
    for (const w of this.wrecks) if (w.k === 'burn' && w.t < 26) add(w.x, w.z, 6, (0.5 + n) * (0.8 + 0.3 * Math.sin(this.time * 13 + w.x)));
    if (n > 0.15 && c.dist < 420) {
      this.g.cities.forEach((q) => { const own = this.g.sides[0].known[q.id]; if (own >= 0) add(this.X(q.x), this.Z(q.y), 11, 0.42 * n); });
      if (c.dist < 150) for (const v of this.vis.values()) if (v.type === 'army' && !v.q.length && v.speed < 0.1) { const [x, y] = this.world.cellAt(v.x, v.z); if (!this.g.inside(x, y) || this.g.city(x, y) || !this.g.isLand(x, y)) continue; const fx = v.x - Math.cos(v.head) * 1.75, fz = v.z + Math.sin(v.head) * 1.75, h = this.world.height(fx, fz); this.pools.put('fire', fx, h, fz, { team: TEAM[2] }); add(fx, fz, 4.6, 1.5 * n * (0.85 + 0.2 * Math.sin(this.time * 11 + v.phase * 9))); if (Math.random() < 0.25 && c.dist < 70) this.fx.fires.add({ x: fx + Math.random() * 0.1, y: h + 0.12, z: fz, vy: 0.7, s0: 0.3, s1: 0.06, life: 0.5, r: 2.6, gr: 2.1, b: 1.6 }); }
    }
    L.sort((a, b) => a[0] - b[0]); uniforms.uLamps.value = Math.min(16, L.length); for (let i = 0; i < uniforms.uLamps.value; i++) uniforms.uLamp.value[i].set(L[i][1], L[i][2], L[i][3], L[i][4]);
  }
  /** Tell the sea which hulls are nearest, for foam and wakes. */
  hulls() {
    const L = [], c = this.cam, S1 = { destroyer: [2.8, 0.42], battleship: [4, 0.76], transport: [3.05, 0.74], carrier: [4.25, 0.84], submarine: [2.2, 0.36] };
    if (c.dist < 190) for (const v of this.vis.values()) if (S1[v.type]) { const d = Math.hypot(v.x - c.x, v.z - c.z); v.churn = lerp(v.churn || 0, clamp(v.speed / 18, 0, 1), 0.06); if (d < 160) L.push([d, v]); }
    L.sort((a, b) => a[0] - b[0]); uniforms.uShips.value = Math.min(12, L.length);
    L.slice(0, 12).forEach(([, v], i) => { uniforms.uShip.value[i].set(v.x, v.z, Math.sin(v.head), Math.cos(v.head)); uniforms.uHull.value[i].set(...S1[v.type], v.churn); });
  }

  // ---- pieces -------------------------------------------------------------------------------
  /** Where in its sector a piece belongs. */
  slot(u, list) {
    const { g } = this, D = UNITS[u.type], X = this.X(u.x), Z = this.Z(u.y), c = g.city(u.x, u.y), ground = D.domain === 'land', same = list.filter((v) => (ground || c ? UNITS[v.type].domain === D.domain : v.type === u.type) && v.on == null), n = same.indexOf(u);
    if (D.domain === 'sea') {
      if (!c) return { x: X, z: Z }; const s = this.plans[c.id].sea || [0, 1], l = Math.hypot(...s), ships = list.filter((v) => UNITS[v.type].domain === 'sea'), k = ships.indexOf(u), side = (k % 2 ? -1 : 1) * (1.75 + (k >> 1) * 1.9), B = this.plans[c.id].berth + 0.6;
      return { x: X + s[0] / l * B - s[1] / l * side, z: Z + s[1] / l * B + s[0] / l * side, head: Math.atan2(s[0], s[1]) };
    }
    if (D.domain === 'air') { if (c) return { x: X + 1.4 + (n % 3) * 1.4, z: Z + 2.5 + Math.floor(n / 3) * 1.1, y: 1.36, head: Math.PI, hide: n > 5 }; return { x: X, z: Z, air: true, n }; }
    if (c) return { x: X - 2.9 + (n % 2) * 2, z: Z + 2.7 + Math.floor(n / 2) * 1.2, head: 0, hide: n > 3 };
    const m = Math.min(same.length, 4), q = m === 1 ? [0, 0] : [[-1.9, -1.8], [1.9, 1.8], [1.9, -1.8], [-1.9, 1.8]][n % 4]; return { x: X + q[0], z: Z + q[1], hide: n > 3 };
  }
  V(u) {
    let v = this.vis.get(u.id); if (v) return v;
    v = { id: u.id, type: u.type, side: u.side, x: this.X(u.x), z: this.Z(u.y), head: hash2(u.id, 3, 1) * 6.28, q: [], speed: 0, phase: hash2(u.id, 1, 1) * 6, fresh: true, roll: 0 }; this.vis.set(u.id, v); return v;
  }
  /** Take the game's events and turn them into things to see. */
  play(events) {
    let actor = null;
    for (const e of events) {
      const shown = e.side === 0 || e.was === 0 || (e.x != null && this.sight[this.g.cell(e.x, e.y)]);
      if (e.t === 'move') {
        if (!e.seen) { this.vis.delete(e.id); continue; } const v = this.V({ ...e, x: e.fx, y: e.fy }); v.fresh = false; // ground pieces keep their places relative to each other, so a stack moves as a formation
        const p = v.q.findLast((q) => q.k === 'go') || v, hold = UNITS[e.type].domain === 'land' ? (a) => clamp(a, -2, 2) : () => 0; v.q.push({ k: 'go', x: this.X(e.x) + hold(p.x - this.X(e.fx)), z: this.Z(e.y) + hold(p.z - this.Z(e.fy)) });
      } else if (e.t === 'drop') {
        if (e.side === 1 && !this.sight[this.g.cell(e.x, e.y)]) { this.vis.delete(e.id); actor = null; continue; }
        const X = this.X(e.x), Z = this.Z(e.y), d = Math.hypot(this.X(e.fx) - X, this.Z(e.fy) - Z) || 1, off = e.hot && d > 1 ? 2.3 : 0, n = (this.drops = (this.drops || 0) + 1) % 3 - 1;
        actor = this.V({ id: e.id, type: e.type, side: e.side, x: e.fx, y: e.fy }); actor.fresh = false; actor.q.push({ k: 'drop', x: X + (this.X(e.fx) - X) / d * off + n * 1.3, z: Z + (this.Z(e.fy) - Z) / d * off + n * 0.9 }); this.fell = { x: e.x, y: e.y, at: actor.q.at(-1) };
      } else if (e.t === 'fight') { actor = this.V({ id: e.id, type: e.type, side: e.side, x: e.fx, y: e.fy }); actor.q.push({ k: 'fight', e, foe: this.V({ id: e.foe, type: e.foeType, side: 1 - e.side, x: e.x, y: e.y }) }); } else if (e.t === 'capture') { if (shown) { actor = this.V({ id: e.id, type: 'army', side: e.side, x: e.fx, y: e.fy }); if (this.fell?.x === e.x && this.fell.y === e.y && events.some((q) => q.t === 'drop' && q.x === e.x && q.y === e.y)) { actor.x = this.fell.at.x; actor.z = this.fell.at.z; actor.fresh = false; actor.q.push({ k: 'wait', t: 2.9, hide: true }); } actor.q.push({ k: 'storm', e }); } else actor = null; } else if (e.t === 'bomb') { actor = this.V({ id: e.id, type: e.nuke ? 'nuke' : 'bomber', side: e.side, x: e.fx, y: e.fy }); actor.q.push({ k: 'go', x: this.X(e.x), z: this.Z(e.y) }, { k: 'bomb', e }); if (e.nuke) this.ash = { t: 4.4, e }; } else if (e.t === 'die') {
        const v = this.vis.get(e.id); if (!v) continue; v.doomed = true; const act = { k: 'die', id: e.id, quiet: actor?.q.at(-1)?.k === 'storm' || e.rider }; if (actor?.q.some((q) => q.k === 'bomb' && q.e.nuke)) act.quiet = act.gone = true; (actor && this.vis.has(actor.id) ? actor : v).q.push(act);
      } else if (e.t === 'shot') {
        if (e.how === 'drop' || !shown && !this.g.visible(0, this.g.units.get(e.id) || { side: 1, on: 0 })) { actor = null; continue; }
        const seen = this.g.units.get(e.id), v = this.V({ id: e.id, type: e.type, side: e.side, x: e.fx, y: e.fy }), foe = e.foe != null ? this.vis.get(e.foe) : null;
        if (e.how === 'drone' && e.side === 1 && !(seen && this.g.visible(0, seen))) { if (!v.q.length) this.vis.delete(e.id); actor = foe || null; if (foe) foe.q.push({ k: 'sting', e }); continue; }
        actor = v; if (e.how === 'strafe') { if (!e.pass) v.q.push({ k: 'go', x: this.X(e.x) + (this.X(e.fx) - this.X(e.x)) * 0.35, z: this.Z(e.y) + (this.Z(e.fy) - this.Z(e.y)) * 0.35 }); v.q.push({ k: 'strafe', e }); } else v.q.push({ k: e.how === 'drone' ? 'sting' : e.how, e });
      } else if (e.t === 'flak') {
        if (!shown) { actor = null; continue; } actor = this.V({ id: e.id, type: e.type, side: e.side, x: e.x, y: e.y }); actor.q.push({ k: 'flak', e });
      } else if (e.t === 'fallout') { actor = this.vis.get(e.id) || null; if (actor) actor.q.push({ k: 'wait', t: 0.5 });
      } else if (e.t === 'crash') { actor = this.V({ ...e }); actor.q.push({ k: 'wait', t: 0.2 }); }
    }
    this.refog();
  }
  get busy() { for (const v of this.vis.values()) if (v.q.length) return true; return false; }
  /** The end of a gun barrel on one of the vehicles a unit has left, as last drawn: { at, way }. */
  muzzle(v, i) { const L = v.guns; return L?.length ? L[i % L.length] : { at: [v.x, (v.y || 0) + 0.6, v.z], way: [Math.sin(v.head), 0, Math.cos(v.head)] }; }
  duel(v, e, foe) {
    const D = UNITS[v.type], a = [v.x, (v.y || 0) + 0.5, v.z], b = [foe.x, (foe.y || 0) + 0.45, foe.z], big = v.type === 'battleship' || foe.type === 'battleship' ? 1.8 : D.domain === 'sea' ? 1.2 : 0.7;
    v.want = Math.atan2(b[0] - a[0], b[2] - a[2]); foe.want = v.want + Math.PI;
    if (v.type === 'submarine') { this.hear('torpedo', a[0], a[2]); for (let i = 0; i < 26; i++) this.fx.wake(lerp(a[0], b[0], i / 26), 0.1, lerp(a[2], b[2], i / 26), 0, 0); setTimeout(() => this.fx.explode(b[0], 0.4, b[2], 1.3, true), 380); return; }
    for (let i = 0; i < 11; i++) { const j = () => (Math.random() - 0.5) * 1.3, d = i * 0.055 + Math.random() * 0.04, back = i % 3 === 1; const p = back ? b : a, q = back ? a : b, by = back ? foe : v, gunned = !!RANKS[by.type], from = gunned ? this.muzzle(by, i).at : [p[0] + j(), p[1], p[2] + j()]; this.fx.tracer(from, [q[0] + j(), q[1], q[2] + j()], d, v.side ^ back ? [1, 0.35, 0.25] : [1, 0.8, 0.35]); setTimeout(() => { const gun = back ? foe.type : v.type; if (gun === 'battleship') { if (i % 4 < 2) this.hear('naval', p[0], p[2]); } else if (UNITS[gun].domain === 'sea') { if (i % 2 === 0) this.hear('cannon', p[0], p[2]); } else this.hear(gun === 'artillery' && i % 5 === 0 || gun === 'tank' && i % 3 === 0 || gun === 'apc' && i % 5 === 0 ? 'cannon' : 'rifle', p[0], p[2]); (back ? foe : v).kick = 1; if (gunned) { const m = this.muzzle(by, i); if (gun === 'tank') { if (i % 3 < 2) this.fx.muzzle(m.at, m.way); } else this.fx.flash(...m.at, 0.3); } else this.fx.flash(p[0] + j(), p[1] + 0.1, p[2] + j(), big); if (i % 4 === 0 && (gun !== 'army' || i === 0)) { const hit = RANKS[(back ? v : foe).type] ? 2.6 : 1.4; this.fx.explode(q[0] + j() * hit, q[1] - 0.1, q[2] + j() * hit, 0.32 * big, D.domain === 'sea'); } }, d * 1000); }
  }
  act(v, dt) {
    const g0 = this.g;
    const q = v.q[0]; if (!q) { v.going = false; return false; } q.t0 ??= this.time; const age = this.time - q.t0;
    if (q.k === 'go') {
      if (!v.going) { v.going = true; this.setOff(v); }
      const dx = q.x - v.x, dz = q.z - v.z, d = Math.hypot(dx, dz), sp = PACE[v.type] * S * (1 + Math.max(0, v.q.length - 4) * 0.18), step = sp * dt; v.speed = sp; if (d > 0.01) v.want = Math.atan2(dx, dz);
      if (d <= step) { v.x = q.x; v.z = q.z; v.q.shift(); return v.q.length ? this.act(v, dt - d / sp) : true; } v.x += dx / d * step; v.z += dz / d * step; return true;
    }
    v.speed = 0; v.going = false;
    if (q.k === 'fight') { if (!q.on) { q.on = true; this.duel(v, q.e, q.foe); } if (age > 0.72) v.q.shift(); return true; }
    if (q.k === 'storm') {
      const X = this.X(q.e.x), Z = this.Z(q.e.y);
      if (!q.on) { q.on = true; for (let i = 0; i < 14; i++) this.fx.tracer([v.x + (Math.random() - 0.5), 1.4, v.z + (Math.random() - 0.5)], [X + (Math.random() - 0.5) * 5, 1.6 + Math.random(), Z + (Math.random() - 0.5) * 5], i * 0.05); }
      if (Math.random() < dt * 12) this.hear('rifle', v.x, v.z); if (Math.random() < dt * 9) this.fx.explode(X + (Math.random() - 0.5) * 7, 1.5, Z + (Math.random() - 0.5) * 7, 0.45);
      v.want = Math.atan2(X - v.x, Z - v.z); if (q.e.won && age > 0.35) { v.x += (X - v.x) * dt * 2; v.z += (Z - v.z) * dt * 2; v.speed = 12; } if (age > 0.95) v.q.shift(); return true;
    }
    if (q.k === 'bomb') {
      const X = this.X(q.e.x), Z = this.Z(q.e.y), sea = !g0.isLand(q.e.x, q.e.y), base = Math.max(0.2, this.world.height(X, Z)), run = q.e.nuke ? 15 : 13;
      if (!q.on) { q.on = true; q.a = v.head; q.from = [v.x, v.z]; q.n = 0; q.cam = this.cam.dist; if (q.e.nuke && this.goal.dist < 118) { const b = this.goal; this.held = { tilt: b.tilt, dist: b.dist, t: 25 }; Object.assign(b, { x: X - Math.sin(b.yaw) * 17, z: Z - Math.cos(b.yaw) * 17, dist: 118, tilt: -0.5 }); } this.hear('jet', X, Z, { dur: 2.2 }); }
      const T = q.e.nuke ? 2.4 : 2.7, f = age / T, dx = Math.sin(q.a), dz = Math.cos(q.a), k = clamp(age / 0.7, 0, 1); v.speed = 34; v.want = q.a; v.climb = q.e.nuke ? 4 * clamp(f, 0, 1.4) : 0;
      const at = -run + 2 * run * f; v.x = lerp(q.from[0], X + dx * at, k); v.z = lerp(q.from[1], Z + dz * at, k);
      if (q.e.nuke) {
        if (!q.n && f > 0.28) { q.n = 1; this.bombs.push({ x: v.x, y: v.y, z: v.z, vx: (X - v.x) / 1.5, vz: (Z - v.z) / 1.5, t: 0, T: 1.5, y1: base + 1.5, s: 1.9, head: q.a, hit: () => this.fx.apocalypse(X, base, Z, sea) }); }
        if (age > 0.28 * T + 1.5) { v.climb = 0; v.q.shift(); }
        return true;
      }
      // a stick of heavy bombs walked right across the target, and the fires it leaves
      const w = 4 + q.e.r * 10, N = 20 + q.e.r * 22; while (q.n < N && f > 0.12 + q.n / N * 0.5) { const u = q.n / N * 2 - 1, i = q.n++, tx = X + dx * w * u + (Math.random() - 0.5) * w * 1.1, tz = Z + dz * w * u + (Math.random() - 0.5) * w * 1.1; this.bombs.push({ x: v.x, y: v.y - 0.2, z: v.z, vx: (tx - v.x) / 0.95, vz: (tz - v.z) / 0.95, t: 0, T: 0.95, y1: base, s: 1, head: q.a, hit: () => { this.fx.heavy(tx, base + 0.3, tz, 1.3 + Math.random() * 1.1, sea); if (!sea && i % 5 === 2) this.fx.blaze(tx, base, tz, 0.8 + Math.random() * 0.5); } }); }
      if (f >= 1) v.q.shift(); return true;
    }
    if (q.k === 'gun') {        // a tank gun at two sectors: flat, fast, and over in a moment
      const X = this.X(q.e.x), Z = this.Z(q.e.y); v.want = Math.atan2(X - v.x, Z - v.z); if (age < 0.35) return true;
      if (!q.on) { q.on = true; v.kick = 1; const sx = Math.sin(v.want), cx = Math.cos(v.want), x = v.x + sx * 1.6, z = v.z + cx * 1.6, j = () => (Math.random() - 0.5) * 2, tip = this.muzzle(v, 0); this.hear('cannon', v.x, v.z); this.fx.muzzle(tip.at, tip.way, 1.3); this.fx.tracer(tip.at, [X + j() * 0.5, 0.9, Z + j() * 0.5], 0, [1, 0.85, 0.5]); setTimeout(() => this.fx.explode(X + j(), 0.8, Z + j(), q.e.hit ? 1 : 0.6), 260); }
      if (age > 0.95) v.q.shift(); return true;
    }
    if (q.k === 'drop') {
      // out of the ramp, a moment of free fall, then down under canopy
      const T = 2.6, f = Math.min(1, age / T); q.from ??= [v.x, v.z]; if (!q.on) { q.on = true; this.hear('march', v.x, v.z, { dur: 0.5 }); }
      const e = 1 - (1 - f) * (1 - f); v.x = lerp(q.from[0], q.x, e); v.z = lerp(q.from[1], q.z, e); v.fall = 5.2 * (f < 0.18 ? 1 - f * 1.4 : 0.748 * (1 - (f - 0.18) / 0.82)); v.open = clamp((f - 0.1) / 0.16, 0, 1);
      if (f >= 1) { v.fall = 0; v.open = 0; v.shed = this.time; for (let i = 0; i < 10; i++) this.fx.dust(v.x, this.world.height(v.x, v.z) + 0.15, v.z); v.q.shift(); } return true;
    }
    if (q.k === 'shell') {
      const X = this.X(q.e.x), Z = this.Z(q.e.y), d = Math.hypot(X - v.x, Z - v.z), fly = 0.55 + d / 60, sx = Math.sin(v.head), cx = Math.cos(v.head); v.want = Math.atan2(X - v.x, Z - v.z);
      if (age < 0.4) return true;
      if (!q.on) { q.on = true; q.off = [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3]; v.kick = 1; this.hear('howitzer', v.x, v.z); setTimeout(() => this.hear('shell', X, Z), Math.max(0, fly - 0.6) * 1000); for (const s of [-0.9, 0.9]) { const x = v.x + s * cx + 1.5 * sx, z = v.z - s * sx + 1.5 * cx; this.fx.flash(x, v.y + 1.3, z, 1.5); for (let i = 0; i < 7; i++) this.fx.dust(x, v.y + 0.15, z); } }
      const f = Math.min(1, (age - 0.4) / fly), arc = (p) => [lerp(v.x, X + q.off[0], p), lerp(v.y + 1.2, 1, p) + Math.sin(p * Math.PI) * (3 + d * 0.22), lerp(v.z, Z + q.off[1], p)], [x, y, z] = arc(f);
      this.fx.fires.add({ x, y, z, s0: 0.42, s1: 0.2, life: 0.08, r: 3, gr: 2.2, b: 1.2, seed: -1 }); this.fx.smokes.add({ x, y, z, s0: 0.14, s1: 0.5, life: 0.7, r: 0.8, gr: 0.8, b: 0.8, a: 0.25 });
      if (f >= 1) { this.fx.explode(X + q.off[0], 1, Z + q.off[1], q.e.hit ? 1.3 : 0.8, !this.g.isLand(q.e.x, q.e.y)); v.q.shift(); } return true;
    }
    if (q.k === 'sting') {
      const X = this.X(q.e.x), Z = this.Z(q.e.y); if (!q.on) { q.on = true; this.hear('buzz', X, Z, { dur: 1.3 }); } if (age < 1.25) return true;
      if (!q.hit) { q.hit = true; this.fx.explode(X + (Math.random() - 0.5) * 2.4, 0.9, Z + (Math.random() - 0.5) * 2.4, q.e.hit ? 0.55 : 0.35); } if (age > 1.6) v.q.shift(); return true;
    }
    if (q.k === 'strafe') {
      // down the length of the city, guns first, then two bombs, and round again
      const X = this.X(q.e.x), Z = this.Z(q.e.y); if (!q.on) { q.on = true; q.a = Math.atan2(X - v.x, Z - v.z); q.from = [v.x, v.z]; this.hear('jet', X, Z, { dur: 1 }); }
      const T = 1.05, f = Math.min(1, age / T), dx = Math.sin(q.a), dz = Math.cos(q.a), L = 17, bx = X - dx * 9, bz = Z - dz * 9, k = Math.min(1, f * 4); v.x = lerp(q.from[0], bx, k * (1 - f)) * (1 - f) + (X + dx * (L * f - 6)) * f; v.z = lerp(q.from[1], bz, k * (1 - f)) * (1 - f) + (Z + dz * (L * f - 6)) * f; v.want = q.a; v.speed = 40; v.dive = Math.sin(f * Math.PI);
      if (f > 0.15 && f < 0.6 && Math.random() < dt * 40) { const j = () => (Math.random() - 0.5) * 3; this.fx.tracer([v.x, v.y, v.z], [X + j(), 1.3, Z + j()], 0, v.side ? [1, 0.35, 0.25] : [1, 0.8, 0.35]); this.hear('rifle', X, Z); }
      if (q.e.foe != null && Math.random() < dt * 16) { const j = () => (Math.random() - 0.5) * 6; this.fx.tracer([X + j(), 1.5, Z + j()], [v.x + j(), v.y + j() * 0.4, v.z + j()], 0, v.side ? [1, 0.8, 0.35] : [1, 0.35, 0.25]); }
      if (f > 0.55 && !q.hit) { q.hit = true; for (let i = 0; i < 2; i++) setTimeout(() => this.fx.explode(X + (Math.random() - 0.5) * 5, 1.4, Z + (Math.random() - 0.5) * 5, q.e.hit ? 1 : 0.6), i * 130); }
      if (f >= 1) { v.dive = 0; v.q.shift(); } return true;
    }
    if (q.k === 'flak') {      // the city's guns: streams of tracer and black puffs walking up to the aircraft
      const X = this.X(q.e.fx), Z = this.Z(q.e.fy), j = (n) => (Math.random() - 0.5) * n; q.n ??= 0;
      while (q.n < 12 && age > q.n * 0.055) {
        const near = 5 - q.n * 0.3, x = v.x + j(near), y = (v.y || 4) + j(2.4), z = v.z + j(near); this.fx.tracer([X + j(5), 2, Z + j(5)], [x, y, z], 0, q.e.side ? [1, 0.85, 0.4] : [1, 0.4, 0.3]);
        this.fx.flash(x, y, z, 0.7); this.fx.smoke(x, y, z, { r: 0.09, gr: 0.09, b: 0.1, a: 0.75, s0: 0.5, s1: 1.7, vy: 0.1, life: 2.6 }); if (q.n % 3 === 0) this.hear('shell', x, z); q.n++;
      }
      if (age > 0.8) v.q.shift(); return true;
    }
    if (q.k === 'die') { const w = this.vis.get(q.id); v.q.shift(); if (w) { if (!q.quiet) this.fx.explode(w.x, (w.y || 0.2) + 0.4, w.z, { army: 0.5, apc: 1, tank: 1.2, artillery: 1, fighter: 0.8, bomber: 1.2, nuke: 1.2, airlift: 1.4, battleship: 2.6, carrier: 2.6 }[w.type] || 1.7, UNITS[w.type].domain === 'sea'); if (!q.gone) this.wreck(w); this.vis.delete(q.id); } return true; }
    if (age > (q.t || 0)) v.q.shift(); return true;
  }
  drawUnits(dt) {
    const { g, world } = this, drawn = new Set(), engaged = new Set(); for (const v of this.vis.values()) for (const q of v.q) { if (q.foe) engaged.add(q.foe.id); if (q.e?.foe != null) engaged.add(q.e.foe); }
    for (const u of g.units.values()) {
      if (u.on != null && !(this.vis.get(u.id)?.q.length)) { this.vis.delete(u.id); continue; }
      if (!g.visible(0, u) && !this.vis.get(u.id)?.q.length) { this.vis.delete(u.id); continue; }
      const list = g.here(u.x, u.y), v = this.V(u), s = this.slot(u, list); drawn.add(u.id); if (v.fresh) { v.x = s.x; v.z = s.z; if (s.head != null) v.head = s.head; v.fresh = false; }
      const moving = this.act(v, dt); v.air = UNITS[u.type].domain === 'air' && s.y == null;
      if (!moving) {
        if (s.air && u.type === 'fighter') { const a = this.time * 0.9 + v.phase, tx = s.x + Math.cos(a) * 2.6, tz = s.z + Math.sin(a) * 2.6; v.x = lerp(v.x, tx, dt * 3); v.z = lerp(v.z, tz, dt * 3); v.want = -a; v.bank = -0.5; v.speed = 5; } else if (s.air) { const a = this.time * 0.4 + v.phase; v.x = lerp(v.x, s.x + Math.cos(a) * 3.2, dt * 2); v.z = lerp(v.z, s.z + Math.sin(a) * 3.2, dt * 2); v.want = -a; v.bank = -0.25; v.speed = 4; } else { const dx = s.x - v.x, dz = s.z - v.z, d = Math.hypot(dx, dz), sp = Math.min(9, d * 3 + 1.2); v.bank = 0; if (d > 0.05) { v.x += dx / d * Math.min(d, sp * dt); v.z += dz / d * Math.min(d, sp * dt); v.want = Math.atan2(dx, dz); v.speed = sp; } else { v.speed = 0; if (s.head != null) v.want = s.head; } }
      }
      if (!v.q.length && !engaged.has(u.id) || v.hp == null) this.wound(v, u);      // damage shows once the shots that did it have landed
      this.place(v, u, s, dt);
    }
    for (const v of [...this.vis.values()]) if (!drawn.has(v.id) && this.vis.has(v.id)) { if (v.q.length) this.act(v, dt); else if (!v.doomed || (v.idle = (v.idle || 0) + dt) > 6) { this.vis.delete(v.id); continue; } if (this.vis.has(v.id)) this.place(v, null, {}, dt); }
  }
  /** Bring what is seen of a unit's strength up to date. A vehicle lost from a unit that fights on is left burning. */
  wound(v, u) {
    const R = RANKS[v.type], was = v.hp; v.hp = u.hp; if (!R || was == null || u.hp >= was) return; const sin = Math.sin(v.head), cos = Math.cos(v.head);
    for (let i = u.hp; i < Math.min(was, R.length); i++) { const [x, z] = R[i], w = { ...v, x: v.x + x * cos + z * sin, z: v.z - x * sin + z * cos, id: v.id + i }; this.fx.explode(w.x, (v.y || 0) + 0.4, w.z, 0.5); this.wreck(w); }
  }
  /** Fires and smoke from the holes in a ship: more of both the less strength it has left. */
  damage(v, hurt, y, dt) {
    const { fx } = this, [L, deck] = HULL[v.type], n = Math.ceil(hurt * 4), sin = Math.sin(v.head), cos = Math.cos(v.head);
    for (let i = 0; i < n; i++) {
      const a = (hash2(v.id, i, 21) * 2 - 1) * L, b = (hash2(v.id, i, 22) - 0.5) * 0.5, x = v.x + a * sin + b * cos, z = v.z + a * cos - b * sin, bad = hurt >= 0.5, vx = sin * v.speed, vz = cos * v.speed;
      for (let k = dt * (3 + 12 * hurt) * (1 + v.speed * 0.35), back = 0; k > 0; k--) if (Math.random() < k) { back = Math.random() * v.speed * dt; fx.smoke(x - sin * back, y + deck, z - cos * back, bad ? { r: 0.07, gr: 0.066, b: 0.066, a: 0.62, s0: 0.42, s1: 2.7, vy: 1.3, vx: 0.25 + vx * 0.2, vz: 0.12 + vz * 0.2 } : { r: 0.3, gr: 0.3, b: 0.31, a: 0.38, s0: 0.22, s1: 1.4 }); }
      if (bad && i < n - 1 && Math.random() < dt * 34) fx.fires.add({ x: x + Math.random() * 0.4 - 0.2, y: y + deck - 0.05, z: z + Math.random() * 0.4 - 0.2, on: v, ox: v.x, oz: v.z, vy: 1.3, s0: 0.8, s1: 0.12, life: 0.45, r: 2.6, gr: 2.2, b: 1.8 });
    }
  }
  /** A pair of drones: out from the squad, then circling over what they watch. */
  drawDrones(v, u) {
    const sting = v.q[0]?.k === 'sting' ? v.q[0].e : null, d = u?.drone || sting; if (!d) { v.up = null; return; } if (this.cam.dist > 260) return;
    v.up ??= this.time; const out = clamp((this.time - v.up) / 1.1, 0, 1), k = out * out * (3 - 2 * out), X = this.X(d.x), Z = this.Z(d.y);
    for (let i = 0; i < 2; i++) { const a = this.time * 0.8 + i * Math.PI + v.phase, x = lerp(v.x, X + Math.cos(a) * 2.4, k), z = lerp(v.z, Z + Math.sin(a) * 2.4, k), gone = sting && out >= 1 && i === 0 && this.time - v.up > 1.25; if (!gone) this.pools.put('drone', x, Math.max(0, this.world.height(x, z)) + 0.6 + 1.7 * k + Math.sin(this.time * 3 + i * 2) * 0.07, z, { team: TEAM[v.side], yaw: k < 1 ? Math.atan2(X - v.x, Z - v.z) : -a, pitch: k < 1 ? 0.3 : 0.1, s: 1.5 }); }
  }
  place(v, u, s, dt) {
    if (v.type === 'army' || v.q[0]?.k === 'sting') this.drawDrones(v, u);
    const { pools, world, fx } = this, T = TEAM[v.side], D = UNITS[v.type], air = D.domain === 'air', near = this.cam.dist < 300, hurt = v.hp == null ? 0 : clamp(1 - v.hp / D.str, 0, 1);
    if (v.want != null) { let d = v.want - v.head; d = Math.atan2(Math.sin(d), Math.cos(d)); const k = Math.min(1, dt * (air ? 9 : D.domain === 'sea' ? 4.5 : 8)); v.head += d * k; v.roll = lerp(v.roll, v.bank ?? clamp(-d * 1.3, -0.9, 0.9), Math.min(1, dt * 6)); }
    const gh = world.height(v.x, v.z), alt = air ? (s.y != null && !v.q.length ? s.y : Math.max(1, gh) + ({ bomber: 4.6, nuke: 5, airlift: 5.2 }[v.type] || 3.4) - (v.dive || 0) * 0.9 + (v.climb || 0)) : D.domain === 'sea' ? 0 : gh; v.y = v.y == null ? alt : lerp(v.y, alt, Math.min(1, dt * (air ? 3 : 20)));
    if ((s.hide && !v.q.length) || v.q[0]?.hide) return; const sin = Math.sin(v.head), cos = Math.cos(v.head), o = { team: T, yaw: v.head };
    if (D.domain === 'land') {
      v.phase += v.speed * dt * 1.35; const st = clamp(v.speed / 9, 0, 1) * 0.75, close = this.cam.dist < 48;
      const P = (x, z) => [v.x + x * cos + z * sin, v.z - x * sin + z * cos], pit = (x, a, b) => Math.atan2(world.height(...P(x, a)) - world.height(...P(x, b)), b - a); v.kick = (v.kick || 0) * Math.exp(-dt * 9);
      const lift = v.fall || 0, canopy = (x, y, z, s = 1.25, up = 0.5) => { if (lift > 0.05 && v.open > 0) pools.put('chute', x, y + up, z, { team: T, yaw: v.phase, s, sx: 0.25 + 0.75 * v.open, sz: 0.25 + 0.75 * v.open, roll: Math.sin(this.time * 2 + v.phase) * 0.07 }); };
      if (v.type === 'army') {
        // a squad of a dozen: loose files on the march, spread out and looking about at rest
        if (this.cam.dist < 260) for (let i = 0; i < 12; i++) { const f = i % 3 - 1, r = Math.floor(i / 3), jx = hash2(v.id, i, 5) - 0.5, jz = hash2(v.id, i, 6) - 0.5, p = P(f * 0.62 + jx * 0.3, 0.95 - r * 0.64 + jz * 0.34 + Math.abs(f) * -0.16), wide = 1 + Math.min(1, lift) * 0.8, sway = lift * (0.12 + hash2(v.id, i, 8) * 0.3); p[0] = v.x + (p[0] - v.x) * wide; p[1] = v.z + (p[1] - v.z) * wide; const y = world.height(...p) + lift + sway; canopy(p[0], y, p[1], 0.5, 0.42); pools.put(close ? 'soldier' : 'soldierFar', p[0], y, p[1], { team: T, yaw: v.head + (st ? 0 : (hash2(v.id, i, 7) - 0.5) * 1.6 + Math.sin(this.time * 0.35 + i * 2.1) * 0.25), phase: v.phase * 1.7 + i * 1.9, stride: st }); }
      } else if (v.type === 'artillery') {
        // two guns side by side, each with its crew
        for (const x of [-0.95, 0.95]) {
          const p = P(x, 0.1), y = world.height(...p) + lift; canopy(p[0], y, p[1]); pools.put(close ? 'artillery' : 'artilleryFar', p[0] - sin * 0.16 * v.kick, y, p[1] - cos * 0.16 * v.kick, { ...o, pitch: pit(x, -0.7, 0.9) - 0.05 * v.kick }); if (v.speed > 3 && near && Math.random() < dt * 6) { const [a, b] = P(x, -0.8); fx.dust(a, world.height(a, b) + 0.1, b); }
          if (this.cam.dist < 160 && !lift) for (const [a, b, t] of [[-0.42, -0.42, 0.5], [0.4, -0.5, -0.4], [-0.72, -0.9, 1.1]]) { const q = P(x + a * 0.85, b); pools.put(close ? 'soldier' : 'soldierFar', q[0], world.height(...q), q[1], { team: T, yaw: v.head + (st ? 0 : t + Math.sin(this.time * 0.4 + a * 9) * 0.2), phase: v.phase * 1.7 + a * 7, stride: st }); }
        }
      } else {
        // one vehicle for each point of strength, the leader in front
        const m = v.type, passengers = u ? this.g.cargo(u).length : 0;
        const guns = (v.guns = []), out = m === 'tank' ? [1.44, 0.565] : [0.62, 0.66];
        for (const [k, [x, z]] of RANKS[m].slice(0, Math.max(1, v.hp ?? 9)).entries()) {
          const p = P(x, z), y = world.height(...p) + lift; canopy(p[0], y, p[1]); const pitch = lift ? 0 : pit(x, z - 0.8, z + 0.8) - 0.07 * v.kick, cp = Math.cos(pitch), sp = Math.sin(pitch), f = out[0] * cp + out[1] * sp; guns.push({ at: [p[0] + sin * f, y + out[1] * cp - out[0] * sp, p[1] + cos * f], way: [sin * cp, -sp, cos * cp] }); pools.put(close ? m : m + 'Far', p[0], y, p[1], { ...o, pitch, char: hurt * 0.4 }); if (hurt > 0 && k === 0 && near && !lift && Math.random() < dt * 7 * hurt) { const [a, b] = P(x, z - 0.6); fx.smoke(a, y + 0.6, b, { r: 0.2, gr: 0.2, b: 0.2, a: 0.42, s0: 0.16, s1: 1.1, life: 2.6 }); } if (v.speed > 3 && near && Math.random() < dt * 9) { const [a, b] = P(x, z - 0.95); fx.dust(a, world.height(a, b) + 0.1, b); }
          if (k < passengers && this.cam.dist < 120) for (const e of [-1, 1]) { const q = P(x + e * 0.15, z - 0.42); pools.put(close ? 'soldier' : 'soldierFar', q[0], y + 0.36 + 0.42 * Math.sin(pitch), q[1], { team: T, yaw: v.head + e * (0.9 + 0.3 * Math.sin(this.time * 0.5 + v.phase + k)) }); }
        }
      }
    } else if (air) {
      const parked = s.y != null && !v.q.length; pools.put(v.type, v.x, v.y + (parked ? 0 : Math.sin(this.time * 1.6 + v.phase) * 0.12), v.z, { ...o, char: hurt * 0.7, roll: parked ? 0 : v.roll + hurt * 0.22 * Math.sin(this.time * 1.1 + v.phase), s: { airlift: 0.78, nuke: 0.85 }[v.type] || 0.72 });
      if (hurt > 0 && near) {      // one engine alight: a black trail in the air, a wisp on the ground
        const x = v.x + cos * 0.55, z = v.z - sin * 0.55; if (Math.random() < dt * (parked ? 3 : 34)) fx.smoke(x - sin * 0.4, v.y, z - cos * 0.4, { r: 0.1, gr: 0.095, b: 0.095, a: 0.55, s0: 0.2, s1: 1.2, vy: 0.3, life: 2.6 });
        if (!parked && Math.random() < dt * 30) fx.fires.add({ x: x - sin * 0.2, y: v.y, z: z - cos * 0.2, on: v, ox: v.x, oz: v.z, s0: 0.34, s1: 0.1, life: 0.2, r: 2.8, gr: 2.2, b: 1.6 });
      }
      if (!parked && v.speed > 30 && near) fx.smokes.add({ x: v.x - sin * 0.8, y: v.y, z: v.z - cos * 0.8, s0: 0.12, s1: 0.5, life: 0.9, r: 0.95, gr: 0.97, b: 1, a: 0.24 });
    } else {
      const b = Math.sin(this.time * 0.9 + v.phase) * 0.045, y = (v.type === 'submarine' ? -0.16 : 0) + b - hurt * 0.12, list = hurt * 0.2 * (hash2(v.id, 5, 9) > 0.5 ? 1 : -1), tl = { ...o, char: hurt * 0.9, pitch: Math.sin(this.time * 0.7 + v.phase) * 0.014 - hurt * 0.02, roll: Math.sin(this.time * 0.8 + v.phase * 2) * 0.03 + v.roll * 0.08 + list }; pools.put(v.type, v.x, y, v.z, tl);
      const n = u ? this.g.cargo(u).length : 0; if (n && near) for (let i = 0; i < n; i++) if (v.type === 'transport') { const c = this.g.cargo(u)[i], lx = (i % 2 ? 1 : -1) * 0.36, lz = 1.25 - (i >> 1) * 0.72, on = (dx, dz) => [v.x + (lx + dx) * cos + (lz + dz) * sin, y + 0.7, v.z - (lx + dx) * sin + (lz + dz) * cos]; if (c.type !== 'army') pools.put(c.type + 'Far', ...on(0, 0), { ...o, s: 0.44 }); else if (this.cam.dist < 160) for (let k = 0; k < 6; k++) pools.put('soldierFar', ...on((k % 3 - 1) * 0.16, (k > 2 ? 0.14 : -0.14)), { ...o, s: 0.6 }); } else { const lx = i < 6 ? 0.72 : -1.05, lz = i < 6 ? -3 + i * 0.52 : -2 + (i - 6) * 0.6; pools.put('fighter', v.x + lx * cos + lz * sin, y + 0.95, v.z - lx * sin + lz * cos, { ...o, yaw: v.head + (lx > 0 ? -0.7 : 0.7), s: 0.27 }); }
      if (v.speed > 6 && near && v.type !== 'submarine') for (const e of [-1, 1]) if (Math.random() < dt * 22) { const l = { destroyer: 2.5, transport: 2.6, battleship: 3.5, carrier: 3.6 }[v.type]; fx.smokes.add({ x: v.x + sin * l + cos * e * 0.15, y: 0.2, z: v.z + cos * l - sin * e * 0.15, vx: cos * e * 1.4, vz: -sin * e * 1.4, vy: 1.1, g: 3, s0: 0.12, s1: 0.5, life: 0.5, r: 0.95, gr: 1, b: 1, a: 0.45 }); }   // spray off the bow
      if (hurt > 0 && near) this.damage(v, hurt, y, dt);
    }
  }

  frame(dt) {
    dt = Math.min(dt, 0.1); this.time += dt; uniforms.uTime.value = this.time; uniforms.uGrid.value = lerp(uniforms.uGrid.value, this.grid ? 0.42 * clamp((this.cam.dist - 8) / 40, 0.15, 1) * clamp(1.5 - this.cam.dist / 700, 0.25, 1) : 0, 0.1);
    this.moveCamera(dt); this.stepFog(dt);
    if (this.g.climate) { const s = this.g.spell(); if (s) this.weather.force = s.on ? 1 : this.g.world === 'ice' ? 0.22 : 0; }      // the sky follows the rules
    const over = this.weather.step(dt, this.time, this.cam, this.h * this.renderer.getPixelRatio()); this.sky.storm = over; this.sky.mode = this.hours; this.sky.step(dt, { sun: this.sun, hemi: this.hemi, scene: this.scene, renderer: this.renderer });
    if (this.weather.flash > 0.02) this.hemi.intensity += this.weather.flash * (Math.random() < 0.7 ? 5 : 1); if (this.weather.struck) { this.weather.struck = false; const pan = Math.random() * 1.6 - 0.8; setTimeout(() => this.sound?.c && this.sound.play('naval', { gain: 0.32, dull: 420, echo: 0.9, pan }), 700 + Math.random() * 1800); } this.world.update(this.cam, this.camera.position); if (this.sound?.c) this.sound.ambience(dt, this.surroundings());
    this.pools.view = (this._f ||= new THREE.Frustum()).setFromProjectionMatrix((this._m ||= new THREE.Matrix4()).multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)); this.pools.margin = 11; this.pools.begin(); this.drawCities(dt); this.drawUnits(dt); this.drawWrecks(dt); this.drawBombs(dt); this.drawCountry(dt); this.hulls(); this.lights(); this.pools.end(); this.fx.ground ??= (X, Z) => Math.max(0, this.world.height(X, Z)); this.renderer.toneMappingExposure *= 1 + this.fx.glare; this.fx.update(dt, this.h * this.renderer.getPixelRatio());
    if (this.lens) {
      const L = this.lens, c = this.cam; L.focus = this.camera.position.distanceTo(this._fp ||= new THREE.Vector3()) && this.camera.position.distanceTo(this._fp.set(c.x, 0.5, c.z)); L.blur = 9 * (1 - clamp((c.dist - 9) / 34, 0, 1)); L.m.uniforms.uNight.value = uniforms.uNight.value;
      for (let i = 0; i < 4; i++) { const q = this.fx.rings.at(-1 - i), p = q && this.project(q.x, q.y, q.z); if (!p) { L.rings[i].w = 0; continue; } const life = 0.7 + q.s * 0.09, f = q.t / life, wide = q.s * 5.5 * Math.pow(f, 0.6) / (2 * Math.tan(this.camera.fov * Math.PI / 360) * this.camera.position.distanceTo(this._fp.set(q.x, q.y, q.z))); L.rings[i].set(p.x / this.w, 1 - p.y / this.h, wide, 0.018 * (1 - f) * (1 - f) * Math.min(1, q.s)); }
    }
    this.renderer.shadowMap.autoUpdate = this.cam.dist < 260 || (this.tick = (this.tick || 0) + 1) % 4 === 0;      // from high up, shadows can lag a little
    this.fogPass.plumes = this.fx.plumes; this.renderer.setRenderTarget(this.rt); this.renderer.render(this.scene, this.camera); this.composer.render(dt);
  }
}
