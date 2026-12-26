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
  /** The player, kept visible by fading leaves in front of them; w is 1 while playing. */
  uFocus: { value: new THREE.Vector4() },
  uFine: { value: 1 },
  uAA: { value: 1 },
  uLPos: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, -99, 0, 1)) },
  uLCol: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
};
export const GLSL = /* glsl */ `
uniform float uTime,uDawn,uWind,uFogD,uFine,uAA; uniform vec3 uFog,uSunDir,uSun,uAmb,uEye; uniform vec4 uFocus;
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

/** The moon's shadow map, for shaders that light themselves. */
export const SH = { uShadow: { value: null as THREE.Texture | null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 } };
// Use plain texture() here: on Windows, textureLod() on a shadow map becomes an instruction that vertex shaders cannot run.
export const SHADOW_GLSL = /* glsl */ `
uniform sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
float sunlit(vec3 p){float r=1.;if(uShadowOn>.5){r=.7;vec3 s=(uShadowM*vec4(p,1.)).xyz;vec2 e=abs(s.xy-.5)*2.;float edge=smoothstep(.86,1.,max(e.x,e.y));
 if(edge<1.&&s.z<1.)r=mix(texture(uShadow,vec3(s.xy,s.z-.0012)),.7,edge);}return r;}
`;

export interface Glow { pos: THREE.Vector3; color: THREE.Color; power: number; range: number }
/** A fixed pool of point lights handed each frame to the most relevant glows, so shaders never recompile. */
export class LightPool {
  private pool: THREE.PointLight[] = [];
  constructor(scene: THREE.Scene) {
    for (let i = 0; i < LIGHTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 20, 1.6); this.pool.push(l); scene.add(l); }
  }
  /** On Ultra the first light, the player's own lantern, throws shadows. */
  shadows(on: boolean) { const l = this.pool[0]; if (l.castShadow === on) return; l.castShadow = on; const s = l.shadow; s.mapSize.set(1024, 1024); s.camera.near = 0.22; s.radius = 3; s.bias = -0.008; s.normalBias = 0.08; if (!on) s.dispose(); }
  assign(glows: Glow[], eye: THREE.Vector3) {
    const near = glows.map((g, i) => ({ g, d: i === 0 && g.power > 0 ? -999 : g.pos.distanceTo(eye) - g.range })).sort((a, b) => a.d - b.d);
    this.pool.forEach((l, i) => {
      const e = near[i];
      if (!e) { l.intensity = 0; U.uLCol.value[i].set(0, 0, 0); return; }
      const p = e.g.power * THREE.MathUtils.smoothstep(70 - Math.max(e.d, 0), 0, 25);
      l.position.copy(e.g.pos); l.color.copy(e.g.color); l.intensity = p * 13; l.distance = e.g.range;
      U.uLPos.value[i].set(e.g.pos.x, e.g.pos.y, e.g.pos.z, e.g.range);
      U.uLCol.value[i].set(e.g.color.r, e.g.color.g, e.g.color.b).multiplyScalar(p * 1.5);
    });
  }
}

/** Patch a built-in material: shared fog, plus optional wind sway, a fade near the camera and in front of the player, surface relief, and light through leaves. */
export function patch<T extends THREE.Material>(m: T, o: { wind?: boolean; dissolve?: boolean; frag?: string; rough?: string; relief?: string; leafy?: boolean; rim?: number; glow?: string } = {}): T {
  if (o.dissolve) m.alphaToCoverage = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.leafy ? SH : {});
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
      .replace('#include <common>', `#include <common>\n${GLSL}${o.leafy ? SHADOW_GLSL : ''}\nvarying vec3 vW;${o.relief ? `float relief(vec3 q){${o.relief}}` : ''}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${o.dissolve ? `vec3 ef=uFocus.xyz-uEye;float along=clamp(dot(vW-uEye,ef)/max(dot(ef,ef),.01),0.,.86)*uFocus.w;
        float seen=smoothstep(.55,1.5,distance(vW,uEye+ef*along))*smoothstep(1.5,3.1,distance(vW,uEye));if(seen<.02)discard;` : ''}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        ${o.dissolve ? 'if(uAA>.5)diffuseColor.a*=seen;else if(seen<h21(gl_FragCoord.xy*.37))discard;' : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${o.relief ? `if(uFine>.5){float rd=distance(vW,uEye);if(rd<40.){const float e=.02;float r0=relief(vW);vec3 gr=vec3(relief(vW+vec3(e,0,0))-r0,relief(vW+vec3(0,e,0))-r0,relief(vW+vec3(0,0,e))-r0)/e;
        vec3 vg=(viewMatrix*vec4(gr,0.)).xyz;vg-=normal*dot(vg,normal);normal=normalize(normal-vg*(1.-smoothstep(14.,40.,rd)));}}` : ''}`)
      .replace('#include <opaque_fragment>', `
        ${o.leafy ? `{vec3 vd=normalize(vW-uEye);float thru=pow(max(dot(vd,uSunDir),0.),4.);if(thru>.01)outgoingLight+=diffuseColor.rgb*vec3(1.1,1.2,.7)*uSun*thru*1.1*sunlit(vW);}` : ''}
        ${o.rim ? `{float fr=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);outgoingLight+=(diffuseColor.rgb*.6+.08)*(uSun*.55+uAmb*.35)*fr*(1.-.75*uDawn)*${o.rim.toFixed(2)};}` : ''}
        ${o.glow ? `outgoingLight+=${o.glow};` : ''}
        #include <opaque_fragment>`)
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
