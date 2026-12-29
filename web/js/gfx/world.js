// The ground, the sea and what grows. Built from the sector map: every land sector's centre
// is dry and every ocean sector's centre is wet, with a natural coast drawn between them.
import * as THREE from 'three';
import { fbm, noise2, hash2 } from '../engine/rng.js';
import { woodiness, THICKET } from '../engine/terrain.js';
import { S, PALETTES, uniforms, fogged, FOG_GLSL } from './shared.js';
import { TREES, leafTexture, bladeGeometry } from './models.js';

const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// The colour of open ground, worked out the same way for the soil and for the grass growing on it.
const GROUND_GLSL = /* glsl */`
uniform vec3 cA,cB,cDry; uniform sampler2D uHeight, uRoad;
#ifdef FOGV
#define TX(u) textureLod(uNoise,u,0.)
#else
#define TX(u) texture2D(uNoise,u)
#endif
#ifdef FOGV
#define RD(u) textureLod(uRoad,u,0.).r
#else
#define RD(u) texture2D(uRoad,u).r
#endif
vec3 meadow(vec2 p){
  vec4 n1=TX(p*.0061), n2=TX(p*.043+n1.xy*.1), n3=TX(p*.31);
  vec3 c=mix(cA,cB,smoothstep(.36,.66,n2.r*.6+n1.g*.4)); c=mix(c,cDry,smoothstep(.54,.72,n1.r*.65+n2.g*.35)*.75);
  c*=mix(vec3(.8,.9,.78),vec3(1.12,1.04,.92),smoothstep(.3,.7,n2.g*.5+n3.r*.5)); return c*(.84+.3*n3.g);
}
// a patchwork of fields: each plot is farmed whole or not at all
vec3 farmland(vec2 p, vec3 c, float D){
  if(textureLod(uHeight,p/uMap+.5,0.).b<.05) return c;
  float reg=floor(TX(p*.0009).r*5.)*.7+.4; mat2 m=mat2(cos(.4),sin(.4),-sin(.4),cos(.4)); vec2 q=m*(p+(TX(p*.0045).rg-.5)*13.)/vec2(4.2,2.7); q.x+=.5*mod(floor(q.y),2.); vec2 id=floor(q), f=fract(q);
  vec2 mid=id+.5; mid.x-=.5*mod(id.y,2.); if(textureLod(uHeight,((mid*vec2(4.2,2.7))*m-(TX(p*.0045).rg-.5)*13.)/uMap+.5,0.).b<.5) return c;
  float r=fract(sin(dot(id,vec2(41.3,289.1)))*43758.5), r2=fract(r*57.3);
  vec3 crop=r<.24?vec3(.44,.31,.08):r<.46?vec3(.085,.155,.03):r<.66?vec3(.2,.225,.05):r<.84?vec3(.15,.088,.048):vec3(.13,.21,.045); crop*=.86+.3*r2; crop=mix(crop,vec3(dot(crop,vec3(.33))),.3);
  float row=r2<.5?(m*p).x:(m*p).y, rows=sin(row*(r<.24||r>.84?13.:20.))*exp(-D/75.); crop*=1.+rows*.24; crop*=.8+.4*TX(p*.31).g;
  vec2 e=min(f,1.-f)*vec2(4.2,2.7); float edge=min(e.x,e.y)+(TX(p*.6).g-.5)*.16; crop=mix(cA*.42,crop,smoothstep(.08,.2,edge));
  return c.r<0.?crop:mix(c,crop,.92);
}`;

export class World {
  constructor(g, scene, grass = 60000, pal = PALETTES[g.world]) {
    this.grassMax = grass;
    this.g = g; this.group = new THREE.Group(); scene.add(this.group);
    this.pal = pal; this.W = g.w * S; this.H = g.h * S;
    this.buildHeights(); this.buildRoads(); this.buildFarms(); this.buildTerrain(); this.buildWater(); this.buildTrees(); this.buildGrass();
  }
  X(x) { return (x + 0.5) * S - this.W / 2; }
  Z(y) { return (y + 0.5) * S - this.H / 2; }
  /** Trees on ground that has become wasteland are gone, shadows and all. */
  fell() {
    const { g } = this, n = g.dead.reduce((a, b) => a + b, 0); if (n === (this.felled || 0)) return; this.felled = n;
    for (const t of this.trees) for (const m of [t.hi, t.lo]) {
      const e = m.instanceMatrix.array; let hit = false;
      for (let i = 0; i < m.count; i++) { const o = i * 16, [x, y] = this.cellAt(e[o + 12], e[o + 14]); if (g.inside(x, y) && g.dead[g.cell(x, y)] && e[o + 5]) { for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[o + k] = 0; hit = true; } }
      if (hit) m.instanceMatrix.needsUpdate = true;
    }
  }
  cellAt(X, Z) { return [Math.floor((X + this.W / 2) / S), Math.floor((Z + this.H / 2) / S)]; }

  buildHeights() {
    const { g } = this, R = (this.res = g.w > 90 ? 7 : g.w > 70 ? 8 : 10), nx = (this.nx = g.w * R + 1), nz = (this.nz = g.h * R + 1), h = (this.hg = new Float32Array(nx * nz)), seed = g.seed % 9973;
    const land = (x, y) => (x < 0 || y < 0 || x >= g.w || y >= g.h ? 0 : g.land[y * g.w + x]);
    const inland = new Float32Array(g.w * g.h), town = new Float32Array(g.w * g.h).fill(9);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) n += land(x + a, y + b); inland[y * g.w + x] = land(x, y) ? n / 9 : 0; }
    const near = g.cities.map((c) => [c.x + 0.5, c.y + 0.5]);
    const at = (A, x, y) => (x < 0 || y < 0 || x >= g.w || y >= g.h ? 0 : A[y * g.w + x]);
    const mix4 = (A, cx, cy) => { const x = Math.floor(cx - 0.5), y = Math.floor(cy - 0.5), u = ss(0, 1, cx - 0.5 - x), v = ss(0, 1, cy - 0.5 - y); return (at(A, x, y) * (1 - u) + at(A, x + 1, y) * u) * (1 - v) + (at(A, x, y + 1) * (1 - u) + at(A, x + 1, y + 1) * u) * v; };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const cx = i / R, cy = j / R;
      const wx = cx + (fbm(cx * 1.3, cy * 1.3, seed + 5, 3) - 0.5) * 0.5, wy = cy + (fbm(cx * 1.3, cy * 1.3, seed + 8, 3) - 0.5) * 0.5;
      const f = mix4(g.land, wx, wy) - 0.5 + (fbm(cx * 2.6, cy * 2.6, seed, 2) - 0.5) * 0.18;
      let y;
      if (f > 0) {
        const inn = ss(0.45, 1, mix4(inland, wx, wy)), m = ss(0.56, 0.74, fbm(cx * 0.16, cy * 0.16, seed + 31, 3)) * inn;
        // ranges: each finer ridge grows only on the flanks of the last, so crests branch into spurs
        let ridge = 0; if (m > 0) { const ax = cx + (fbm(cx * 0.5, cy * 0.5, seed + 71, 3) - 0.5) * 1.6, ay = cy + (fbm(cx * 0.5, cy * 0.5, seed + 73, 3) - 0.5) * 1.6; let a = 0.55, w = 1, q = 0.55; for (let o = 0; o < 5; o++) { let v = 1 - Math.abs(2 * noise2(ax * q, ay * q, seed + 77 + o) - 1); v *= v; ridge += v * a * w; w = Math.min(1, v * 1.7); a *= 0.52; q *= 2.07; } }
        y = 0.25 + ss(0, 0.4, f) * 0.65 + ss(0.1, 0.5, f) * (fbm(cx * 0.8, cy * 0.8, seed + 50, 4) * 1.5 - 0.3) + m * (1.3 + Math.pow(ridge, 1.25) * 9.5 + fbm(cx * 2, cy * 2, seed + 60, 3) * 0.7);
        y = Math.max(0.12 + f * 0.6, y);
      } else y = 0.16 + f * 1.4 - ss(0, 0.5, -f) * 3.6;
      let d = 9; for (const c of near) { const q = Math.hypot(cx - c[0], cy - c[1]); if (q < d) d = q; }
      if (d < 0.9 && f > -0.35) y += (1.15 - y) * (1 - ss(0.5, 0.88, d));
      h[j * nx + i] = y;
    }
    this.erode(near, seed);
    // read by the sea (depth), the ground (towns, farmland) and the grass: height, sectors to the nearest town, farmland
    const half = new Uint16Array(nx * nz * 4), F = THREE.DataUtils.toHalfFloat, farms = g.world === 'temperate' || g.world === 'ocean'; this.farm = new Float32Array(nx * nz);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
      const cx = i / R, cy = j / R; let d = 4; for (const c of near) d = Math.min(d, Math.hypot(cx - c[0], cy - c[1]));
      const steep = Math.abs(h[k] - h[Math.min(nx * nz - 1, k + 1)]) + Math.abs(h[k] - h[Math.min(nx * nz - 1, k + nx)]);
      const f = farms ? (1 - ss(1.1, 2.1, d + (fbm(cx * 0.9, cy * 0.9, seed + 140, 2) - 0.5) * 2.2)) * ss(0.7, 0.95, h[k]) * (1 - ss(2.2, 3, h[k])) * (1 - ss(0.22, 0.5, steep)) * (1 - ss(0.2, 0.55, mix4(g.wood, cx, cy))) : 0;
      this.farm[k] = f; half[k * 4] = F(h[k]); half[k * 4 + 1] = F(d); half[k * 4 + 2] = F(f); half[k * 4 + 3] = F(1);
    }
    const t = new THREE.DataTexture(half, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; uniforms.uHeight.value = t;
  }
  /** Rain: each drop runs downhill, cutting where it is fast and dropping its load where it slows. */
  erode(near, seed) {
    const { nx, nz, hg: h, res: R } = this, h0 = h.slice(), n = Math.min(90000, nx * nz * 0.3) | 0, lock = new Float32Array(nx * nz); for (const [a, b] of near) { const r = Math.ceil(R * 1.05), ci = Math.round(a * R), cj = Math.round(b * R); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const x = ci + i, y = cj + j; if (x >= 0 && y >= 0 && x < nx && y < nz) lock[y * nx + x] = 1; } }
    for (let d = 0; d < n; d++) {
      let x = 1 + hash2(d, 1, seed) * (nx - 3), y = 1 + hash2(d, 2, seed) * (nz - 3); if (h[(y | 0) * nx + (x | 0)] < 1.4) continue; let dx = 0, dy = 0, v = 1, w = 1, s = 0;
      for (let t = 0; t < 34; t++) {
        const i = x | 0, j = y | 0, u = x - i, q = y - j, k = j * nx + i, a = h[k], b = h[k + 1], c = h[k + nx], e = h[k + nx + 1], gx = (b - a) * (1 - q) + (e - c) * q, gy = (c - a) * (1 - u) + (e - b) * u, H0 = (a * (1 - u) + b * u) * (1 - q) + (c * (1 - u) + e * u) * q;
        dx = dx * 0.25 - gx * 0.75; dy = dy * 0.25 - gy * 0.75; const l = Math.hypot(dx, dy); if (l < 1e-5) break; dx /= l; dy /= l; x += dx; y += dy; if (x < 1 || y < 1 || x > nx - 3 || y > nz - 3) break;
        const I = x | 0, J = y | 0, U = x - I, Q = y - J, K = J * nx + I, H1 = (h[K] * (1 - U) + h[K + 1] * U) * (1 - Q) + (h[K + nx] * (1 - U) + h[K + nx + 1] * U) * Q, dh = H1 - H0, cap = Math.max(-dh, 0.012) * v * w * 3.4; if (H1 < 0.7) break;
        let m; if (s > cap || dh > 0) { m = dh > 0 ? Math.min(dh, s) : (s - cap) * 0.3; s -= m; } else { m = -Math.min((cap - s) * 0.32, -dh * 0.6); s -= m; }
        for (const [o, f] of [[0, (1 - u) * (1 - q)], [1, u * (1 - q)], [nx, (1 - u) * q], [nx + 1, u * q]]) if (!lock[k + o]) h[k + o] = Math.max(0.62, h[k + o] + m * f);
        v = Math.sqrt(Math.max(0.05, v * v - dh * 3)); w *= 0.965;
      }
    }
    for (let k = 0; k < h.length; k++) if (h0[k] < 0.75) h[k] = h0[k];
  }
  /** Height of the ground under a world position. */
  height(X, Z) {
    const f = this.ground(X, Z); if (f > 0.12) return f; const [x, y] = this.cellAt(X, Z); return this.g.inside(x, y) && this.g.ice[y * this.g.w + x] ? 0.12 : f;      // on pack ice, the ice
  }
  ground(X, Z) {
    const u = Math.min(this.nx - 1.001, Math.max(0, (X + this.W / 2) / S * this.res)), v = Math.min(this.nz - 1.001, Math.max(0, (Z + this.H / 2) / S * this.res));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * this.nx + i, h = this.hg;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + this.nx] * (1 - a) + h[k + this.nx + 1] * a) * b;
  }

  buildTerrain() {
    const { g, res: R, nx, nz, hg, pal } = this, CH = 10;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0.7 });
    mat.userData.uniforms = this.groundU = { cA: { value: pal.a }, cB: { value: pal.b }, cDry: { value: pal.dry }, cSoil: { value: pal.soil }, cRock: { value: pal.rock }, cSand: { value: pal.sand }, cSnow: { value: pal.snow }, uSnow: { value: pal.snowLine } };
    fogged(mat, {
      // hills only rise once they are explored, so nothing shows through the cloud
      vertPars: 'varying vec3 vNW;', vert: 'vNW=normal; transformed.y*=mix(.05,1.,fogAt((modelMatrix*vec4(position,1.)).xz).x);',
      fragPars: `varying vec3 vNW; uniform vec3 cRock,cSand,cSnow,cSoil; uniform float uSnow; uniform vec4 uScar[16]; float gRock,gWetS; vec3 gBump;\n${GROUND_GLSL}`,
      frag: /* glsl */`
        vec4 n2=texture2D(uNoise,vW.xz*.043), n3=texture2D(uNoise,vW.xz*.31);
        vec3 NW=normalize(vNW); float up=NW.y, h=vW.y, D=length(vViewPosition), town=texture2D(uHeight,vW.xz/uMap+.5).g; vec2 p=vW.xz;
        // the relief sheet at two scales and angles, so no pattern repeats; each material gives its height, and its slope from two more looks
        vec2 pa=p*.115, pb=mat2(.8,.6,-.6,.8)*p*.041; float bl=smoothstep(.35,.65,n2.g), e=max(.012,D*.0011); vec4 da=texture2D(uDet,pa), db=texture2D(uDet,pb), de=mix(da,db,bl*.6);
        vec4 gx=(mix(texture2D(uDet,pa+vec2(e,0.)*.115),texture2D(uDet,pb+mat2(.8,.6,-.6,.8)*vec2(e,0.)*.041),bl*.6)-de)/e, gz=(mix(texture2D(uDet,pa+vec2(0.,e)*.115),texture2D(uDet,pb+mat2(.8,.6,-.6,.8)*vec2(0.,e)*.041),bl*.6)-de)/e;
        // turf, thinning to bare soil in patches
        vec3 soil=cSoil*(.55+.95*de.g), c=meadow(p); float bare=smoothstep(.6,.72,n2.r*.55+n3.g*.45+(de.g-de.a)*.12); c=mix(c*(.5+1.05*de.a+.25*de.g),soil,bare*.75);
        vec3 f=farmland(p,vec3(-1.),D); float farm=step(0.,f.r); c=mix(c,f*(.62+.75*mix(de.g,de.a,.5)),farm); float mG=1.-max(bare*.75,farm*.6);
        c=mix(c,mix(cDry,cSoil,.5)*(.55+.9*de.g),(1.-smoothstep(.5,.8,town+(n3.r-.5)*.3+(n2.g-.5)*.25))*.9);
        // roads between towns: packed earth, two wheel ruts and a grassy crown
        float rd=RD(p/uMap+.5)+(n3.g-.5)*.16, road=smoothstep(.5,.68,rd); c=mix(c,mix(cSoil,cDry,.65)*(.62+.6*de.g)*(1.-.28*smoothstep(.7,.78,rd)*(1.-smoothstep(.86,.94,rd))),road*.93); mG*=1.-road;
        // rock, looked at from the side it faces, in dipping beds
        vec3 w=pow(abs(NW),vec3(4.)); w/=w.x+w.y+w.z; vec2 sx=vW.zy*.09, sz=vW.xy*.09, sy=p*.09; float q=e*.09; vec3 rg=vec3(0.); float r0=0., r1=0.;
        gRock=clamp(smoothstep(.88,.74,up+(n3.r-.5)*.16+(n2.g-.5)*.12)+smoothstep(4.8,6.6,h+n2.g*2.),0.,1.);
        { float a=texture2D(uDet,sx).r, b=texture2D(uDet,sz).r, d=texture2D(uDet,sy).r; r0=a*w.x+b*w.z+d*w.y; r1=texture2D(uDet,sx*3.7).r*w.x+texture2D(uDet,sz*3.7).r*w.z+texture2D(uDet,sy*3.7).r*w.y;
          rg=vec3(0.,texture2D(uDet,sx+vec2(0.,q)).r-a,texture2D(uDet,sx+vec2(q,0.)).r-a)*w.x+vec3(texture2D(uDet,sz+vec2(q,0.)).r-b,texture2D(uDet,sz+vec2(0.,q)).r-b,0.)*w.z+vec3(texture2D(uDet,sy+vec2(q,0.)).r-d,0.,texture2D(uDet,sy+vec2(0.,q)).r-d)*w.y; rg/=e; }
        float bed=h*1.1+r0*1.3+n2.r*2.6+dot(p,vec2(.05,.03)), strata=smoothstep(.05,.5,abs(fract(bed)-.5)*2.);
        vec3 rk=cRock*(.3+1.25*r0)*(.7+.6*r1)*mix(.78,1.08,strata)*mix(vec3(.94,.98,1.04),vec3(1.12,.98,.84),smoothstep(.35,.65,n2.r)); rk=mix(rk,meadow(p)*(.4+.7*de.a),smoothstep(.55,.75,up)*smoothstep(.4,.6,1.-r0+(n3.g-.5)*.5)*.6*step(h,5.));
        // rock and turf meet along the rock's own relief
        gRock=smoothstep(.32,.62,gRock+(r0-.45)*.5*step(.02,gRock)*step(gRock,.98)); c=mix(c,rk,gRock);
        float shore=smoothstep(.36,.6,h+(n3.r-.5)*.3+(de.g-.4)*.12); vec3 sd=cSand*(.62+.62*de.b)*(.9+.2*n3.r); sd=mix(sd,cRock*(.5+.9*de.g),smoothstep(.62,.7,de.g)*smoothstep(.5,.65,n2.g)); c=mix(sd,c,shore);
        float damp=1.-smoothstep(.02,.24,h+(n3.g-.5)*.1); c*=mix(vec3(1.),vec3(.46,.48,.5),damp);
        float snow=smoothstep(uSnow-.5,uSnow+.6,h+n2.r*1.9-r0*1.6+.4)*smoothstep(.58,.76,up-(r0-.42)*.55); c=mix(c,cSnow*(.62+.1*de.b+.06*n2.r),snow); gRock*=1.-snow*.8; mG*=(1.-gRock)*shore*(1.-snow);
        gRock*=shore*(1.-snow); gBump=rg*gRock*.75+vec3(gx.a,0.,gz.a)*mG*.075+vec3(gx.g,0.,gz.g)*(1.-gRock)*(1.-mG)*shore*(1.-snow)*.07+vec3(gx.b,0.,gz.b)*max((1.-shore)*(1.-damp*.7),snow*.35)*.055;
        for(int i=0;i<16;i++){ vec4 q=uScar[i]; if(q.w<=0.) continue; float e=length(vW.xz-q.xy)/q.z+(n3.g-.5)*.7+(de.g-.4)*.4; c=mix(c,vec3(.03,.026,.023)*(.6+.9*de.g),(1.-smoothstep(.35,1.,e))*q.w); }
        // where a nuclear bomb fell: burnt to clinker, with a sickly glow left in the cracks
        float ash=smoothstep(.3,.62,texture2D(uFog,p/uMap+.5).b+(n3.g-.5)*.22+(n2.g-.5)*.2); if(ash>0.){ vec3 cl=mix(vec3(.035,.032,.03),vec3(.13,.12,.105),smoothstep(.3,.75,de.g*.6+n3.r*.5)); c=mix(c,cl,ash); float vein=smoothstep(.5,.3,de.r)*smoothstep(.5,.66,n2.g); c+=vec3(.1,.3,.05)*vein*ash*(.5+1.5*uNight); gRock*=1.-ash*.5; }
        gWetS=max(damp*.75,uWet*(.55+.45*smoothstep(.45,.6,n2.g))*(1.-snow)); c*=1.-.36*uWet*(1.-snow);
        diffuseColor.rgb=mix(c,c*.35,gridLine(vW.xz,0.)*.7);`,
      rough: 'roughnessFactor=mix(.96,.3,gWetS);',
      normal: 'normal=normalize(normal-(viewMatrix*vec4(gBump,0.)).xyz);',
    });
    const H = (i, j) => hg[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))], step = S / R;
    for (let cy = 0; cy < g.h; cy += CH) for (let cx = 0; cx < g.w; cx += CH) {
      const cw = Math.min(CH, g.w - cx) * R, ch = Math.min(CH, g.h - cy) * R; let top = -9;
      const pos = new Float32Array((cw + 1) * (ch + 1) * 3), nor = new Float32Array(pos.length), ix = new Uint32Array(cw * ch * 6);
      for (let j = 0, k = 0; j <= ch; j++) for (let i = 0; i <= cw; i++, k += 3) {
        const a = cx * R + i, b = cy * R + j, y = H(a, b); top = Math.max(top, y);
        pos[k] = a * step - this.W / 2; pos[k + 1] = y; pos[k + 2] = b * step - this.H / 2;
        const dx = (H(a - 1, b) - H(a + 1, b)) / (2 * step), dz = (H(a, b - 1) - H(a, b + 1)) / (2 * step), l = Math.hypot(dx, 1, dz);
        nor[k] = dx / l; nor[k + 1] = 1 / l; nor[k + 2] = dz / l;
      }
      if (top < -0.2) continue;               // open sea: the bed is never seen
      for (let j = 0, k = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const a = j * (cw + 1) + i, b = a + 1, c = a + cw + 1, d = c + 1; if ((i + j) & 1) { ix[k++] = a; ix[k++] = c; ix[k++] = b; ix[k++] = b; ix[k++] = c; ix[k++] = d; } else { ix[k++] = a; ix[k++] = c; ix[k++] = d; ix[k++] = a; ix[k++] = d; ix[k++] = b; } }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setIndex(new THREE.BufferAttribute(ix, 1));
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = true; this.group.add(m);
    }
  }

  buildWater() {
    const { pal } = this;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: true,
      uniforms: { ...uniforms, cDeep: { value: pal.deep }, cShallow: { value: pal.shallow }, cSky: { value: pal.sky }, cSun: { value: pal.sun } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */`
        ${FOG_GLSL} varying vec3 vW; uniform sampler2D uHeight; uniform vec3 cDeep,cShallow,cSky,cSun;
        uniform vec4 uShip[12]; uniform vec3 uHull[12]; uniform int uShips;
        vec2 rip(vec2 p,float s,vec2 v){ vec2 u=p*s+v*uTime; float e=.012; float a=texture2D(uNoise,u).g; return vec2(a-texture2D(uNoise,u+vec2(e,0.)).g,a-texture2D(uNoise,u+vec2(0.,e)).g); }
        vec3 skyAt(vec3 R){
          float y=clamp(R.y,0.,1.); vec3 c=mix(cSky*1.12+cSun*.1,cSky*vec3(.3,.4,.58),pow(y,.55)); vec2 q=R.xz/(R.y+.18);
          float n=textureLod(uNoise,q*.05+uTime*.0009,1.).r*.65+textureLod(uNoise,q*.17,1.).g*.35; return mix(c,vec3(.95,.95,.97)*.95,smoothstep(.44,.78,n)*.3*smoothstep(.05,.45,y));
        }
        void main(){
          vec3 V=cameraPosition-vW; float D=length(V); V/=D; vec2 p=vW.xz, uv=p/uMap+.5;
          float inside=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
          float h=mix(-4.,texture2D(uHeight,uv).r,inside), dep=max(0.,-h), calm=mix(.25,1.,smoothstep(.1,2.2,dep));
          // a swell of trains crossing at slight angles, each fading out before it can shimmer
          vec2 warp=(texture2D(uNoise,p*.011).rg-.5)*6., d=vec2(0.); float crest=0.; vec2 dir=normalize(vec2(.8,.6)); float len=11., amp=.095;
          for(int i=0;i<8;i++){ float k=6.2832/len, ph=dot(dir,p+warp*(.4+.1*float(i)))*k+uTime*sqrt(9.8*k)*.62, fade=exp(-D/(len*34.*clamp(V.y*2.6,.12,1.))), sn=sin(ph); float s=exp(sn-1.); 
            d+=dir*s*cos(ph)*amp*fade*2.1; crest+=s*amp*fade; float a=2.1+float(i)*1.7; dir=normalize(vec2(.8,.6)+.75*vec2(sin(a),cos(a*1.3))); len*=.68; amp*=.86; }
          float k=exp(-D/150.), far=exp(-D/900.);
          float gust=.35+1.3*smoothstep(.35,.65,texture2D(uNoise,p*.009+uTime*.0025).r);                // cat's paws: patches of ruffled water
          d=d*calm+rip(p,.013,vec2(.004,.0025))*.16+rip(p,.05,vec2(-.008,.011))*.12*far+(rip(p,.21,vec2(.03,-.021))*.3*k+rip(p,.8,vec2(-.05,.07))*.34*k*k)*gust;
          // hulls: foam along the waterline, a churned track and a spreading V astern
          float froth=0.; if(uShips>0){ for(int i=0;i<12;i++){ if(i>=uShips) break; vec4 q=uShip[i]; vec3 H=uHull[i]; vec2 r=p-q.xy; float L=H.x; if(dot(r,r)>L*L*30.) continue;
            vec2 a=vec2(r.x*q.w-r.y*q.z, r.x*q.z+r.y*q.w); float t=a.y/L, beam=H.y*sqrt(max(0.,1.-pow(clamp(t,0.,1.),2.2))), ed=abs(a.x)-beam;
            float ring=exp(-max(ed,0.)*(6.-2.4*H.z))*smoothstep(1.13,.86,abs(t)); froth+=ring*(.3+.75*H.z);
            float back=-(a.y+L*.7); if(H.z>.02&&back>0.){ float w=H.y*.6+back*.07, fall=exp(-back/(L*1.7)); froth+=H.z*fall*(smoothstep(w,w*.3,abs(a.x))*.75); }
            float bow=L*.95-a.y; if(H.z>.02&&bow>0.){ float arm=abs(abs(a.x)-bow*.3-.03); float vv=exp(-arm*arm*26./(1.+bow*.3))*exp(-bow/(L*1.1))*H.z; froth+=vv*.6; d+=vec2(q.w,-q.z)*sign(a.x)*vv*.3; } } }
          vec3 N=normalize(vec3(-d.x,1.,-d.y));
          float fr=.02+.75*pow(1.-max(dot(N,V),0.),5.);
          // light through the water: sand showing in the shallows, with caustics playing on it
          float cau=pow(1.-texture2D(uNoise,p*.12+d*.12+vec2(uTime*.012,0.)).b,3.)+pow(1.-texture2D(uNoise,p*.16-d*.1-vec2(0.,uTime*.014)).b,3.);
          vec3 body=mix(cShallow*(1.+cau*.5*exp(-dep*1.4)*k),cDeep*1.5,1.-exp(-dep*.75)); body*=.82+.42*texture2D(uNoise,p*.004+uTime*.0006).r;
          body*=.66+1.25*crest*calm*k+.28*(1.-k); body+=cShallow*pow(crest*calm*2.6,2.)*.3*k;
          float dif=.35+.65*smoothstep(uSun.y-.42,uSun.y+.33,dot(N,uSun)); body*=uLit;
          vec3 R=reflect(-V,N); R.y=abs(R.y);
          float rs=max(dot(R,uSun),0.), sp=pow(rs,420.)*5.+pow(rs,60.)*.28+pow(rs,9.)*.06;
          vec3 c=mix(body*dif,skyAt(R),fr)+cSun*sp;
          // surf: rings that roll in to the beach, broken up by noise
          float lace=1.-texture2D(uNoise,p*.23+d*.3+uTime*.004).b, fine=texture2D(uNoise,p*.9-uTime*.02).g;
          float n=texture2D(uNoise,p*.09+uTime*.004).g, ring=sin(dep*8.+uTime*1.05+n*8.);
          float foam=smoothstep(.8,.0,dep)*(smoothstep(.1,.95,ring)*.62+smoothstep(.24,.0,dep)*.8)*smoothstep(.42,.75,lace*.75+fine*.4);
          foam+=smoothstep(.2,.32,crest*calm+(fine-.5)*.1)*smoothstep(.5,.62,texture2D(uNoise,p*.017+uTime*.004).r)*smoothstep(.5,.85,lace*.6+fine*.45)*k*.6;   // whitecaps ride the crests
          foam+=clamp(froth,0.,1.3)*smoothstep(.3,.72,lace*.7+fine*.5+froth*.16);
          c=mix(c,vec3(.8,.84,.86)*(.5+.5*dif)*uLit,clamp(foam,0.,.95)); if(uLamps>0) c+=vec3(1.,.6,.27)*lamps(vW)*(.05+.5*fr+.25*foam);
          // pack ice: pale floes with dark water in the cracks, snow drifted over them
          float pack=0.; if(inside>.5){ vec4 n0=texture2D(uNoise,p*.035), n1=texture2D(uNoise,p*.13+.4); float m=texture2D(uFog,uv+(n0.rg-.5)*3.5/uMap).a; pack=smoothstep(.38,.5,m+(n1.r-.5)*.22);
            if(pack>0.){ float lead=smoothstep(.012,.05,abs(n0.r-.5))*mix(1.,smoothstep(.01,.05,abs(n1.r-.5)),.55), snow=smoothstep(.35,.7,texture2D(uNoise,p*.06+.2).g), rough=texture2D(uNoise,p*.5).r;
              vec2 e=vec2(texture2D(uNoise,p*.13+.4+vec2(.01,0.)).r,texture2D(uNoise,p*.13+.4+vec2(0.,.01)).r)-n1.r; float lit=.42+.75*max(0.,dot(normalize(vec3(-e.x*3.,1.,-e.y*3.)),uSun));
              vec3 floe=mix(vec3(.42,.58,.68),vec3(.8,.86,.91),snow*.7+rough*.3)*lit*uLit; pack*=lead; c=mix(c,floe,pack); } }
          c=mix(c,c*.4,gridLine(p,D)*.55*inside);
          float a=max(pack,mix(1.,clamp(.3+dep*1.25+fr+foam,0.,1.),inside));
          vec2 f=fogAt(p); a=mix(1.,a,f.x);
          gl_FragColor=vec4(fogTint(c,p),a);
        }`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), mat); m.renderOrder = 1; this.group.add(m);
  }

  farmAt(X, Z) { const i = Math.round((X + this.W / 2) / S * this.res), j = Math.round((Z + this.H / 2) / S * this.res); return this.farm[Math.min(this.nz - 1, j) * this.nx + Math.min(this.nx - 1, i)]; }

  // ---- country roads -------------------------------------------------------------------------
  buildRoads() {
    const { g } = this, k = (this.roadK = g.w > 90 ? 20 : 24), c = (this.roadC = document.createElement('canvas')); c.width = g.w * k; c.height = g.h * k; this.roads = []; this.roadKey = '';
    uniforms.uRoad.value?.dispose(); const t = (uniforms.uRoad.value = new THREE.CanvasTexture(c)); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  }
  /** Join the towns you know of, over ground you have seen. Purely for looks: roads change no rule. */
  layRoads(known, seen) {
    const { g } = this, ids = Object.keys(known); let n = 0; for (let i = 0; i < seen.length; i++) n += seen[i]; const key = `${ids.length}|${n / 120 | 0}`; if (key === this.roadKey) return; this.roadKey = key;
    const towns = ids.map((i) => g.cities[i]), at = new Map(towns.map((c) => [c.y * g.w + c.x, c])), all = new Set(g.cities.map((c) => c.y * g.w + c.x)), done = new Set(); this.roads = [];
    const cost = (x, y) => { const h = this.height(this.X(x), this.Z(y)); return h > 3 ? 9 : h > 1.9 ? 2.4 : 1; };
    for (const c of towns) {
      const D = new Map([[c.y * g.w + c.x, 0]]), P = new Map(), open = [[0, c.x, c.y]], shut = new Set(); let links = 0;
      while (open.length && links < 2) {
        let b = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[b][0]) b = i; const [d, x, y] = open.splice(b, 1)[0], q = y * g.w + x; if (shut.has(q)) continue; shut.add(q); if (d > 15) break;
        const t = at.get(q); if (t && t !== c) { links++; const id = [c.id, t.id].sort((a, b) => a - b).join(); if (!done.has(id)) { done.add(id); const path = []; for (let k = q; k !== undefined; k = P.get(k)) path.push(k); this.roads.push(this.curve(path)); } continue; }
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j, k = Y * g.w + X; if ((!i && !j) || !g.inside(X, Y) || !g.isLand(X, Y) || !seen[k] || (all.has(k) && !at.has(k)) || (i && j && (!g.isLand(x + i, y) || !g.isLand(x, y + j)))) continue; const e = d + Math.hypot(i, j) * cost(X, Y); if (e < (D.get(k) ?? 1e9)) { D.set(k, e); P.set(k, q); open.push([e, X, Y]); } }
      }
    }
    const c = this.roadC.getContext('2d'), k = this.roadK / S; c.clearRect(0, 0, this.roadC.width, this.roadC.height); c.fillStyle = '#000'; c.fillRect(0, 0, this.roadC.width, this.roadC.height); c.lineCap = c.lineJoin = 'round'; c.globalCompositeOperation = 'lighten';
    for (const [w, tone] of [[1.6, 40], [1.3, 85], [1.02, 140], [0.72, 200], [0.3, 250]]) { c.strokeStyle = `rgb(${tone},${tone},${tone})`; c.lineWidth = w * k; for (const r of this.roads) { c.beginPath(); r.forEach((p, i) => c[i ? 'lineTo' : 'moveTo']((p[0] + this.W / 2) * k, (p[1] + this.H / 2) * k)); c.stroke(); } }
    c.globalCompositeOperation = 'source-over'; uniforms.uRoad.value.needsUpdate = true;
  }
  curve(cells) {
    const { g } = this, P = cells.map((k, i) => { const x = k % g.w, y = Math.floor(k / g.w), end = i === 0 || i === cells.length - 1; return [this.X(x) + (end ? 0 : (hash2(x, y, 51) - 0.5) * 3.4), this.Z(y) + (end ? 1.42 : (hash2(x, y, 52) - 0.5) * 3.4)]; }), out = [];
    for (let i = 0; i < P.length - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; for (let s = 0; s < 9; s++) { const t = s / 9, f = (n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t); out.push([f(0), f(1)]); } } out.push(P[P.length - 1]); return out;
  }
  /** Farmsteads among the fields. */
  buildFarms() {
    const { g } = this, taken = new Set(g.cities.map((c) => c.y * g.w + c.x)); this.farms = [];
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const k = y * g.w + x; if (!g.land[k] || taken.has(k) || hash2(x, y, 61) > 0.5) continue; const a = hash2(x, y, 62) * 6.28, X = this.X(x) + Math.cos(a) * 3.7, Z = this.Z(y) + Math.sin(a) * 3.7; if (this.farmAt(X, Z) < 0.55) continue; const h = Math.min(this.height(X - 0.8, Z), this.height(X + 0.8, Z), this.height(X, Z - 0.8), this.height(X, Z + 0.8)); if (h < 0.7) continue; this.farms.push({ x: X, z: Z, y: h, k, yaw: hash2(x, y, 63) * 6.28, mill: hash2(x, y, 64) > 0.62 }); }
  }

  /** Two versions of every wood: leaves and needles close to, solid shapes from afar. */
  buildTrees() {
    const { g, pal } = this, CH = 6, seed = g.seed % 9973, kinds = TREES[g.world]; this.treeFade = { value: 420 };
    const hook = { vertPars: 'uniform float uTreeFade; uniform sampler2D uRoad;', fragPars: '',
      vert: `vec3 io=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz; transformed*=smoothstep(.7,1.,fogAt(io.xz).x)*(1.-smoothstep(uTreeFade*.7,uTreeFade,distance(cameraPosition,io)))*step(textureLod(uRoad,io.xz/uMap+.5,0.).r,.08)*step(textureLod(uFog,io.xz/uMap+.5,0.).b,.42);
             float sw=sin(uTime*1.3+io.x*.6+io.z)*.03+sin(uTime*3.1+position.x*7.+io.z)*.006; transformed.x+=sw*position.y*position.y; transformed.z+=sw*.5*position.y;` };
    const leaf = leafTexture(), base = { vertexColors: true, roughness: 0.85, envMapIntensity: 0.6 };
    // leaves are lit as part of the crown, whichever way each one faces, and let some sun through
    const near = fogged(new THREE.MeshStandardMaterial({ ...base, map: leaf, alphaTest: 0.33, alphaToCoverage: true, side: THREE.DoubleSide }), { ...hook, normal: 'normal=normalize(vNormal);' });
    const far = fogged(new THREE.MeshStandardMaterial(base), hook); near.userData.uniforms = far.userData.uniforms = { uTreeFade: this.treeFade };
    const isCity = new Set(g.cities.map((c) => c.y * g.w + c.x)), dummy = new THREE.Object3D(), col = new THREE.Color(), tones = pal.tree.map((t) => new THREE.Color(t));
    this.trees = [];
    for (let cy = 0; cy < g.h; cy += CH) for (let cx = 0; cx < g.w; cx += CH) {
      const list = kinds.map(() => []);
      for (let y = cy; y < Math.min(g.h, cy + CH); y++) for (let x = cx; x < Math.min(g.w, cx + CH); x++) {
        if (!g.land[y * g.w + x] || isCity.has(y * g.w + x)) continue;
        for (let n = 0; n < 54; n++) {
          const fx = hash2(x * 31 + n, y, seed + 1), fy = hash2(x, y * 31 + n, seed + 2), wx = x + fx, wy = y + fy;
          // forests stand where the rules say they do; elsewhere only the odd tree
          const deep = g.wood[y * g.w + x], wood = woodiness(wx, wy, g.seed), edge = THICKET[g.world];
          if (deep ? wood < edge - 0.12 : wood < edge - 0.02 || hash2(n, x * 3 + y, seed + 12) < 0.72) continue;
          if (Math.hypot(fx - 0.5, fy - 0.5) < 0.27 && hash2(n, x + y * 99, seed) < 0.9) continue;      // room for a column to stand
          const X = wx * S - this.W / 2, Z = wy * S - this.H / 2, h = this.height(X, Z); if (h < 0.5 || h > 5.2 || (this.farmAt(X, Z) > 0.3 && hash2(n, x - y * 7, seed + 8) < 0.93) || this.farms.some((q) => Math.abs(q.x - X) < 3 && Math.abs(q.z - Z) < 3)) continue;
          list[Math.floor(hash2(n, x * 7 + y * 13, seed + 4) * kinds.length)].push([X, h, Z, 0.62 + hash2(x + n, y - n, seed + 6) * 0.85]);
        }
      }
      list.forEach((L, k) => {
        if (!L.length) return; const T = kinds[k], hi = new THREE.InstancedMesh(T.near, T.solid ? far : near, L.length), lo = new THREE.InstancedMesh(T.far, far, L.length); hi.receiveShadow = lo.receiveShadow = true;
        L.forEach(([X, h, Z, s], i) => { dummy.position.set(X, h - 0.05, Z); dummy.rotation.set((hash2(i, k, 11) - 0.5) * 0.12, hash2(i, k, 3) * 6.3, (hash2(i, k, 12) - 0.5) * 0.12); dummy.scale.set(s, s * (0.85 + hash2(i, 5, k) * 0.4), s); dummy.updateMatrix(); hi.setMatrixAt(i, dummy.matrix); if (T.solid) col.copy(pal.rock).multiplyScalar(2.2 + hash2(i, k, 13) * 1.2); else if (g.world === 'ice') col.setScalar(0.85 + hash2(i, k, 13) * 0.35); else { col.copy(tones[Math.floor(hash2(i, k, 9) * 3)]).multiplyScalar(2.5 + hash2(i, k, 13) * 1.1); col.r *= 0.9 + hash2(i, k, 14) * 0.35; } hi.setColorAt(i, col); });
        lo.instanceMatrix = hi.instanceMatrix; lo.instanceColor = hi.instanceColor; hi.computeBoundingSphere(); lo.computeBoundingSphere(); this.group.add(hi, lo);
        this.trees.push({ hi, lo, x: (cx + CH / 2) * S - this.W / 2, z: (cy + CH / 2) * S - this.H / 2 });
      });
    }
  }

  // Grass is a fixed carpet of blades that wraps round as the camera moves, so nothing is
  // rebuilt: each blade finds its own ground, and thins out with distance.
  buildGrass() {
    const { g } = this;
    const N = this.grassMax, R = (this.grassR = { value: 30 }), mat = fogged(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.5 }), {
      vertPars: `attribute vec4 aSeat; uniform vec2 uAt; uniform float uR,uBloom; varying vec3 vBlade; varying float vTip; varying vec4 vPetal;\n${GROUND_GLSL}`,
      vert: /* glsl */`
        vec2 at=mod(aSeat.xy*uR*2.-uAt,uR*2.)-uR+uAt; vec4 hm=textureLod(uHeight,at/uMap+.5,0.); float r=length(at-uAt)/uR, tone=textureLod(uNoise,at*.043,0.).r;
        float keep=step(.62,hm.r)*step(hm.r,4.3)*smoothstep(.52,.72,hm.g)*(1.-step(.3,hm.b))*step(aSeat.w,(1.05-r)*1.25)*step(.3+aSeat.z*.25,textureLod(uNoise,at*.031,0.).g+.12)*step(textureLod(uRoad,at/uMap+.5,0.).r,.12)*step(textureLod(uFog,at/uMap+.5,0.).b,.3);
        float e=.6; vec2 gr=vec2(textureLod(uHeight,(at+vec2(e,0.))/uMap+.5,0.).r-hm.r,textureLod(uHeight,(at+vec2(0.,e))/uMap+.5,0.).r-hm.r)/e; keep*=1.-smoothstep(.55,.8,length(gr));
        float sz=(.5+aSeat.w*.45+tone*.75)*keep*smoothstep(1.,.75,r), an=aSeat.z*6.283; mat2 ro=mat2(cos(an),sin(an),-sin(an),cos(an));
        vec3 b=position*vec3(1.+r*1.6,1.,1.+r*1.6)*sz; b.xz=ro*b.xz; float y=position.y*4.;
        vec2 wind=vec2(textureLod(uNoise,at*.012-uTime*vec2(.021,.012),0.).r-.42,.0)*1.1+vec2(sin(uTime*2.6+at.x*1.3+at.y),cos(uTime*2.1+at.y*1.7))*.05; b.xz+=wind*y*y*.2*sz;
        transformed=vec3(at.x+b.x,hm.r-.03+b.y,at.y+b.z); vTip=y; vBlade=meadow(at)*mix(vec3(.82,.95,.72),vec3(1.4,1.25,.95),aSeat.z*aSeat.z); float fl=step(.965,fract(aSeat.w*91.7))*step(.52,textureLod(uNoise,at*.05+.3,0.).r)*uBloom; vPetal=vec4(mix(vec3(.82,.8,.7),mix(vec3(.75,.55,.06),vec3(.42,.16,.5),step(.5,fract(aSeat.z*13.))),step(.4,fract(aSeat.z*7.))),fl);`,
      fragPars: 'varying vec3 vBlade; varying float vTip; varying vec4 vPetal;', frag: 'diffuseColor.rgb=mix(vBlade*mix(.35,1.3,vTip),vPetal.rgb,vPetal.a*smoothstep(.72,.8,vTip));', normal: 'normal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);',
    });
    mat.userData.uniforms = { ...this.groundU, uBloom: { value: g.world === 'ice' ? 0 : g.world === 'arid' ? 0.3 : 1 }, uAt: (this.grassAt = { value: new THREE.Vector2() }), uR: R };
    const blade = bladeGeometry(), geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', blade.attributes.position); geo.setAttribute('normal', blade.attributes.normal);
    const seat = new Float32Array(N * 4); for (let i = 0; i < N; i++) { seat[i * 4] = hash2(i, 1, 3); seat[i * 4 + 1] = hash2(i, 2, 5); seat[i * 4 + 2] = hash2(i, 3, 7); seat[i * 4 + 3] = hash2(i, 4, 9); }
    geo.setAttribute('aSeat', new THREE.InstancedBufferAttribute(seat, 4)); geo.instanceCount = N;
    this.grass = new THREE.Mesh(geo, mat); this.grass.frustumCulled = false; this.grass.receiveShadow = true; this.group.add(this.grass);
  }
  update(cam, eye) {
    this.treeFade.value = 430; const seen = cam.dist < 420;
    for (const t of this.trees) { const d = Math.hypot(t.x - eye.x, eye.y, t.z - eye.z), close = d < 72; t.hi.visible = seen && close; t.lo.visible = seen && !close; t.hi.castShadow = close; t.lo.castShadow = cam.dist < 200; }
    this.grass.visible = cam.dist < 85; this.grassR.value = 24 + cam.dist * 0.45; this.grassAt.value.set(cam.x - Math.sin(cam.yaw) * cam.dist * 0.25, cam.z - Math.cos(cam.yaw) * cam.dist * 0.25);
  }
}
