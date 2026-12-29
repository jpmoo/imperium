// Things every shader shares: time, sun, the fog-of-war map, noise, and the planet's palette.
import * as THREE from 'three';
export const S = 10;                       // one sector is ten world units across

const C = (h) => new THREE.Color(h);
export const PALETTES = {
  temperate: { a: C('#4f5b34'), b: C('#77713f'), dry: C('#8b7a52'), soil: C('#5a4632'), rock: C('#77726b'), sand: C('#c4ad82'), snow: C('#e9edf1'), snowLine: 6.6, deep: C('#0a2c40'), shallow: C('#2f7f80'), tree: ['#39482a', '#465431', '#565c35'], forest: 1.12, cloud: C('#b4bdc7'), cloudDark: C('#566171'), sun: C('#fff0da'), sky: C('#9dc0dd') },
  ocean:     { a: C('#4f6634'), b: C('#7f8344'), dry: C('#a5965f'), soil: C('#6b5138'), rock: C('#696460'), sand: C('#dccba2'), snow: C('#f0f0ea'), snowLine: 99, deep: C('#06374f'), shallow: C('#33a29c'), tree: ['#34522f', '#4a6535', '#667238'], forest: 1.2, cloud: C('#bfc9d3'), cloudDark: C('#5d7186'), sun: C('#fff4e2'), sky: C('#93c8e6') },
  arid:      { a: C('#94806a'), b: C('#a8967c'), dry: C('#9c7355'), soil: C('#8a6142'), rock: C('#8d6d57'), sand: C('#d6b888'), snow: C('#f0dcc0'), snowLine: 99, deep: C('#123c46'), shallow: C('#4a9086'), tree: ['#676a40', '#777446', '#59603b'], forest: 0.28, cloud: C('#cfb497'), cloudDark: C('#7d6250'), sun: C('#ffe6bf'), sky: C('#d3c3ae') },
  ice:       { a: C('#cdd6dc'), b: C('#b3c0ca'), dry: C('#8f9892'), soil: C('#6d6b66'), rock: C('#5f656c'), sand: C('#9ba1a1'), snow: C('#eef3f7'), snowLine: 2.2, deep: C('#0a2030'), shallow: C('#467a8d'), tree: ['#2d4a48', '#3b5853', '#4d6a62'], forest: 0.6, cloud: C('#c0cbd6'), cloudDark: C('#606f85'), sun: C('#ffefdf'), sky: C('#b2cce0') },
};
export const TEAM = [new THREE.Color('#f0b02c'), new THREE.Color('#e02f4a'), new THREE.Color('#c9d2da')];

export const uniforms = {
  uTime: { value: 0 }, uSun: { value: new THREE.Vector3(-0.55, 0.62, 0.42).normalize() },
  uFog: { value: null }, uMap: { value: new THREE.Vector2(1, 1) }, uCells: { value: new THREE.Vector2(1, 1) },
  uScar: { value: Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, 0, 0)) },   // burnt ground: x, z, radius, strength
  uShip: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 1)) }, uHull: { value: Array.from({ length: 12 }, () => new THREE.Vector3(0, 0, 0)) }, uShips: { value: 0 },   // hulls that push the water about
  uDet: { value: null }, uRoad: { value: null }, uWet: { value: 0 }, uNight: { value: 0 }, uLit: { value: new THREE.Color(1, 1, 1) },
  uLamp: { value: Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, 1, 0)) }, uLamps: { value: 0 },   // pools of lamplight: x, z, reach, strength
  uNoise: { value: null }, uHeight: { value: null }, uGrid: { value: 0 }, uCloudDark: { value: new THREE.Color() },
};

/** Tiling noise. r and g: soft at two scales; b: cells; a: grain. */
export function makeNoise(size = 256) {
  const d = new Uint8Array(size * size * 4), rnd = (i, j, s) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1442695040); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const val = (x, y, p, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), m = (q) => ((q % p) + p) % p;
    const c = (di, dj) => rnd(m(i + di), m(j + dj), s); return (c(0, 0) * (1 - a) + c(1, 0) * a) * (1 - b) + (c(0, 1) * (1 - a) + c(1, 1) * a) * b; };
  const fb = (x, y, p, s) => { let t = 0, a = 0.5; for (let o = 0; o < 5; o++) { t += a * val(x * p, y * p, p, s + o); p *= 2; a *= 0.5; } return t / 0.97; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, k = (y * size + x) * 4, p = 12, cx = Math.floor(u * p), cy = Math.floor(v * p); let w = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const m = (q) => (q + p) % p, ox = cx + i + rnd(m(cx + i), m(cy + j), 71) - u * p, oy = cy + j + rnd(m(cx + i), m(cy + j), 73) - v * p; w = Math.min(w, ox * ox + oy * oy); }
    d[k] = fb(u, v, 4, 1) * 255; d[k + 1] = fb(u, v, 16, 9) * 255; d[k + 2] = Math.min(1, Math.sqrt(w)) * 255; d[k + 3] = rnd(x, y, 5) * 255;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

// fogAt(xz).x: how explored (0 to 1); .y: how much in sight right now. Smoothed over the
// sectors with a B-spline so the edge of the known world is a curve, not a staircase.
export const FOG_GLSL = /* glsl */`
uniform sampler2D uFog, uNoise; uniform vec2 uMap, uCells; uniform float uTime, uGrid; uniform vec3 uSun, uCloudDark, uLit; uniform vec4 uLamp[16]; uniform int uLamps; uniform float uNight, uWet; uniform sampler2D uDet;
float lamps(vec3 w){ float s=0.; for(int i=0;i<16;i++){ if(i>=uLamps) break; vec4 l=uLamp[i]; float q=1.-distance(w,vec3(l.x,1.6,l.y))/l.z; if(q>0.) s+=l.w*q*q; } return s; }
vec2 fogRaw(vec2 p){
  p+=(textureLod(uNoise,p*.013,0.).rg-.5)*7.+(textureLod(uNoise,p*.05,0.).rg-.5)*2.5;
  vec2 q=(p/uMap+.5)*uCells-.5, f=fract(q); q-=f;
  vec2 f2=f*f,f3=f2*f, w0=(1.-3.*f+3.*f2-f3)/6., w1=(4.-6.*f2+3.*f3)/6., w3=f3/6., w2=1.-w0-w1-w3;
  vec2 g0=w0+w1,g1=w2+w3, a=(q-.5+w1/g0)/uCells, b=(q+1.5+w3/g1)/uCells;
  vec2 r=(textureLod(uFog,vec2(a.x,a.y),0.).rg*g0.x+textureLod(uFog,vec2(b.x,a.y),0.).rg*g1.x)*g0.y
        +(textureLod(uFog,vec2(a.x,b.y),0.).rg*g0.x+textureLod(uFog,vec2(b.x,b.y),0.).rg*g1.x)*g1.y;
  vec2 o=max(abs(p)-uMap*.5,0.); r*=1.-smoothstep(0.,6.,max(o.x,o.y));
  return r;
}
vec2 fogAt(vec2 p){ vec2 r=fogRaw(p); return vec2(smoothstep(.16,.78,r.x), smoothstep(.2,.75,r.y)); }
float fogSoft(vec2 p){ return smoothstep(.1,.92,fogRaw(p).x); }        // the mist reaches a little past the edge of the known
// fair-weather clouds pass over: their shadows drift across land and sea
float cloudShade(vec2 p){ vec2 q=p*.0017+vec2(uTime*.0011,uTime*.0004); float n=textureLod(uNoise,q,1.).r*.66+textureLod(uNoise,q*3.1+.37,1.).g*.34; return 1.-smoothstep(.53,.68,n); }
vec3 fogTint(vec3 c, vec2 p){
  vec2 f=fogAt(p); float g=dot(c,vec3(.3,.55,.15));
  c*=mix(vec3(.66,.71,.8),vec3(1.05),cloudShade(p));
  c=mix(mix(vec3(g),c,.5)*vec3(.52,.58,.7), c, .12+.88*f.y);
  return mix(uCloudDark, c, f.x);
}
float gridLine(vec2 p, float dist){
  vec2 q=abs(fract(p/10.)-.5)*10.; float w=max(fwidth(p.x),fwidth(p.y))*1.1; float l=max(smoothstep(5.-w-.03,5.,q.x),smoothstep(5.-w-.03,5.,q.y));
  return l*uGrid;
}`;

/** Give a standard material the fog of war. `vert` is extra vertex code run after begin_vertex. */
export function fogged(mat, { vertPars = '', vert = '', fragPars = '', frag = '', normal = '', rough = '' } = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, mat.userData.uniforms || {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n#define FOGV\n${FOG_GLSL.replace(/float gridLine[\s\S]*$/, '')}\nvarying vec3 vW;\n${vertPars}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 wq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq;\n#endif\nvW=(modelMatrix*wq).xyz; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FOG_GLSL}\nvarying vec3 vW;\n${fragPars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${frag}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <opaque_fragment>', `if(uLamps>0) outgoingLight+=diffuseColor.rgb*vec3(1.,.6,.27)*lamps(vW);\noutgoingLight=fogTint(outgoingLight,vW.xz);\n#include <opaque_fragment>`);
  };
  return mat;
}
