// The mushroom cloud: one body of smoke, not a crowd of puffs. Its shape is a formula (a rolling
// ring with a dome over it, a stalk, a skirt of dust), folded by noise that turns with the roll,
// and traced through the picture by depth. It shadows itself and glows from inside while hot.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { uniforms } from './shared.js';

export const PLUME_LIFE = 26;
export class Plume {
  constructor(noise) {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }';
    this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, defines: { STEPS: 80 },
      uniforms: { tDepth: { value: null }, tVol: { value: noise }, uInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uAt: { value: new THREE.Vector3() }, uT: { value: 0 }, uSea: { value: 0 }, uSun: uniforms.uSun, uLit: uniforms.uLit }, vertexShader: vs,
      fragmentShader: /* glsl */`
        precision highp sampler3D; varying vec2 vUv; uniform sampler2D tDepth; uniform sampler3D tVol; uniform mat4 uInv; uniform vec3 uCam,uAt,uSun,uLit; uniform float uT,uSea;
        float H,W,roll,gone; // height of the ring, its reach, how far it has turned, how far it has thinned
        float N(vec3 p){ return textureLod(tVol,p,0.).r; }
        float smin(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
        // rounded lobes with sharp creases between them, like a cauliflower
        float lobes(vec3 p,float fine){
          float a=min(1.,abs(N(p*.023)-.56)*4.6), b=min(1.,abs(N(p*.055+.31)-.56)*4.6), s=sqrt(a)*.52+sqrt(b)*.3;
          if(fine>.5) s+=sqrt(min(1.,abs(N(p*.135+.67)-.56)*4.6))*.18; else s+=.11; return s;
        }
        // distance to the surface, roughly; negative inside. crease: 0 in the folds, 1 on the lobes
        float body(vec3 p,float fine,out float crease){
          float r=length(p.xz), R=W*.56, m=W*.43;
          vec2 q=vec2(r-R,(p.y-H)*1.22);
          float ring=length(q)-m, dome=(length(vec3(p.x,(p.y-H-W*.06)*1.5,p.z))-W*.74)*.8;
          float cap=smin(ring,dome,W*.16);
          float top=H-W*.1, f=clamp(p.y/max(top,1.),0.,1.), neck=W*(.17+.2*pow(1.-f,3.)+.17*smoothstep(.72,1.,f));
          float stalk=max(r-neck,p.y-top), rs=3.+W*.85*(1.-exp(-uT*.8));
          float skirt=length(vec2(r-rs*.72,(p.y-rs*.05)*1.5))-rs*.2; skirt=min(skirt,length(vec2(max(r-W*.3,0.),p.y*.8))-W*.2);
          float d0=min(cap,stalk); if(d0>5.&&skirt>5.){ crease=1.; return min(d0,skirt)-3.; }
          // the cap's folds are carried round by its roll: up the middle, out over the top, down and under
          float c=cos(roll),s=sin(roll); vec2 e=mat2(c,s,-s,c)*q; vec2 dir=r>1e-3?p.xz/r:vec2(1.,0.);
          vec3 turned=vec3(dir.x*(R+e.x),e.y,dir.y*(R+e.x))*16./W, lifted=vec3(p.x,p.y-uT*2.2,p.z);
          float inCap=smoothstep(-W*.62,-W*.3,p.y-H), k=inCap*smoothstep(W*.12,W*.42,r), n;
          if(k<.01) n=lobes(lifted*vec3(1.25,.85,1.25),fine); else if(k>.99) n=lobes(turned,fine); else n=mix(lobes(lifted*vec3(1.25,.85,1.25),fine),lobes(turned,fine),k);
          float amp=mix(mix(4.2,2.6,smoothstep(0.,9.,p.y)),W*.36,inCap); crease=clamp(n*1.15,0.,1.);
          float d=smin(smin(cap,stalk,W*.13),skirt,2.2);
          return d-(n-.52)*amp+gone*(3.+(.6-n)*9.);
        }
        void main(){
          float t=uT; H=5.+25.*(1.-exp(-t*.42)); W=6.+10.*(1.-exp(-t*.42)); roll=-(1.-exp(-t*.16))*9.; gone=smoothstep(12.,26.,t); gone*=gone;
          vec4 q4=uInv*vec4(vUv*2.-1.,1.,1.); vec3 D=normalize(q4.xyz/q4.w-uCam), O=uCam-uAt; float z=textureLod(tDepth,vUv,0.).r, far=1e5;
          if(z<1.){ vec4 g=uInv*vec4(vUv*2.-1.,z*2.-1.,1.); far=length(g.xyz/g.w-uCam); }
          float B=W*1.45; vec3 lo=vec3(-B,-2.,-B), hi=vec3(B,H+W*.95,B), a=(lo-O)/D, b=(hi-O)/D, n=min(a,b), x=max(a,b);
          float t0=max(0.,max(n.x,max(n.y,n.z))), t1=min(far,min(x.x,min(x.y,x.z))); if(t1<=t0){ gl_FragColor=vec4(0.); return; }
          float heat=exp(-t*.27), young=exp(-t*1.5); vec3 col=vec3(0.); float T=1., s=t0+fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*.5;
          vec3 dust=mix(vec3(.125,.09,.066),vec3(.5,.55,.58),uSea), ash=mix(vec3(.2,.172,.15),vec3(.62,.65,.67),uSea);
          for(int i=0;i<STEPS;i++){
            if(s>t1||T<.02) break; vec3 p=O+D*s; float cr,d=body(p,1.,cr);
            if(d>.12){ s+=max(d*.62,.22); continue; }
            float ds=.3+max(0.,-d)*.12, den=smoothstep(.12,-.75,d)*1.9*(1.-gone*.85), al=1.-exp(-den*ds);
            // how much cloud stands between here and the sun, and between here and the sky
            float sh=0.,c2; for(int j=1;j<=4;j++){ float l=float(j*j)*.55; sh+=clamp(-body(p+uSun*l,0.,c2)+.35,0.,2.2)*float(j)*.42; }
            float sky=clamp(body(p+vec3(0.,2.4,0.),0.,c2)*.3+.5,0.,1.);
            float up=smoothstep(0.,1.,p.y/(H+W*.5)), sun=exp(-sh*1.35), fold=mix(.3,1.12,smoothstep(.25,.85,cr));
            vec3 base=mix(dust,ash,smoothstep(.45,1.,up)), c=base*uLit*(vec3(1.55,1.42,1.25)*sun+mix(vec3(.17,.16,.17),vec3(.42,.47,.56),sky))*fold;
            // fire shows through the folds and under the cap, long after the outside has gone dark
            float under=smoothstep(.35,-.35,(p.y-H)/W)*smoothstep(W*1.05,W*.25,length(p.xz)), glow=heat*(smoothstep(.72,.3,cr)*1.2+.5*under*(1.-.75*cr))*smoothstep(.15,.5,p.y/H);
            c+=mix(vec3(1.7,.3,.04),vec3(4.2,2.1,.75),clamp(glow*1.1,0.,1.))*glow*1.55+vec3(7.,4.,1.6)*young*(1.25-cr)*smoothstep(-.2,.35,(p.y-H)/W+.45);
            col+=T*al*c; T*=1.-al; s+=ds;
          }
          float fade=1.-smoothstep(20.,26.,t); gl_FragColor=vec4(col*fade,(1.-T)*fade);
        }` });
    this.lay = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() } }, vertexShader: vs,
      fragmentShader: 'varying vec2 vUv; uniform sampler2D t; uniform vec2 px; void main(){ gl_FragColor=(texture2D(t,vUv+px*vec2(.5,.5))+texture2D(t,vUv+px*vec2(-.5,.5))+texture2D(t,vUv+px*vec2(.5,-.5))+texture2D(t,vUv-px*.5))*.25; }' });
    this.quad = new FullScreenQuad(this.m);
  }
  setSize(w, h) { this.rt.setSize(Math.ceil(w), Math.ceil(h)); this.lay.uniforms.px.value.set(1 / this.rt.width, 1 / this.rt.height); }
  draw(renderer, list, depth, inv, eye, target) {
    const u = this.m.uniforms, auto = renderer.autoClear; u.tDepth.value = depth; u.uInv.value.copy(inv); u.uCam.value.copy(eye); this.lay.uniforms.t.value = this.rt.texture;
    for (const p of list) {
      u.uAt.value.set(p.x, p.y, p.z); u.uT.value = p.t; u.uSea.value = p.water ? 1 : 0;
      renderer.autoClear = true; this.quad.material = this.m; renderer.setRenderTarget(this.rt); this.quad.render(renderer);
      renderer.autoClear = false; this.quad.material = this.lay; renderer.setRenderTarget(target); this.quad.render(renderer);
    }
    renderer.autoClear = auto;
  }
  dispose() { this.rt.dispose(); this.m.dispose(); this.lay.dispose(); }
}
