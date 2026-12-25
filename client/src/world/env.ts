import * as THREE from 'three';

export const LIGHTS = 6;
/** Uniforms shared by every custom shader, updated once per frame. */
export const U = {
  uTime: { value: 0 },
  uDawn: { value: 0 },
  uWind: { value: 1 },
  uFog: { value: new THREE.Color() },
  uFogD: { value: 0.0125 },
  uSunDir: { value: new THREE.Vector3(-0.45, 0.62, -0.64).normalize() },
  uSun: { value: new THREE.Color() },
  uAmb: { value: new THREE.Color() },
  uEye: { value: new THREE.Vector3() },
  uLPos: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, -99, 0, 1)) },
  uLCol: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
};
export const GLSL = /* glsl */ `
uniform float uTime,uDawn,uWind,uFogD; uniform vec3 uFog,uSunDir,uSun,uAmb,uEye;
uniform vec4 uLPos[${LIGHTS}]; uniform vec3 uLCol[${LIGHTS}];
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float vfbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.07+13.1;a*=.5;}return s;}
vec3 lanterns(vec3 p){vec3 c=vec3(0);for(int i=0;i<${LIGHTS};i++){float d=distance(p,uLPos[i].xyz),r=uLPos[i].w;
 float w=clamp(1.-pow(d/r,4.),0.,1.);c+=uLCol[i]*w*w/(1.+d*d*.22);}return c;}
vec3 fogged(vec3 c,vec3 p){float d=distance(p,uEye);float f=1.-exp(-uFogD*uFogD*d*d);
 vec3 v=normalize(p-uEye);float s=pow(max(dot(v,uSunDir),0.),6.);
 return mix(c,uFog+uSun*s*.10,f);}
`;

export interface Glow { pos: THREE.Vector3; color: THREE.Color; power: number; range: number }
/** A fixed pool of point lights handed each frame to the most relevant glows, so shaders never recompile. */
export class LightPool {
  private pool: THREE.PointLight[] = [];
  constructor(scene: THREE.Scene) {
    for (let i = 0; i < LIGHTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 20, 1.6); this.pool.push(l); scene.add(l); }
  }
  assign(glows: Glow[], eye: THREE.Vector3) {
    const near = glows.map((g) => ({ g, d: g.pos.distanceTo(eye) - g.range })).sort((a, b) => a.d - b.d);
    this.pool.forEach((l, i) => {
      const e = near[i];
      if (!e) { l.intensity = 0; U.uLCol.value[i].set(0, 0, 0); return; }
      const p = e.g.power * THREE.MathUtils.smoothstep(70 - e.d, 0, 25);
      l.position.copy(e.g.pos); l.color.copy(e.g.color); l.intensity = p * 13; l.distance = e.g.range;
      U.uLPos.value[i].set(e.g.pos.x, e.g.pos.y, e.g.pos.z, e.g.range);
      U.uLCol.value[i].set(e.g.color.r, e.g.color.g, e.g.color.b).multiplyScalar(p * 1.5);
    });
  }
}

/** Patch a built-in material: shared fog, plus optional wind sway and a near-camera dissolve. */
export function patch<T extends THREE.Material>(m: T, o: { wind?: boolean; dissolve?: boolean; frag?: string } = {}): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL}\nvarying vec3 vW;${o.wind ? 'attribute float sway;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${o.wind ? `vec3 root=vec3(0);
        #ifdef USE_INSTANCING
          root=instanceMatrix[3].xyz;
        #endif
        float g=sin(uTime*.7+root.x*.06+root.z*.05)*.5+.5;
        transformed.x+=sway*uWind*(sin(uTime*1.3+root.x)*.10+g*.16);
        transformed.z+=sway*uWind*cos(uTime*1.1+root.z)*.09;
        transformed+=sway*uWind*.035*sin(uTime*4.+position.yzx*5.+root.x);` : ''}`)
      .replace('#include <fog_vertex>', `vec4 wq=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wq=instanceMatrix*wq;
        #endif
        vW=(modelMatrix*wq).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL}\nvarying vec3 vW;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${o.dissolve ? 'if(distance(vW,uEye)<mix(2.6,4.4,h21(gl_FragCoord.xy*.37)))discard;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.frag ?? ''}`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb=fogged(gl_FragColor.rgb,vW);');
  };
  m.customProgramCacheKey = () => JSON.stringify(o);
  return m;
}

/** Soft round sprite texture. */
export const glowTex = (() => {
  let t: THREE.Texture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,.55)');
    r.addColorStop(0.5, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return (t = new THREE.CanvasTexture(c));
  };
})();
export function glowSprite(color: THREE.ColorRepresentation, size: number, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size);
  return s;
}
