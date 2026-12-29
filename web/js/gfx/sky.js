// The hours of the day: where the sun or moon stands, and the colour of everything it lights.
import * as THREE from 'three';
import { PALETTES, uniforms } from './shared.js';
const C = (h) => new THREE.Color(h);
// hour, light colour (null: the planet's own sun), strength, sky, fill, sky light, cloud, night, height of the sun
const KEYS = [
  [0.00, C('#ff9d63'), 2.6, [1, 0.78, 0.7], 0.6, 0.62, [1, 0.8, 0.74], 0.35, 0.2],
  [0.07, C('#ffcf9c'), 2.9, [1, 0.9, 0.86], 0.6, 0.55, [1, 0.91, 0.85], 0, 0.36],
  [0.20, null, 3.7, [1, 1, 1], 0.62, 0.62, [1, 1, 1], 0, 0.66],
  [0.50, null, 3.7, [1, 1, 1], 0.62, 0.62, [1, 1, 1], 0, 0.68],
  [0.63, C('#ffc27c'), 4.2, [1, 0.9, 0.82], 0.62, 0.62, [1, 0.88, 0.78], 0.04, 0.36],
  [0.72, C('#ff8646'), 4, [1, 0.74, 0.7], 0.65, 0.66, [1, 0.74, 0.68], 0.5, 0.2],
  [0.765, C('#ff6a40'), 0, [0.36, 0.3, 0.46], 0.34, 0.28, [0.4, 0.36, 0.5], 0.9, 0.13],
  [0.80, C('#a9c1ff'), 0.95, [0.13, 0.19, 0.34], 0.34, 0.2, [0.15, 0.2, 0.32], 1, 0.6],
  [0.93, C('#a9c1ff'), 0.95, [0.13, 0.19, 0.34], 0.34, 0.2, [0.15, 0.2, 0.32], 1, 0.6],
  [0.97, C('#c9a9d8'), 0, [0.36, 0.3, 0.44], 0.34, 0.28, [0.38, 0.33, 0.46], 0.85, 0.3],
  [1.00, C('#ff9d63'), 2.6, [1, 0.78, 0.7], 0.6, 0.62, [1, 0.8, 0.74], 0.35, 0.2],
];
export const HOURS = { day: 0.3, sunset: 0.695, night: 0.86 };
const DAY = 540;                               // seconds from one dawn to the next

export class Sky {
  constructor(renderer, world) {
    this.base = PALETTES[world]; this.pal = { ...this.base }; for (const k of ['sky', 'sun', 'cloud', 'cloudDark']) this.pal[k] = this.base[k].clone();
    this.t = 0.16; this.mode = 'hours'; this.light = C('#fff'); this.k = 1; this.baked = -1; this.storm = 0; this.pm = new THREE.PMREMGenerator(renderer); this.sc = new THREE.Scene(); const { sky, sun } = this.pal;
    this.mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { a: { value: sky }, s: { value: sun }, g: { value: this.base.dry }, d: uniforms.uSun, l: uniforms.uLit }, vertexShader: 'varying vec3 v; void main(){ v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 v; uniform vec3 a,s,g,d,l; void main(){ vec3 n=normalize(v); float y=n.y; vec3 c=mix(a*1.5+s*.25,a*vec3(.42,.55,.78),pow(max(y,0.),.5)); c+=.45*l*smoothstep(.1,.5,sin(n.x*5.+n.z*3.)*sin(n.z*6.-n.x*2.))*smoothstep(.05,.3,y); c=mix(g*.42*l,c,smoothstep(-.06,.05,y)); float k=max(dot(n,d),0.); c+=s*(pow(k,40.)*4.+pow(k,6.)*.5); gl_FragColor=vec4(c,1.); }' });
    this.sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), this.mat));
  }
  step(dt, { sun, hemi, scene, renderer }) {
    if (this.mode === 'hours') this.t = (this.t + dt / DAY) % 1; else this.t = HOURS[this.mode] ?? 0.3;
    let i = 0; while (KEYS[i + 1][0] < this.t) i++; const a = KEYS[i], b = KEYS[i + 1], f = (this.t - a[0]) / (b[0] - a[0]), L = (n) => a[n] + (b[n] - a[n]) * f, V = (n) => [0, 1, 2].map((q) => a[n][q] + (b[n][q] - a[n][q]) * f), P = this.pal, B = this.base, gloom = 1 - 0.62 * this.storm;
    this.light.copy(a[1] || B.sun).lerp(b[1] || B.sun, f); const s = L(2) * gloom, sky = V(3), cl = V(6), night = L(7), moon = this.t > 0.765 && this.t < 0.97, k = moon ? 2.2 : 2.95 - (this.t < 0.766 ? this.t : 0) / 0.766 * 2.4;
    const h = L(8), r = Math.sqrt(1 - h * h); uniforms.uSun.value.set(Math.cos(k) * r, h, Math.max(0.12, Math.sin(k)) * r).normalize();
    P.sun.copy(this.light).multiplyScalar(s / 3.7); const grey = 1 - 0.35 * this.storm; for (const n of ['sky', 'cloud', 'cloudDark']) { const m = n === 'sky' ? sky : cl; P[n].setRGB(B[n].r * m[0] * grey, B[n].g * m[1] * grey, B[n].b * m[2] * grey); }
    const lit = uniforms.uLit.value; for (const [c, q] of [['r', 0], ['g', 1], ['b', 2]]) lit[c] = 0.62 * P.sun[c] / B.sun[c] + 0.38 * cl[q] * grey; uniforms.uNight.value = night;
    uniforms.uCloudDark.value.copy(P.cloudDark).lerp(P.cloud, 0.55).multiplyScalar(0.8); scene.background.copy(P.sky).multiplyScalar(0.55);
    sun.color.copy(this.light); sun.intensity = s; hemi.color.copy(P.sky); hemi.intensity = L(4); scene.environmentIntensity = L(5) * (night > 0.8 ? 1.5 : 1); renderer.toneMappingExposure = 1.2 + 0.5 * night;
    // the light of the whole sky is redrawn as the hour moves on
    const mark = this.t + this.storm * 0.1; if (Math.abs(mark - this.baked) > 0.006 || !this.rt) { this.baked = mark; const old = this.rt; this.rt = this.pm.fromScene(this.sc, 0, 0.1, 50, { size: 128 }); scene.environment = this.rt.texture; old?.dispose(); }
  }
  dispose() { this.rt?.dispose(); this.pm.dispose(); this.mat.dispose(); }
}
