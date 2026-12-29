// Smoke, fire, tracers and wakes. Plain particles, moved on the processor; the counts are small.
import * as THREE from 'three';
import { uniforms } from './shared.js';

class Cloud {
  constructor(scene, max, additive) {
    this.max = max; this.p = []; const g = (this.geo = new THREE.BufferGeometry());
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.siz = new Float32Array(max); this.sd = new Float32Array(max * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.siz, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(this.sd, 2));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uH: { value: 800 }, uNoise: uniforms.uNoise, uLit: uniforms.uLit },
      vertexShader: 'attribute vec4 aCol; attribute float aSize; attribute vec2 aSeed; varying vec2 vS; varying vec4 vC; uniform float uH; void main(){ vC=aCol; vS=aSeed; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(900.,aSize*uH*projectionMatrix[1][1]*.5/max(.1,-p.z)); }',
      // every puff is its own turning piece of noise, lit from the upper left; fire burns through it from white to red
      fragmentShader: `varying vec4 vC; varying vec2 vS; uniform sampler2D uNoise; uniform vec3 uLit; void main(){ vec2 q=gl_PointCoord-.5; float d=length(q)*2.; if(d>1.) discard; float a0=vS.x*6.283+vS.y*(vS.x-.5)*1.6, c=cos(a0), s=sin(a0); vec2 u=mat2(c,s,-s,c)*q;
        float n=texture2D(uNoise,u*.32+vS.x*vec2(7.3,3.1)+vS.y*.012).g*.62+texture2D(uNoise,u*.85+vS.x*5.).g*.38;` + (additive
        ? `float b=max(0.,1.-d); if(vS.x<0.){ gl_FragColor=vec4(vC.rgb*(b*b+pow(b,8.)*2.),b*vC.a); return; } float h=smoothstep(.12,.95,b*.85+n*.75-.18); vec3 k=mix(vec3(.55,.06,.01),mix(vec3(1.,.42,.08),vec3(1.,.9,.6),smoothstep(.5,.95,h)),smoothstep(.1,.55,h)); gl_FragColor=vec4(vC.rgb*k*h*h*1.5,h*vC.a*smoothstep(1.,.75,d)); }`
        : `float e=smoothstep(1.,.35,d+(n-.5)*1.15); float hz=sqrt(max(0.,1.-d*d)); float l=clamp(dot(normalize(vec3(q*2.+(n-.5)*.9,hz+.25)),normalize(vec3(-.55,-.7,.45))),0.,1.); gl_FragColor=vec4(vC.rgb*(uLit*.93+.03)*(.5+.85*l)*(.75+.5*n),e*vC.a*smoothstep(1.,.8,d)); }`) });
    this.mat = m; this.pts = new THREE.Points(g, m); this.pts.frustumCulled = false; this.pts.renderOrder = 3; scene.add(this.pts);
  }
  add(o) { if (this.p.length < this.max) this.p.push({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, s0: 0.3, s1: 0.6, r: 1, gr: 1, b: 1, a: 1, life: 1, t: 0, seed: Math.random(), ...o }); }
  update(dt, h) {
    this.mat.uniforms.uH.value = h; let n = 0; const keep = [];
    for (const p of this.p) {
      p.t += dt; if (p.t < 0) { keep.push(p); continue; } if (p.t >= p.life) continue; keep.push(p);
      if (p.on) { p.x += p.on.x - (p.ox ?? p.on.x); p.z += p.on.z - (p.oz ?? p.on.z); p.ox = p.on.x; p.oz = p.on.z; }      // carried along by what it burns on
      const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const f = p.t / p.life, i = n++; this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z; this.sd[i * 2] = p.seed; this.sd[i * 2 + 1] = p.t; this.siz[i] = p.s0 + (p.s1 - p.s0) * Math.sqrt(f);
      const a = p.a * (f < 0.12 ? f / 0.12 : 1 - (f - 0.12) / 0.88); this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.gr; this.col[i * 4 + 2] = p.b; this.col[i * 4 + 3] = a;
    }
    this.p = keep; this.geo.setDrawRange(0, n); for (const k of ['position', 'aCol', 'aSize', 'aSeed']) this.geo.attributes[k].needsUpdate = true;
  }
}
const R = (a = 1) => (Math.random() - 0.5) * 2 * a;

export class Effects {
  constructor(scene) {
    this.smokes = new Cloud(scene, 5000, false); this.fires = new Cloud(scene, 5000, true);
    this.light = new THREE.PointLight('#ffb060', 0, 60, 1.6); scene.add(this.light); this.shake = 0; this.bits = []; this.rings = []; this.shows = []; this.plumes = []; this.glare = 0; for (const q of uniforms.uScar.value) q.set(0, 0, 0, 0);
    this.tr = []; const g = (this.tg = new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 6), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(600 * 6), 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); this.lines.frustumCulled = false; this.lines.renderOrder = 4; scene.add(this.lines);
  }
  smoke(x, y, z, o = {}) { this.smokes.add({ x, y, z, vx: 0.25 + R(0.08), vy: 0.7, vz: 0.12, drag: 0.15, s0: 0.35, s1: 2, life: 4.5, r: 0.42, gr: 0.42, b: 0.44, a: 0.4, ...o }); }
  wake(x, y, z, vx, vz) { this.smokes.add({ x, y, z, vx, vz, drag: 1.2, s0: 0.3, s1: 1.3, life: 1.9, r: 0.95, gr: 1, b: 1, a: 0.28 }); }
  dust(x, y, z) { this.smokes.add({ x: x + R(0.3), y, z: z + R(0.3), vy: 0.25, drag: 1, s0: 0.2, s1: 1.1, life: 1.1, r: 0.72, gr: 0.63, b: 0.5, a: 0.22 }); }
  /** Scorch the ground for a while. */
  burn(x, z, r, k) { const u = uniforms.uScar.value; let b = u[0]; for (const q of u) if (q.w < b.w) b = q; b.set(x, z, r, k); }
  tracer(a, b, delay = 0, tone = [1, 0.75, 0.35]) { this.tr.push({ a, b, t: -delay, life: Math.max(0.09, Math.hypot(a[0] - b[0], a[2] - b[2]) / 60), tone }); }
  flash(x, y, z, s = 1) { this.fires.add({ x, y, z, s0: s * 0.9, s1: s * 0.5, life: 0.09, r: 3, gr: 2.1, b: 1.1, seed: -1 }); this.smokes.add({ x, y, z, vy: 0.5, vx: 0.2, drag: 1, s0: s * 0.35, s1: s * 1.1, life: 0.9, r: 0.7, gr: 0.68, b: 0.64, a: 0.3 }); }
  /** A tank gun going off: a tongue of flame out of the barrel, then a jet of smoke along the shot. */
  muzzle([x, y, z], [a, b, c], s = 1) {
    for (let i = 0; i < 9; i++) { const d = (i * 0.085 - 0.03) * s, w = [0.3, 0.46, 0.52, 0.5, 0.44, 0.36, 0.28, 0.2, 0.12][i] * s; this.fires.add({ x: x + a * d, y: y + b * d, z: z + c * d, vx: a * 0.6, vy: b * 0.6, vz: c * 0.6, s0: w, s1: w * 0.8, life: 0.17, r: 1.5, gr: 0.62 - i * 0.03, b: 0.13, seed: -1 }); }
    for (let i = 0; i < 9; i++) { const v = 1.2 + i * 0.75; this.smokes.add({ x: x + a * 0.1, y: y + b * 0.1, z: z + c * 0.1, vx: a * v + R(0.25), vy: b * v + 0.18 + R(0.15), vz: c * v + R(0.25), drag: 3.2, s0: 0.14 * s, s1: (0.75 + i * 0.05) * s, life: 1.1 + i * 0.05, r: 0.72, gr: 0.69, b: 0.64, a: 0.34 }); }
    this.dust(x + a * 0.3, y - 0.45, z + c * 0.3);
  }
  explode(x, y, z, s = 1, water = false) {
    this.hear?.('boom', x, z, { size: s }); if (s > 0.5) this.rings.push({ x, y, z, t: 0, s }); if (water && s > 1) this.hear?.('splash', x, z);
    this.fires.add({ x, y, z, s0: s * 2.5, s1: s * 5, life: 0.22, r: 2.4, gr: 1.7, b: 1, seed: -1 }); if (!water) this.burn(x, z, s * 1.5, 0.85);
    for (let i = 0; i < 16 * Math.min(3, s); i++) this.fires.add({ x: x + R(s * 0.3), y, z: z + R(s * 0.3), vx: R(2.6 * s), vy: Math.random() * 3 * s, vz: R(2.6 * s), drag: 3, s0: 0.7 * s, s1: 1.8 * s, life: 0.45 + Math.random() * 0.5, r: 3, gr: 2.6, b: 2.2 });
    for (let i = 0; i < 18; i++) this.fires.add({ x, y, z, vx: R(6 * s), vy: 2 + Math.random() * 6 * s, vz: R(6 * s), g: 9, s0: 0.12 * s, s1: 0.05, life: 0.6 + Math.random() * 0.7, r: 3, gr: 1.6, b: 0.5, seed: -1 });
    // wreckage thrown clear, each piece trailing smoke; a ring of dust along the ground
    if (s > 0.6) for (let i = 0; i < 5 + s * 2; i++) this.bits.push({ x, y, z, vx: R(4.5 * s), vy: 3 + Math.random() * 4.5 * s, vz: R(4.5 * s), t: 0, water });
    for (let i = 0; i < 20 * Math.min(2, s); i++) { const a = Math.random() * 6.283, v = s * (4 + Math.random() * 2); this.smokes.add({ x, y: Math.max(0.15, y - 0.3), z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 0.2, drag: 3.2, s0: 0.4 * s, s1: 1.6 * s, life: 1.1, r: water ? 0.9 : 0.55, gr: water ? 0.95 : 0.48, b: water ? 1 : 0.38, a: 0.3 }); }
    for (let i = 0; i < 14 * Math.min(3, s); i++) this.smoke(x + R(s * 0.5), y + 0.2, z + R(s * 0.5), { vx: R(1.2 * s), vz: R(1.2 * s), vy: 0.6 + Math.random() * 1.6 * s, drag: 1.3, s0: 0.8 * s, s1: 3 * s, life: 1.6 + Math.random() * 2.4, r: water ? 0.8 : 0.13, gr: water ? 0.88 : 0.12, b: water ? 0.92 : 0.12, a: 0.62, t: -0.08 });
    this.light.position.set(x, y + 1.5 * s, z); this.light.intensity = 260 * s; this.shake = Math.max(this.shake, 0.22 * s);
  }
  /** Something that goes on for a while: f(age, dt) is called every frame until `life` runs out. */
  show(life, f) { this.shows.push({ t: 0, life, f }); }
  /** A fire left burning, with a tall column of smoke. */
  blaze(x, y, z, s = 1, life = 14) {
    this.show(life, (t, dt) => { const k = 1 - t / life; if (Math.random() < dt * 14) this.smoke(x + R(0.5 * s), y + 0.4, z + R(0.5 * s), { r: 0.07, gr: 0.065, b: 0.063, a: 0.6 * k + 0.1, s0: 0.6 * s, s1: 3.6 * s, vy: 1.7, vx: 0.5, life: 5.5 }); if (Math.random() < dt * 26 * k) this.fires.add({ x: x + R(0.6 * s), y: y + 0.2, z: z + R(0.6 * s), vy: 1.6, s0: 0.95 * s, s1: 0.2, life: 0.55, r: 2.7, gr: 2.2, b: 1.7 }); });
  }
  /** One heavy bomb of a stick: a hard flash, earth thrown high, a ring of pressure. */
  heavy(x, y, z, s, water) {
    this.explode(x, y, z, s * 0.62, water); this.light.intensity = 90 * s; this.glare = Math.max(this.glare, 0.035 * s);
    for (let i = 0; i < 16; i++) { const a = Math.random() * 6.283, v = Math.random() * 1.8 * s; this.smokes.add({ x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 5 + Math.random() * 6 * s, g: 8, drag: 0.4, s0: 0.35 * s, s1: 1.5 * s, life: 1.5 + Math.random() * 0.7, r: water ? 0.85 : 0.2, gr: water ? 0.92 : 0.165, b: water ? 0.96 : 0.13, a: 0.75 }); }
  }
  /** The nuclear strike, start to finish: a flash that whites out the sky, a fireball climbing on a stalk of
   *  dust, a shock front racing over the land, and a cap that rolls and glows for a long while after. */
  apocalypse(x, y, z, water = false) {
    this.hear?.('nuke', x, z); this.glare = 7; this.shake = 0.9; this.light.position.set(x, y + 12, z); this.light.distance = 260; this.light.intensity = 26000; this.burn(x, z, 17, 1); this.burn(x, z, 11, 1);
    this.rings.push({ x, y, z, t: 0, s: 26 }); setTimeout(() => this.rings.push({ x, y, z, t: 0, s: 15 }), 420); setTimeout(() => { this.shake = 2.1; }, 650);
    const rnd = Math.random, tan = water ? [0.78, 0.84, 0.88] : [0.36, 0.29, 0.22], C = (r, a) => ({ r: r[0], gr: r[1], b: r[2], a }), rise = (t) => 30 * (1 - Math.exp(-t * 0.42));
    // the cloud itself is one volume (plume.js); here is only its light on the land
    this.plumes.push({ x, y: Math.max(0, y - 0.6), z, t: 0, water });
    this.show(5, (t, dt) => { const k = 1 - t / 5; if (t < 0.5) this.fires.add({ x, y: y + 5, z, s0: 26, s1: 30, life: 0.12, r: 150 * dt, gr: 125 * dt, b: 90 * dt, seed: -1 }); this.light.intensity = Math.max(this.light.intensity, 3800 * k * k); this.light.position.y = y + 5 + rise(t); });
    // the shock front: a wall of dust, fast at first, dragging loose ground up behind it
    this.show(2.6, (t, dt) => { const rad = 46 * (1 - Math.exp(-t * 1.25)), k = 1 - t / 2.6; for (let i = 0; i < dt * 420; i++) { const a = rnd() * 6.283, v = 16 * k; this.smokes.add({ x: x + Math.cos(a) * rad, y: 0.6 + rnd() * 1.6, z: z + Math.sin(a) * rad, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 1.4 + rnd() * 1.6, drag: 1.5, s0: 1.1, s1: 4.4 + rnd() * 2.5, life: 1.5 + rnd() * 1.5, ...C(tan.map((q) => q * 1.35), 0.3 * k + 0.05) }); } });
    if (water) return;
    // everything for a sector round is alight, and embers come down
    this.show(26, (t, dt) => { if (t < 1) return; const k = 1 - t / 26; for (let i = 0; i < dt * 60 * k; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 15, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, Y = this.ground?.(X, Z) ?? 0.5; this.fires.add({ x: X, y: Y + 0.3, z: Z, vy: 1.5, s0: 1.2, s1: 0.25, life: 0.8, r: 2.6, gr: 2, b: 1.5 }); if (rnd() < 0.45) this.smoke(X, Y + 0.8, Z, { r: 0.08, gr: 0.075, b: 0.07, a: 0.5, s0: 0.9, s1: 4.4, vy: 1.7, life: 5 }); if (rnd() < 0.5) this.fires.add({ x: x + R(22), y: 14 + rnd() * 12, z: z + R(22), vx: R(1), vy: -1.8, vz: R(1), s0: 0.16, s1: 0.06, life: 5, r: 3, gr: 1.3, b: 0.3, seed: -1 }); } });
  }
  update(dt, h) {
    for (const p of this.plumes) p.t += dt; if (this.plumes.length) this.plumes = this.plumes.filter((p) => p.t < 26).slice(-3);
    this.shows = this.shows.filter((q) => { q.f(q.t, dt); return (q.t += dt) < q.life; }); this.glare *= Math.exp(-dt * (this.glare > 2 ? 2.6 : 5));
    for (const q of uniforms.uScar.value) if (q.w > 0) q.w = Math.max(0, q.w - dt * 0.012);
    this.rings = this.rings.filter((q) => (q.t += dt) < 0.7 + q.s * 0.09);
    this.bits = this.bits.filter((b) => { b.t += dt; b.vy -= 11 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (Math.random() < dt * 45) { this.smokes.add({ x: b.x, y: b.y, z: b.z, s0: 0.14, s1: 0.55, life: 0.8, r: b.water ? 0.8 : 0.16, gr: b.water ? 0.85 : 0.15, b: b.water ? 0.9 : 0.15, a: 0.5 }); if (!b.water) this.fires.add({ x: b.x, y: b.y, z: b.z, s0: 0.3, s1: 0.1, life: 0.16, r: 2.5, gr: 2, b: 1.5 }); } return b.t < 1.6 && b.y > 0; });
    this.smokes.update(dt, h); this.fires.update(dt, h); this.light.intensity *= Math.exp(-7 * dt); if (this.light.intensity < 1) this.light.distance = 60; this.shake *= Math.exp(-4 * dt);
    const P = this.tg.attributes.position.array, C = this.tg.attributes.color.array; let n = 0;
    this.tr = this.tr.filter((t) => { t.t += dt; if (t.t < 0) return true; if (t.t > t.life) return false; if (n >= 600) return true; const f = t.t / t.life, g = Math.min(1, f + 0.16); for (let k = 0; k < 3; k++) { P[n * 6 + k] = t.a[k] + (t.b[k] - t.a[k]) * f; P[n * 6 + 3 + k] = t.a[k] + (t.b[k] - t.a[k]) * g; C[n * 6 + k] = t.tone[k] * 0.4; C[n * 6 + 3 + k] = t.tone[k] * 3.5; } n++; return true; });
    this.tg.setDrawRange(0, n * 2); this.tg.attributes.position.needsUpdate = true; this.tg.attributes.color.needsUpdate = true;
  }
}
