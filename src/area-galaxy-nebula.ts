import {
  BackSide,
  CubeCamera,
  HalfFloatType,
  Mesh,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from "three";

const NEBULA_SEED = 7.3;
const NEBULA_RESOLUTION = 1024;
const NEBULA_STRENGTH = 1;

const DIRECTION_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BAKE_FRAGMENT = /* glsl */ `
varying vec3 vDir;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 p = d * 2.2 + ${NEBULA_SEED.toFixed(3)};
  vec3 q = vec3(fbm(p), fbm(p + 5.2), fbm(p + 9.7));
  float n = fbm(p + 2.5 * q);
  float wisp = pow(smoothstep(0.45, 0.8, fbm(p * 3.0 + 4.0 * q)), 2.0);

  float side = dot(d, normalize(vec3(0.6, 0.35, -0.7))) * 0.5 + 0.5;
  float t = clamp(side * 0.8 + (n - 0.5) * 0.9, 0.0, 1.0);
  vec3 deep = vec3(0.020, 0.024, 0.040);
  vec3 purple = vec3(0.22, 0.09, 0.32);
  vec3 navy = vec3(0.05, 0.10, 0.24);
  vec3 teal = vec3(0.10, 0.48, 0.46);
  vec3 tint = t < 0.5 ? mix(purple, navy, t * 2.0) : mix(navy, teal, (t - 0.5) * 2.0);

  float cloud = smoothstep(0.48, 0.85, n);
  float glow = smoothstep(0.4, 1.0, side);
  vec3 col = deep + tint * (0.02 + 0.12 * glow + 0.5 * cloud * cloud) + tint * wisp * 0.25;
  gl_FragColor = vec4(col * ${NEBULA_STRENGTH.toFixed(3)}, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
uniform samplerCube uSky;
varying vec3 vDir;
void main() {
  vec3 c = textureCube(uSky, normalize(vDir)).rgb;
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(c + (grain - 0.5) / 255.0, 1.0);
}
`;

export function createNebula(renderer: WebGLRenderer, radius: number) {
  const target = new WebGLCubeRenderTarget(NEBULA_RESOLUTION, { type: HalfFloatType });
  const bakeGeometry = new SphereGeometry(5, 64, 32);
  const bakeMaterial = new ShaderMaterial({
    vertexShader: DIRECTION_VERTEX,
    fragmentShader: BAKE_FRAGMENT,
    side: BackSide,
  });
  const bakeScene = new Scene();
  bakeScene.add(new Mesh(bakeGeometry, bakeMaterial));
  new CubeCamera(0.1, 10, target).update(renderer, bakeScene);
  bakeGeometry.dispose();
  bakeMaterial.dispose();

  const mesh = new Mesh(
    new SphereGeometry(radius, 64, 32),
    new ShaderMaterial({
      uniforms: { uSky: { value: target.texture } },
      vertexShader: DIRECTION_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: BackSide,
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return {
    mesh,
    dispose() {
      mesh.geometry.dispose();
      mesh.material.dispose();
      target.dispose();
    },
  };
}
