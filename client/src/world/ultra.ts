/** The Ultra renderer: moonbeams through ground mist, contact shading, lake reflections and sky light on shiny surfaces. */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { LAYOUT } from '../layout.ts';
import { GLSL, SH, SHADOW_GLSL, U } from './env.ts';
import { MAPFN } from './land.ts';

const VERT = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const DEPTH = /* glsl */ `uniform sampler2D tDepth; uniform mat4 uInv; uniform vec2 uNF; varying vec2 v;
  float raw(vec2 p){return textureLod(tDepth,p,0.).r;}
  float lin(float d){return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x));}
  vec3 at(vec2 p,float d){vec4 w=uInv*vec4(vec3(p,d)*2.-1.,1.);return w.xyz/w.w;}
  float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`;

/** Replaces the plain scene pass: draws the scene once, then adds air and contact shading from its depth. */
export class CinematicPass extends Pass {
  private scene: THREE.Scene; private camera: THREE.PerspectiveCamera;
  private main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private air = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private ao = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private quad = new FullScreenQuad();
  private airMat: THREE.ShaderMaterial; private aoMat: THREE.ShaderMaterial; private mixMat: THREE.ShaderMaterial;
  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, map: THREE.Texture) {
    super(); this.scene = scene; this.camera = camera;
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); this.main.depthTexture = depth;
    const cam = { tDepth: { value: depth }, uInv: { value: new THREE.Matrix4() }, uNF: { value: new THREE.Vector2(camera.near, camera.far) } };
    const mat = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms: { ...cam, ...uniforms }, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });
    this.airMat = mat({ ...U, ...SH, uMap: { value: map } }, `${GLSL}${SHADOW_GLSL}${MAPFN}${DEPTH}
      void main(){
        float d=raw(v); vec3 end=at(v,d),ray=end-uEye; float far=length(ray); ray/=far; far=min(far,78.);
        const int N=32; float c=dot(ray,uSunDir),g=.62,phase=(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.25+.10;
        vec3 sum=vec3(0); float T=1.,j=ign(gl_FragCoord.xy),prev=0.;
        for(int i=0;i<N;i++){
          float a=(float(i)+j)/float(N),s=far*a*a,step=s-prev; prev=s; vec3 p=uEye+ray*s;
          float h=p.y-max(land(p.xz).r,0.);
          float roll=vnoise(p.xz*.075+vec2(uTime*.05,uTime*.03))*.65+vnoise(p.xz*.21-uTime*.04+p.y*.3)*.35;
          float rho=.0016+.046*exp(-max(h,0.)*.95)*smoothstep(.34,.85,roll)+.0030*exp(-max(h,0.)*.16);
          rho*=mix(1.,.75,uDawn);
          float sh=sunlit(p);vec3 l=uSun*phase*mix(2.3,.95,uDawn)*sh*sh+uAmb*.022+lanterns(p)*.34;
          float t=exp(-rho*step); sum+=T*(1.-t)*l; T*=t;
        }
        gl_FragColor=vec4(sum,T);
      }`);
    this.aoMat = mat({ uAspect: { value: new THREE.Vector2(1, 1) } }, `${DEPTH} uniform vec2 uAspect;
      void main(){
        float d=raw(v); if(d>=.99999){gl_FragColor=vec4(1);return;} float z=lin(d); if(z>60.){gl_FragColor=vec4(1);return;}
        vec2 px=1./vec2(textureSize(tDepth,0)); vec3 p=at(v,d);
        vec2 ex=vec2(px.x*2.,0),ey=vec2(0,px.y*2.); vec3 r=at(v+ex,raw(v+ex))-p,l=p-at(v-ex,raw(v-ex)),u=at(v+ey,raw(v+ey))-p,b=p-at(v-ey,raw(v-ey));
        vec3 n=normalize(cross(dot(r,r)<dot(l,l)?r:l,dot(u,u)<dot(b,b)?u:b));
        float R=1.15,s=0.,phi=ign(gl_FragCoord.xy)*6.283; vec2 rad=uAspect*R/z;
        for(int i=0;i<16;i++){ float k=(float(i)+.5)/16.,a=float(i)*2.39996+phi; vec2 q=v+vec2(cos(a),sin(a))*rad*k;
          vec3 w=at(q,raw(q))-p; float m=dot(w,w); s+=max(dot(w,n)-.02-.002*z,0.)/(m+.06)*step(m,R*R*2.); }
        float o=clamp(1.-s*.135,0.,1.); gl_FragColor=vec4(vec3(mix(o,1.,smoothstep(35.,60.,z))),1.);
      }`);
    this.mixMat = mat({ tMain: { value: this.main.texture }, tAir: { value: this.air.texture }, tAo: { value: this.ao.texture }, uHalf: { value: new THREE.Vector2() } }, `${DEPTH} uniform sampler2D tMain,tAir,tAo; uniform vec2 uHalf;
      void main(){
        float z=lin(raw(v)),W=0.,A=0.; vec4 air=vec4(0); vec2 base=(floor(v*uHalf-.5)+.5)/uHalf;
        for(int y=-1;y<3;y++)for(int x=-1;x<3;x++){ vec2 q=base+vec2(x,y)/uHalf; float w=1./(.02+abs(lin(raw(q))-z)/z); air+=textureLod(tAir,q,0.)*w; A+=textureLod(tAo,q,0.).r*w; W+=w; }
        vec3 c=texture2D(tMain,v).rgb; float lum=dot(c,vec3(.3,.6,.1)); A=mix(A/W,1.,smoothstep(.5,1.6,lum)); air/=W;
        gl_FragColor=vec4(c*A*air.a+air.rgb,1.);
      }`);
  }
  override setSize(w: number, h: number) {
    const a = Math.max(1, w >> 1), b = Math.max(1, h >> 1); this.main.setSize(w, h); this.air.setSize(a, b); this.ao.setSize(a, b); this.mixMat.uniforms.uHalf.value.set(a, b);
  }
  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    const cam = this.camera; renderer.setRenderTarget(this.main); renderer.clear(); renderer.render(this.scene, cam);
    (this.mixMat.uniforms.uInv.value as THREE.Matrix4).multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    this.aoMat.uniforms.uAspect.value.set(cam.projectionMatrix.elements[0] / 2, cam.projectionMatrix.elements[5] / 2);
    for (const [m, t] of [[this.airMat, this.air], [this.aoMat, this.ao], [this.mixMat, writeBuffer]] as const) { this.quad.material = m; renderer.setRenderTarget(t); this.quad.render(renderer); }
  }
  /** Stand-ins for the full-screen steps, so their shaders can be prepared ahead of time. */
  steps() { const g = new THREE.Group(), q = new THREE.PlaneGeometry(2, 2); for (const m of [this.airMat, this.aoMat, this.mixMat]) g.add(new THREE.Mesh(q, m)); return g; }
  /** Give back the large buffers when another quality level is chosen. */
  release() { this.setSize(1, 1); }
}

/** Renders the forest upside down into a texture that the lake reads. */
export class LakeMirror {
  private rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private cam = new THREE.PerspectiveCamera(); private frustum = new THREE.Frustum(); private m = new THREE.Matrix4(); private eye = new THREE.Vector3();
  private ball = new THREE.Sphere(new THREE.Vector3(LAYOUT.lake.x, 0, LAYOUT.lake.z), LAYOUT.lake.r + 8);
  private water: Record<string, THREE.IUniform>; private hide: THREE.Object3D[];
  constructor(water: THREE.Mesh, hide: THREE.Object3D[]) { this.water = (water.material as THREE.ShaderMaterial).uniforms; this.hide = [water, ...hide]; this.water.uMirror.value = this.rt.texture; }
  off() { this.water.uMirrorOn.value = 0; this.rt.setSize(1, 1); }
  setSize(w: number, h: number) { this.rt.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1)); }
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld(); this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const seen = this.frustum.intersectsSphere(this.ball) && this.ball.distanceToPoint(camera.position) < 90; this.water.uMirrorOn.value = seen ? 1 : 0; if (!seen) return;
    const c = this.cam, p = camera.position, look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    c.position.set(p.x, -p.y, p.z); c.up.set(0, 1, 0).applyQuaternion(camera.quaternion); c.up.y *= -1; c.lookAt(p.x + look.x, -p.y - look.y, p.z + look.z);
    c.far = camera.far; c.near = camera.near; c.updateMatrixWorld(); c.projectionMatrix.copy(camera.projectionMatrix);
    const tm = this.water.uMirrorM.value as THREE.Matrix4; tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // Tilt the near plane onto the water so nothing below it is mirrored.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(c.matrixWorldInverse), e = c.projectionMatrix.elements, k = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const q = new THREE.Vector4((Math.sign(k.x) + e[8]) / e[0], (Math.sign(k.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); k.multiplyScalar(2 / k.dot(q)); e[2] = k.x; e[6] = k.y; e[10] = k.z + 1; e[14] = k.w;
    const was = this.hide.map((o) => o.visible); this.hide.forEach((o) => (o.visible = false)); this.eye.copy(U.uEye.value); const focus = U.uFocus.value.w; U.uEye.value.copy(c.position); U.uFocus.value.w = 0;
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, c);
    this.hide.forEach((o, i) => (o.visible = was[i])); U.uEye.value.copy(this.eye); U.uFocus.value.w = focus;
  }
}

/** Soft reflections of the sky for metal, crystal and wet ground, refreshed as dawn breaks. */
export class SkyLight {
  private pmrem: THREE.PMREMGenerator; private rt: THREE.WebGLRenderTarget | null = null; private scene = new THREE.Scene(); private at = -1;
  constructor(renderer: THREE.WebGLRenderer, sky: THREE.Mesh) { this.pmrem = new THREE.PMREMGenerator(renderer); const s = new THREE.Mesh(sky.geometry, sky.material); s.frustumCulled = false; this.scene.add(s); }
  update(scene: THREE.Scene, dawn: number) {
    if (this.rt && Math.abs(dawn - this.at) < 0.05 && (dawn === this.at || (dawn > 0 && dawn < 1))) return;
    const old = this.rt; this.rt = this.pmrem.fromScene(this.scene, 0.02, 0.1, 100); this.at = dawn; scene.environment = this.rt.texture; scene.environmentIntensity = 0.55; old?.dispose();
  }
  off(scene: THREE.Scene) { scene.environment = null; this.rt?.dispose(); this.rt = null; }
}

/** The graphics card's name, for the menu and feedback. */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return name.replace(/^ANGLE \((?:[^,]+, )?/, '').replace(/ Direct3D.*| \(0x.*|, D3D.*|\)$/g, '');
}
