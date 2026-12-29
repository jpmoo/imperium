// Surface relief, drawn once on the graphics card: one tiling 2048 sheet of heights.
//   r rock: beds, facets and cracks   g gravel and soil   b wind-rippled sand   a turf, blade by blade
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function makeRelief(renderer, size = 2048) {
  const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
  const q = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: /* glsl */`
    varying vec2 vUv;
    vec3 H(vec2 p,float n){ p=mod(p,n); uvec3 v=uvec3(uint(p.x),uint(p.y),uint(n)*7u+3u); v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return vec3(v&0xffffu)/65535.; }
    float N(vec2 u,float n){ vec2 p=u*n,i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(H(i,n).x,H(i+vec2(1,0),n).x,f.x),mix(H(i+vec2(0,1),n).x,H(i+vec2(1,1),n).x,f.x),f.y); }
    float F(vec2 u,float n,int o){ float s=0.,a=.5,t=0.; for(int i=0;i<o;i++){ s+=a*N(u,n); t+=a; a*=.5; n*=2.; } return s/t; }
    float R(vec2 u,float n,int o){ float s=0.,a=.5,t=0.,w=1.; for(int i=0;i<o;i++){ float v=1.-abs(2.*N(u,n)-1.); v*=v; s+=a*v*w; t+=a; w=clamp(v*1.8,0.,1.); a*=.55; n*=2.; } return s/t; }
    // nearest and second-nearest points, and a random value for the nearest cell
    vec3 V(vec2 u,float n){ vec2 p=u*n,i=floor(p),f=p-i; float a=9.,b=9.,id=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec3 h=H(i+g,n); float d=length(g+h.xy*.9+.05-f); if(d<a){ b=a; a=d; id=h.z; } else b=min(b,d); } return vec3(a,b,id); }
    float blades(vec2 u,float n){ vec2 p=u*n,i=floor(p),f=p-i; float m=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec3 h=H(i+g,n); vec2 q=f-g-h.xy; float a=h.z*6.283; vec2 d=vec2(cos(a),sin(a)); float t=clamp(dot(q,d)/.95,0.,1.); vec2 c=q-d*t*.95-vec2(-d.y,d.x)*t*t*.16; float w=.085*(1.-t*.8); m=max(m,(1.-smoothstep(w*.5,w,length(c)))*(.45+.55*fract(h.z*7.7))*(.55+.45*t)); } return m; }
    void main(){
      vec2 u=vUv, w=u+(vec2(F(u,4.,4),F(u+.37,4.,4))-.5)*.09;
      vec3 c1=V(w,7.), c2=V(w+.13,19.), c3=V(u,46.);
      vec2 v=u+(vec2(F(u+.1,3.,6),F(u+.6,3.,6))-.5)*.34; float rock=.5*R(v,4.,8)+.3*F(v,9.,8)+.16*R(w+.4,17.,5)+.07*smoothstep(0.,.3,c1.y-c1.x)*c1.z+.05*c2.z+.03*c3.z;
      float soil=.34*F(u,10.,7); vec3 g1=V(u,28.),g2=V(u+.2,64.),g3=V(u+.6,150.); soil=max(soil,step(.62,g1.z)*(.95*sqrt(max(0.,1.-pow(g1.x*2.1,2.))))*.8); soil=max(soil,step(.4,g2.z)*sqrt(max(0.,1.-pow(g2.x*2.1,2.)))*.52); soil=max(soil,sqrt(max(0.,1.-pow(g3.x*1.9,2.)))*.3);
      float ph=u.y*34.*6.28318+(F(u,3.,4)-.5)*26.+(F(u,9.,3)-.5)*7.; float sand=.5+.34*pow(.5+.5*sin(ph),1.6)*(.4+.9*F(u,5.,2))+.13*(F(u,256.,3)-.5);
      float turf=.16*F(u,14.,6); turf=max(turf,blades(u,70.)*.62); turf=max(turf,blades(u+.31,96.)*.8); turf=max(turf,blades(u+.73,58.));
      gl_FragColor=vec4(rock,soil,sand,turf);
    }` }));
  renderer.setRenderTarget(rt); q.render(renderer); renderer.setRenderTarget(null); q.material.dispose(); q.dispose(); return rt.texture;
}
