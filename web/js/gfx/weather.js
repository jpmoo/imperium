// Rain, snow and blown dust: a box of drops that wraps around the camera, moved entirely on the graphics card.
import * as THREE from 'three';
import { uniforms } from './shared.js';
import { noise2 } from '../engine/rng.js';
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

export class Weather {
  constructor(scene, world, seed) {
    this.world = world; this.seed = seed % 997; this.rain = this.fall = 0; this.flash = 0; const n = 5200, P = [], E = []; let q = 11; const R = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) { const p = [R(), R(), R()]; P.push(...p, ...p); E.push(0, 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aEnd', new THREE.Float32BufferAttribute(E, 1));
    const wet = world === 'temperate' || world === 'ocean', u = (this.u = { uTime: uniforms.uTime, uLit: uniforms.uLit, uAt: { value: new THREE.Vector3() }, uBox: { value: 30 }, uA: { value: 0 }, uH: { value: 800 }, uTone: { value: new THREE.Color(world === 'arid' ? '#d9b98c' : '#eef3f8') } });
    const place = (v) => `attribute float aEnd; varying float vA; uniform float uTime,uBox,uH; uniform vec3 uAt; void main(){ vec3 B=vec3(uBox,uBox*.7,uBox), v=${v}; vec3 p=mod(position*B+v*uTime-uAt,B)-B*.5+uAt; p.y+=B.y*.3;`;
    this.obj = wet ? new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u, vertexShader: `${place('vec3(3.,-30.,1.4)')} p-=normalize(v)*aEnd*uBox*.022; vA=(1.-aEnd)*.8; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: 'varying float vA; uniform vec3 uLit; uniform float uA; void main(){ gl_FragColor=vec4(vec3(.72,.78,.85)*uLit,vA*uA*.42); }' }))
      : new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u, vertexShader: `${place(world === 'ice' ? 'vec3(1.1,-1.9,.5)' : 'vec3(9.,-.25,2.)')} p.x+=sin(uTime*.9+position.x*40.)*.35; p.z+=cos(uTime*.7+position.z*40.)*.35; vec4 m=viewMatrix*vec4(p,1.); vA=smoothstep(.3,2.,-m.z)*(1.-aEnd); gl_Position=projectionMatrix*m; gl_PointSize=clamp(${world === 'ice' ? '.055' : '.035'}*(.6+position.y*.8)*uH*projectionMatrix[1][1]*.5/max(.1,-m.z),1.,9.); }`, fragmentShader: 'varying float vA; uniform vec3 uLit,uTone; uniform float uA; void main(){ float d=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(uTone*uLit,vA*uA*smoothstep(1.,.3,d)*.8); }' }));
    this.wetWorld = wet; this.obj.frustumCulled = false; this.obj.renderOrder = 5; this.obj.visible = false; scene.add(this.obj);
  }
  /** Returns how overcast it is, 0 to 1. */
  step(dt, time, cam, h) {
    const n = noise2(time / 75, this.seed * 0.37 + 5, 17) * 0.75 + noise2(time / 24, this.seed, 19) * 0.25, early = ss(50, 80, time);
    const want = this.force ?? (this.world === 'ice' ? 0.35 + 0.65 * ss(0.35, 0.7, n) : this.world === 'arid' ? 0.2 + 0.8 * ss(0.5, 0.72, n) : early * ss(this.world === 'ocean' ? 0.57 : 0.62, 0.76, n)); this.rain += (want - this.rain) * Math.min(1, dt * 0.25);
    const wet = this.wetWorld ? this.rain : 0; uniforms.uWet.value += ((wet > 0.1 ? Math.min(1, wet * 1.5) : 0) - uniforms.uWet.value) * Math.min(1, dt * (wet > 0.1 ? 0.35 : 0.05));
    const near = 1 - ss(70, 150, cam.dist), a = this.rain * near; this.obj.visible = a > 0.02; this.u.uA.value = a; this.u.uH.value = h; this.u.uBox.value = Math.max(16, Math.min(95, cam.dist * 1.25)); this.u.uAt.value.set(cam.x, Math.min(20, cam.dist * 0.22), cam.z);
    if (wet > 0.65 && Math.random() < dt * 0.045) { this.flash = 1; this.struck = true; } this.flash *= Math.exp(-dt * 6); return this.world === 'ice' ? ss(0.4, 1, this.rain) * 0.8 : wet;
  }
}
