// The camera's own part in the picture: focus when close to the ground, blast waves bending the
// air, crisp edges, and the final balance of colour.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export class LensPass extends Pass {
  constructor(sceneRT, camera, taps) {
    super(); this.sceneRT = sceneRT; this.camera = camera; this.blur = 0; this.focus = 20; this.rings = Array.from({ length: 4 }, () => new THREE.Vector4());
    this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, defines: { TAPS: taps }, uniforms: { tIn: { value: null }, tDepth: { value: null }, uNF: { value: new THREE.Vector2() }, uFocus: { value: 20 }, uBlur: { value: 0 }, uPx: { value: new THREE.Vector2() }, uRing: { value: this.rings }, uNight: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }', fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D tIn,tDepth; uniform vec2 uNF,uPx; uniform float uFocus,uBlur,uNight; uniform vec4 uRing[4];
        float Z(vec2 u){ return uNF.x*uNF.y/(uNF.y-textureLod(tDepth,u,0.).r*(uNF.y-uNF.x)); }
        float coc(float z){ float d=(z-uFocus)/z; return clamp(max(abs(d)-.2,0.)*1.5,0.,1.)*uBlur; }
        void main(){
          vec2 uv=vUv; for(int i=0;i<4;i++){ vec4 q=uRing[i]; if(q.w<=0.) continue; vec2 d=(uv-q.xy)*vec2(uPx.y/uPx.x,1.); float r=length(d), e=(r-q.z)/(.012+q.z*.09); uv-=d/max(r,.001)*exp(-e*e)*q.w*vec2(uPx.x/uPx.y,1.); }
          vec3 c=texture2D(tIn,uv).rgb; float z=Z(uv), k=coc(z);
          if(uBlur>.3){ vec3 s=c; float w=1.; for(int i=0;i<TAPS;i++){ float f=sqrt((float(i)+.5)/float(TAPS)), a=float(i)*2.39996; float r=f*uBlur; vec2 u=uv+vec2(cos(a),sin(a))*r*uPx; float zz=Z(u), kk=coc(zz); if(zz>z) kk=min(kk,k*1.2); float g=smoothstep(r-1.,r+1.,kk); vec3 t=texture2D(tIn,u).rgb; s+=min(t,vec3(6.))*g; w+=g; } c=s/w; }
          // sharpen where in focus, never past what the neighbours hold
          if(k<1.){ vec3 a=texture2D(tIn,uv+vec2(uPx.x,0.)).rgb,b=texture2D(tIn,uv-vec2(uPx.x,0.)).rgb,d=texture2D(tIn,uv+vec2(0.,uPx.y)).rgb,e=texture2D(tIn,uv-vec2(0.,uPx.y)).rgb; vec3 lo=min(c,min(min(a,b),min(d,e))),hi=max(c,max(max(a,b),max(d,e))); c=clamp(c+(c-(a+b+d+e)*.25)*.5*(1.-k),lo,hi); }
          float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.04-.18*uNight); c=.2*pow(max(c,0.)/.2,vec3(1.07));
          gl_FragColor=vec4(c,1.);
        }` });
    this.quad = new FullScreenQuad(this.m);
  }
  setSize(w, h) { this.m.uniforms.uPx.value.set(1 / w, 1 / h); this.h = h; }
  render(r, out, inp) { const u = this.m.uniforms, c = this.camera; u.tIn.value = inp.texture; u.tDepth.value = this.sceneRT.depthTexture; u.uNF.value.set(c.near, c.far); u.uFocus.value = this.focus; u.uBlur.value = this.blur * this.h / 1000; r.setRenderTarget(this.renderToScreen ? null : out); this.quad.render(r); }
}
