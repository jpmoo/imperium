// The fog of war: a bank of weather over everything unexplored, marched through as a volume
// at half resolution and laid over the scene by depth, so it has thickness and an edge you
// can bring the camera right up to.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { uniforms, FOG_GLSL } from './shared.js';
import { Plume } from './plume.js';

function noise3D(n = 48) {
  const d = new Uint8Array(n * n * n), H = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(s, 69069); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const V = (x, y, z, p, s) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = x - i, b = y - j, c = z - k; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c); const q = (u, v, w) => H((i + u) % p, (j + v) % p, (k + w) % p, s), l = (m, o, t) => m + (o - m) * t;
    return l(l(l(q(0,0,0), q(1,0,0), a), l(q(0,1,0), q(1,1,0), a), b), l(l(q(0,0,1), q(1,0,1), a), l(q(0,1,1), q(1,1,1), a), b), c); };
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { let s = 0, a = 0.55, p = 4; for (let o = 0; o < 3; o++) { const v = V(x / n * p, y / n * p, z / n * p, p, o); s += a * (o ? 1 - Math.abs(2 * v - 1) : v); a *= 0.5; p *= 2; } d[i] = Math.min(255, s / 0.9625 * 255); }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

export class FogPass extends Pass {
  constructor(sceneRT, camera, pal) {
    super(); this.sceneRT = sceneRT; this.camera = camera; this.scale = 0.5;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }';
    this.march = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, defines: { STEPS: 30 },
      uniforms: { ...uniforms, tDepth: { value: null }, tVol: { value: noise3D() }, uInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, cLit: { value: pal.cloud }, cDark: { value: pal.cloudDark }, cSun: { value: pal.sun }, cSky: { value: pal.sky } },
      vertexShader: vs,
      fragmentShader: /* glsl */`
        precision highp sampler3D; varying vec2 vUv; uniform sampler2D tDepth; uniform sampler3D tVol; uniform mat4 uInv; uniform vec3 uCam,cLit,cDark,cSun,cSky;
        ${FOG_GLSL.replace(/float gridLine[\s\S]*$/, '')}
        const float TOP=9.;
        // Ground fog: thick at the surface, thinning upward, two layers sliding over each other.
        // Texture is gentle inside the bank and only tears it into wisps along the edge.
        // x: unexplored, its edge pushed about by slow eddies so tendrils creep over known ground;
        // y: known but out of sight, which keeps a thin patchy haze
        vec2 cover(vec2 p){
          vec2 o=max(abs(p)-uMap*.5,0.);
          vec2 e=(textureLod(uNoise,p*.0067+vec2(uTime*.0009,-uTime*.0006),2.).rg-.5)*26.+(textureLod(uNoise,p*.019-uTime*.0013,1.).gr-.5)*13.;
          vec2 q=fogRaw(o.x+o.y>0.?p:clamp(p+e,-uMap*.5,uMap*.5)); q.x=min(q.x,fogRaw(p).x*1.25+.12);
          return vec2((1.-smoothstep(.1,.95,q.x))*(1.-smoothstep(80.,520.,length(o))*.8),(1.-smoothstep(.15,.8,q.y))*(1.-step(.001,o.x+o.y)));
        }
        float dens(vec3 p,vec2 cv,float det){
          float c=cv.x;
          float t=uTime;
          float a=textureLod(tVol,vec3(p.x*.0061+t*.0021,p.y*.016,p.z*.0061+t*.0009),0.).r;
          float b=textureLod(tVol,vec3(p.x*.0173-t*.0034,p.y*.03+t*.0012,p.z*.0149+t*.0026).zyx,0.).r;
          float d=textureLod(tVol,vec3(p.x*.052+t*.011,p.y*.07-t*.004,p.z*.047-t*.006),0.).r;
          float big=textureLod(uNoise,p.xz*.0011+t*.00016,4.).r+textureLod(uNoise,p.zx*.0027-t*.0002,3.).r-1.;
          float s=a*.5+b*.32+mix(.5,d,det)*.18, y=p.y/TOP;
          float body=exp(-y*2.3)*(1.-smoothstep(.55,1.,y+(.5-s)*.9-big*.35));      // height, with a slow swell in the top
          float wisp=smoothstep(0.,.5,c*1.45-(1.-s)*.95);                             // frays where the cover runs out
          return body*(wisp*(.5+.95*s+big*.6)+cv.y*smoothstep(.44,.72,s+big*.3)*.17);
        }
        void main(){
          float z=textureLod(tDepth,vUv,0.).r; vec4 q=uInv*vec4(vUv*2.-1.,z*2.-1.,1.); vec3 P=q.xyz/q.w, D=P-uCam; float L=length(D); D/=L; if(z>=1.) L=1e5;
          float t0=max(0.,(uCam.y>TOP)?(TOP-uCam.y)/min(D.y,-1e-4):0.), t1=min(L,D.y<-1e-4?-uCam.y/D.y:1e5); t1=min(t1,t0+420.);
          vec3 col=vec3(0.); float T=1.;
          float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if(t1>t0 && !(uCam.y>TOP&&D.y>-1e-4)){
            float span=t1-t0, mu=pow(max(dot(D,uSun),0.),6.);
            int N=int(mix(11.,float(STEPS),clamp((span-10.)/70.,0.,1.)));   // looking straight down, the bank is thin
            for(int i=0;i<N;i++){
              float f=(float(i)+jit)/float(N), k=clamp((span-20.)/200.,0.,1.);
              float e=mix(f,f*f,k), ds=span*mix(1.,2.*f+.03,k)/float(N); vec3 p=uCam+D*(t0+span*e);
              if(p.y>TOP) continue; vec2 c=cover(p.xz); if(c.x+c.y<.01) continue; float det=exp(-distance(p,uCam)/170.);
              float d=dens(p,c,det); if(d<.003) continue;
              // fog scatters light around inside itself, so shading is broad and faint, never relief
              float tone=textureLod(uNoise,p.xz*.0021+vec2(uTime*.0003,.2),2.5).r*.6+textureLod(uNoise,p.zx*.0058-vec2(uTime*.0007,0.),2.).r*.4;
              float up=p.y/TOP, lit=exp(-d*(1.1-up)*1.3);
              vec3 e3=mix(cDark,cLit,.42+.3*up+.28*lit)*mix(vec3(1.),cSun,.22*lit)*mix(.66,1.16,smoothstep(.3,.68,tone))+cSun*mu*lit*.22;
              float a=1.-exp(-d*ds*.42); col+=T*a*e3; T*=1.-a; if(T<.015){T=0.;break;}
            }
          }
          float hz=(z>=1.)?0.:(1.-exp(-max(0.,L-20.)/2300.)); col+=T*cSky*.55*hz; T*=1.-hz;
          gl_FragColor=vec4(col,T);
        }`,
    });
    this.mix = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...uniforms, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uNF: { value: new THREE.Vector2() }, uSSR: { value: 0 }, tAO: { value: null }, uAO: { value: 1 }, tScene: { value: null }, tFog: { value: null }, px: { value: new THREE.Vector2() } }, vertexShader: vs,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tScene,tFog,tAO,tDepth,uNoise; uniform mat4 uInv,uVP; uniform vec3 uCam; uniform vec2 px,uNF; uniform float uAO,uSSR,uTime;
        float Z(vec2 u){ return uNF.x*uNF.y/(uNF.y-textureLod(tDepth,u,0.).r*(uNF.y-uNF.x)); }
        // what the sea mirrors: follow the reflected ray across the screen until it meets something
        vec4 mirror(){ float z=texture2D(tDepth,vUv).r; vec4 q=uInv*vec4(vUv*2.-1.,z*2.-1.,1.); vec3 P=q.xyz/q.w, V=P-uCam; float L=length(V); if(z>=1.||abs(P.y)>.006+L*.0003) return vec4(0.); V/=L;
          vec2 r=(texture2D(uNoise,P.xz*.21+uTime*vec2(.03,-.021)).rg-.5)*.1+(texture2D(uNoise,P.xz*.8-uTime*vec2(.05,.07)).rg-.5)*.07; vec3 N=normalize(vec3(r.x,1.,r.y)), R=reflect(V,N); R.y=abs(R.y); float s=.1+L*.004; vec3 p=P;
          for(int i=0;i<26;i++){ p+=R*s; vec4 c=uVP*vec4(p,1.); vec2 u=c.xy/c.w*.5+.5; if(u.x<0.||u.x>1.||u.y<0.||u.y>1.) break; float d=c.w-Z(u); if(d>.02&&d<s*2.2+.25){ vec4 b=uInv*vec4(u*2.-1.,textureLod(tDepth,u,0.).r*2.-1.,1.); if(b.y/b.w<.05) break; vec2 e=smoothstep(0.,.08,u)*(1.-smoothstep(.92,1.,u)); return vec4(texture2D(tScene,u).rgb,(.1+.75*pow(1.-max(dot(-V,N),0.),3.))*e.x*e.y*(1.-float(i)/30.)); } s*=1.16; }
          return vec4(0.); }
        void main(){ vec4 f=(texture2D(tFog,vUv+px*vec2(.5,.5))+texture2D(tFog,vUv+px*vec2(-.5,.5))+texture2D(tFog,vUv+px*vec2(.5,-.5))+texture2D(tFog,vUv+px*vec2(-.5,-.5)))*.25;
        float ao=mix(1.,texture2D(tAO,vUv).r,uAO); vec3 c=texture2D(tScene,vUv).rgb; if(uSSR>0.){ vec4 m=mirror(); c=mix(c,m.rgb*.92,m.a*uSSR); } c*=mix(vec3(.2,.22,.3),vec3(1.),ao)*mix(vec3(1.),vec3(1.03,1.,.97),ao); c=c*f.a+f.rgb; vec2 v=vUv-.5; c*=1.-dot(v,v)*.45; gl_FragColor=vec4(c,1.); }` });
    // Contact shading: how closed-in each point is, from the depth buffer, at half resolution and then smoothed.
    this.aoA = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); this.aoB = this.aoA.clone(); this.shade = true;
    this.ao = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, defines: { TAPS: 11 }, uniforms: { tDepth: { value: null }, uPI: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, uR: { value: 1 } }, vertexShader: vs,
      fragmentShader: /* glsl */`varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uPI,uProj; uniform vec2 px; uniform float uR;
        vec3 at(vec2 u){ vec4 q=uPI*vec4(u*2.-1.,textureLod(tDepth,u,0.).r*2.-1.,1.); return q.xyz/q.w; }
        void main(){
          vec3 P=at(vUv); if(-P.z>2500.){ gl_FragColor=vec4(1.); return; }
          vec3 a=at(vUv+vec2(px.x,0.))-P,b=P-at(vUv-vec2(px.x,0.)),c=at(vUv+vec2(0.,px.y))-P,d=P-at(vUv-vec2(0.,px.y)); vec3 N=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
          float rad=uR*max(.35,-P.z*.035), s=rad*uProj[1][1]*.5/-P.z, j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), o=0.; float asp=px.x/px.y;
          for(int i=0;i<TAPS;i++){ float f=(float(i)+j)/float(TAPS), t=(float(i)*2.39996+j*6.2832); vec3 v=at(vUv+vec2(cos(t)*asp,sin(t))*s*(.06+f*.94))-P; float l=dot(v,v); o+=max(0.,dot(v,N)-.02*rad-.0012*-P.z)/(l+.02*rad*rad)*max(0.,1.-l/(rad*rad)); }
          gl_FragColor=vec4(clamp(1.-o*rad*1.7/float(TAPS),0.,1.)); }` });
    this.blur = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tA: { value: null }, tDepth: { value: null }, px: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() } }, vertexShader: vs,
      fragmentShader: /* glsl */`varying vec2 vUv; uniform sampler2D tA,tDepth; uniform vec2 px,uNF; float Z(vec2 u){ return uNF.x*uNF.y/(uNF.y-textureLod(tDepth,u,0.).r*(uNF.y-uNF.x)); }
        void main(){ float z=Z(vUv),s=0.,w=0.; for(int y=-2;y<=1;y++) for(int x=-2;x<=1;x++){ vec2 u=vUv+(vec2(x,y)+.5)*px; float k=exp(-abs(Z(u)-z)/(z*.012+.02)); s+=texture2D(tA,u).r*k; w+=k; } gl_FragColor=vec4(w>0.?s/w:1.); }` });
    this.quad = new FullScreenQuad(this.march); this.plume = new Plume(this.march.uniforms.tVol.value); this.plumes = [];
  }
  setSize(w, h) { const a = Math.ceil(w / 2), b = Math.ceil(h / 2); this.aoA.setSize(a, b); this.aoB.setSize(a, b); this.ao.uniforms.px.value.set(1 / a, 1 / b); this.blur.uniforms.px.value.set(1 / a, 1 / b); this.rt.setSize(Math.ceil(w * this.scale), Math.ceil(h * this.scale)); this.plume.setSize(w * Math.min(0.6, this.scale + 0.05), h * Math.min(0.6, this.scale + 0.05)); this.mix.uniforms.px.value.set(1 / this.rt.width, 1 / this.rt.height); }
  render(renderer, writeBuffer) {
    const u = this.march.uniforms, c = this.camera;
    u.tDepth.value = this.sceneRT.depthTexture; u.uCam.value.copy(c.position); u.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
    { const m = this.mix.uniforms; m.tDepth.value = this.sceneRT.depthTexture; m.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse); m.uVP.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); m.uCam.value.copy(c.position); m.uNF.value.set(c.near, c.far); }
    this.mix.uniforms.uAO.value = this.shade ? 0.92 : 0;
    if (this.shade) {
      const a = this.ao.uniforms, b = this.blur.uniforms; a.tDepth.value = b.tDepth.value = this.sceneRT.depthTexture; a.uPI.value.copy(c.projectionMatrixInverse); a.uProj.value.copy(c.projectionMatrix); b.uNF.value.set(c.near, c.far); b.tA.value = this.aoA.texture;
      this.quad.material = this.ao; renderer.setRenderTarget(this.aoA); this.quad.render(renderer); this.quad.material = this.blur; renderer.setRenderTarget(this.aoB); this.quad.render(renderer);
    }
    this.mix.uniforms.tAO.value = this.aoB.texture;
    this.quad.material = this.march; renderer.setRenderTarget(this.rt); this.quad.render(renderer);
    this.mix.uniforms.tScene.value = this.sceneRT.texture; this.mix.uniforms.tFog.value = this.rt.texture;
    this.quad.material = this.mix; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
    if (this.plumes.length) this.plume.draw(renderer, this.plumes, this.sceneRT.depthTexture, u.uInv.value, c.position, this.renderToScreen ? null : writeBuffer);
  }
}
