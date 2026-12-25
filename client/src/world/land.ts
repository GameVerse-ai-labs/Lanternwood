/** Terrain mesh, lake, grass and sky. */
import * as THREE from 'three';
import { LAYOUT } from '../layout.ts';
import { GLSL, SH, SHADOW_GLSL, U, patch } from './env.ts';
import { fbm, height, inClearing, noise, smooth, trail, clamp } from './ground.ts';

const SIZE = 440, SEG = 320, MAP = SEG + 1;

export function buildLand() {
  const group = new THREE.Group();
  const pos = new Float32Array(MAP * MAP * 3), col = new Float32Array(MAP * MAP * 3), idx: number[] = [];
  const data = new Uint16Array(MAP * MAP * 4), half = THREE.DataUtils.toHalfFloat;
  const moss = new THREE.Color('#33492a'), moss2 = new THREE.Color('#4d5f2e'), dirt = new THREE.Color('#5a4631'),
    rock = new THREE.Color('#565a5c'), sand = new THREE.Color('#5d5744'), c = new THREE.Color();
  for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
    const x = (i / SEG - 0.5) * SIZE, z = (j / SEG - 0.5) * SIZE, k = j * MAP + i, h = height(x, z);
    const slope = Math.hypot(height(x + 0.8, z) - h, height(x, z + 0.8) - h) / 0.8, t = trail(x, z);
    c.copy(moss).lerp(moss2, fbm(x / 11, z / 11, 3)).lerp(dirt, clamp(t * 0.9 + (noise(x / 5, z / 5) > 0.72 ? 0.35 : 0)));
    c.lerp(rock, smooth(0.65, 1.15, slope)).lerp(sand, 1 - smooth(0.05, 0.9, h));
    pos.set([x, h, z], k * 3); col.set([c.r, c.g, c.b], k * 3);
    const far = Math.hypot(x, z) > 175;
    const grass = far || h < 0.35 ? 0 : (1 - t) * (1 - smooth(0.5, 0.9, slope)) * (0.35 + fbm(x / 13 + 7, z / 13, 2)) * (inClearing(x, z) ? 0.75 : 1);
    data.set([half(h), half(clamp(grass)), half(t), half(1)], k * 4);
    if (i < SEG && j < SEG) { const a = k, b = k + 1, d = k + MAP, e = d + 1; idx.push(a, d, b, b, d, e); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), {
    relief: 'return vfbm(q.xz*3.1)*.11+vnoise(q.xz*13.)*.018+smoothstep(.62,.9,vnoise(q.xz*6.3+4.))*.03;',
    rough: 'float wet=smoothstep(.0,.05,vColor.r-vColor.g)*smoothstep(.46,.66,vfbm(vW.xz*.55+7.));roughnessFactor=mix(roughnessFactor,.24,wet*uFine);diffuseColor.rgb*=1.-.45*wet*uFine;',
    frag: `float n1=vfbm(vW.xz*1.7),n2=vnoise(vW.xz*9.),n3=vnoise(vW.xz*31.);
      diffuseColor.rgb*=.55+.6*n1+.25*n2*n3;
      float leaf=smoothstep(.74,.8,vnoise(vW.xz*5.+n1*3.))*smoothstep(.45,.6,vnoise(vW.xz*.35));
      diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.16,.075,.03),vec3(.22,.13,.04),n3),leaf*.75);`,
  });
  const land = new THREE.Mesh(geo, mat); land.receiveShadow = true; group.add(land);

  const map = new THREE.DataTexture(data, MAP, MAP, THREE.RGBAFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  const water = buildWater(map);
  const sky = buildSky(); group.add(water, sky);
  return { group, map, water, sky };
}

export const MAPFN = `uniform sampler2D uMap; vec4 land(vec2 p){return textureLod(uMap,(p/${SIZE.toFixed(1)}+.5)*${(SEG / MAP).toFixed(6)}+${(0.5 / MAP).toFixed(6)},0.);}`;

function buildWater(map: THREE.Texture) {
  const { lake } = LAYOUT;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...U, uMap: { value: map }, uMirror: { value: null }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } },
    vertexShader: `varying vec3 vP;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `${GLSL}${MAPFN} varying vec3 vP; uniform sampler2D uMirror; uniform mat4 uMirrorM; uniform float uMirrorOn;
      float wave(vec2 p){return vfbm(p*.55+uTime*vec2(.09,.06))+.45*vfbm(p*1.7-uTime*vec2(.13,-.10));}
      void main(){
        float depth=-land(vP.xz).r; float e=.12; float w0=wave(vP.xz);
        vec3 n=normalize(vec3((w0-wave(vP.xz+vec2(e,0)))/e*.22,1.,(w0-wave(vP.xz+vec2(0,e)))/e*.22));
        vec3 v=normalize(uEye-vP); float fr=.04+.96*pow(1.-max(dot(v,n),0.),4.);
        vec3 r=reflect(-v,n); float up=clamp(r.y,0.,1.);
        vec3 sky=mix(uFog*1.5,mix(vec3(.012,.03,.075),vec3(.30,.42,.62),uDawn),pow(up,.55));
        float edge=smoothstep(.12,.34,up+.08*vnoise(vec2(atan(r.x,r.z)*26.,1.)));
        sky*=mix(.28,1.,edge);
        if(uMirrorOn>.5){vec4 q=uMirrorM*vec4(vP,1.);vec2 s=q.xy/q.w+n.xz*vec2(.10,.22)*smoothstep(0.,.6,depth);
          sky=(texture2D(uMirror,s).rgb*2.+texture2D(uMirror,s+vec2(0,.006)).rgb+texture2D(uMirror,s-vec2(0,.006)).rgb)*.25;fr=clamp(fr*1.25+.10,0.,1.);}
        vec3 c=mix(mix(vec3(.01,.045,.055),vec3(.04,.13,.12),uDawn),sky,fr);
        c+=uSun*pow(max(dot(r,uSunDir),0.),260.)*3.;
        c+=lanterns(vP)*vec3(.10)+lanterns(vP+vec3(r.x,0.,r.z)*3.)*.10;
        float foam=smoothstep(.22,.0,depth+.10*sin(uTime*.9+w0*9.))*smoothstep(-.05,.05,depth);
        c+=foam*(uAmb+uSun*.3)*.5;
        gl_FragColor=vec4(fogged(c,vP),clamp(smoothstep(-.02,.75,depth)*.93+foam*.3,0.,1.));
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(lake.r + 18, 48).rotateX(-Math.PI / 2), m);
  mesh.position.set(lake.x, 0, lake.z); mesh.renderOrder = 1;
  return mesh;
}

function buildSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: U,
    vertexShader: `varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}`,
    fragmentShader: `${GLSL} varying vec3 vD;
      float stars(vec2 p,float s){vec2 i=floor(p*s),f=fract(p*s)-.5;float h=h21(i);vec2 o=(vec2(h21(i+3.1),h21(i+7.7))-.5)*.7;
        return smoothstep(.09,.0,length(f-o))*step(.86,h)*(.6+.4*sin(uTime*(1.+h*3.)+h*50.))*h21(i+1.7);}
      void main(){vec3 d=normalize(vD);float y=max(d.y,0.);
        vec3 night=mix(vec3(.035,.085,.14),vec3(.006,.013,.042),pow(y,.5));
        vec3 dawn=mix(vec3(1.05,.56,.32),vec3(.20,.36,.66),pow(y,.45));
        vec3 c=mix(night,dawn,uDawn);
        vec2 sp=d.xz/(1.+y)*1.6;
        c+=(stars(sp,60.)*1.6+stars(sp+4.,110.))*vec3(.8,.9,1.)*(1.-uDawn)*smoothstep(.04,.3,y);
        float mw=vfbm(sp*2.3+vec2(sp.y*1.4,0.));c+=vec3(.05,.06,.11)*pow(mw,3.)*2.*(1.-uDawn)*exp(-pow(sp.x+sp.y*.6,2.)*5.);
        float a=atan(d.x,d.z),cur=vfbm(vec2(a*3.+uTime*.02,uTime*.03));
        float band=exp(-pow((y-.30-cur*.22)*7.,2.))*(.45+.55*vnoise(vec2(a*34.+cur*9.,uTime*.25)))*smoothstep(-.35,.7,sin(a+1.2));
        c+=mix(vec3(.05,.55,.36),vec3(.34,.20,.62),smoothstep(.3,.62,y))*band*.42*(1.-uDawn);
        float s=dot(d,uSunDir);float disc=smoothstep(.99915,.9994,s);
        float cr=vfbm(d.xy*38.);
        c+=mix(vec3(.85,.93,1.)*(.65+.5*cr),vec3(3.2,2.2,1.2),uDawn)*disc*1.7;
        c+=uSun*(pow(max(s,0.),420.)*.55+pow(max(s,0.),26.)*.10);
        float cl=smoothstep(.48,.85,vfbm(sp*2.6+uTime*.006));
        c=mix(c,mix(vec3(.035,.06,.10),vec3(1.1,.66,.50),uDawn),cl*.5*smoothstep(.02,.3,y));
        c=mix(uFog,c,smoothstep(-.02,.20,d.y));
        gl_FragColor=vec4(c,1.);}`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m);
  s.frustumCulled = false; s.renderOrder = -10;
  return s;
}

export function buildGrass(map: THREE.Texture, count: number) {
  const uP = { value: 58 }, g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -0.9, 0.3, 0, 0.9, 0.3, 0, -0.62, 0.62, 0, 0.62, 0.62, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const a = new Float32Array(count * 4);
  for (let i = 0; i < a.length; i++) a[i] = Math.random();
  g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = count;
  const uCenter = { value: new THREE.Vector3() }, uBody = { value: new THREE.Vector3() };
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...U, ...SH, uMap: { value: map }, uCenter, uBody, uP },
    vertexShader: `${GLSL}${SHADOW_GLSL}${MAPFN} attribute vec4 aR; uniform vec3 uCenter,uBody; uniform float uP; varying vec3 vP; varying float vT,vK,vF,vS,vX;
      void main(){
        vec2 p=uCenter.xz+mod(aR.xy*uP-uCenter.xz+uP*.5,uP)-uP*.5;
        vec4 L=land(p); float d=distance(p,uCenter.xz); float keep=step(aR.z*.95,L.g)*smoothstep(uP*.5,uP*.5-11.,d);
        float clump=vnoise(p*.45); vF=step(.982,aR.w)*step(.4,clump)*step(uP,80.);
        float lush=smoothstep(60.,90.,uP); float H=(.22+.62*aR.z*clump+.16*aR.w)*(1.+lush*(.15+.75*smoothstep(.45,.8,vnoise(p*.16+31.))))*keep*(1.+vF*.35)*smoothstep(.7,2.6,distance(vec3(p.x,L.r,p.y),uEye)); float t=position.y;
        float a=aR.w*6.283; vec2 dir=vec2(cos(a),sin(a));
        vec3 q=vec3(p.x,L.r-.03,p.y); q.xz+=dir*position.x*(.021+.012*aR.z)*(1.+d*.035)*keep;
        float gust=vnoise(p*.10+uTime*vec2(.42,.30));
        vec2 lean=dir.yx*(.12+.3*aR.z)+vec2(.75,.45)*(gust-.25)*.75*uWind+.05*uWind*sin(uTime*3.+a*9.);
        vec2 off=p-uBody.xz; float push=smoothstep(1.15,.15,length(off))*step(abs(L.r-uBody.y),1.2); lean+=normalize(off+.001)*push*1.7;
        q.xz+=lean*t*t*H; q.y+=t*H*(1.-.35*min(dot(lean,lean),1.6));
        vP=q; vT=t; vK=clump*.6+aR.z*.4; vX=position.x; vS=sunlit(vec3(p.x,L.r+.15+H*t*.6,p.y)); gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);
      }`,
    fragmentShader: `${GLSL} varying vec3 vP; varying float vT,vK,vF,vS,vX;
      void main(){
        vec3 c=mix(vec3(.030,.055,.018),mix(vec3(.11,.19,.045),vec3(.24,.25,.07),vK),vT);
        vec3 v=normalize(vP-uEye); float thru=pow(max(dot(v,uSunDir),0.),3.);
        c*=1.-.28*smoothstep(.55,0.,abs(vX))*(1.-vT*.5); float ao=mix(.42,1.,smoothstep(0.,.65,vT));
        vec3 l=uAmb*(.55+.5*vT)*ao+uSun*(.24+.46*vT+thru*1.7*vT)*mix(.12,1.15,vS)*ao+lanterns(vP)*(.35+.65*vT);
        c*=l; float bloom=vF*smoothstep(.78,.92,vT); c=mix(c,mix(vec3(.45,.75,1.3),vec3(1.2,.8,.5),uDawn),bloom*.85);
        gl_FragColor=vec4(fogged(c,vP),1.);
      }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return { mesh, setCount: (n: number, size: number) => { g.instanceCount = Math.min(n, count); uP.value = size; }, follow(center: THREE.Vector3, body: THREE.Vector3) { uCenter.value.copy(center); uBody.value.copy(body); } };
}

/** Fireflies and drifting motes that wrap around the viewer. */
export function buildMotes(map: THREE.Texture, count: number) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(count * 4);
  for (let i = 0; i < a.length; i++) a[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aR', new THREE.BufferAttribute(a, 4));
  const uPx = { value: 1 };
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, uMap: { value: map }, uPx },
    vertexShader: `${GLSL}${MAPFN} attribute vec4 aR; uniform float uPx; varying float vA; varying vec3 vC;
      void main(){ float t=uTime*(.15+.2*aR.w); vec2 o=aR.xy*64.+vec2(sin(t*2.+aR.z*30.),cos(t*1.7+aR.w*40.))*2.2;
        vec2 p=uEye.xz+mod(o-uEye.xz+32.,64.)-32.; float fly=step(.35,aR.w);
        float y=max(land(p).r,0.)+mix(aR.z*9.,.35+aR.z*2.4,fly)+sin(t*3.+aR.x*20.)*.45;
        float blink=pow(.5+.5*sin(uTime*(.8+aR.z)+aR.y*60.),4.);
        vA=mix(.10,blink,fly)*smoothstep(32.,22.,distance(p,uEye.xz)); vC=mix(vec3(.6,.75,1.),mix(vec3(.75,1.,.32),vec3(1.,.8,.45),aR.x),fly)*mix(1.,2.2,fly);
        vec4 q=viewMatrix*vec4(p.x,y,p.y,1.); vA*=smoothstep(1.5,5.,-q.z); gl_Position=projectionMatrix*q; gl_PointSize=uPx*mix(26.,62.,fly)*(.6+.6*aR.z)/max(-q.z,1.); }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){float d=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,0.,d);gl_FragColor=vec4(vC*(a*a*.35+smoothstep(.3,.0,d))*vA,1.);}`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 3;
  return { points: p, setScale: (s: number) => { uPx.value = s; } };
}
