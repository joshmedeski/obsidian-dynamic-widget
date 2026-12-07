import {
  AdditiveBlending,
  type Blending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NormalBlending,
  RGBAFormat,
  ShaderMaterial,
  type IUniform,
} from "three";
import { type Galaxy, type Star, hashSeed, seededRandom } from "./area-galaxy";

const CLOUDS_PER_SQRT_STAR = 2;
const MAX_CLOUDS_PER_AREA = 40;
const MAX_CLOUDS = 320;
const CLOUD_SIZE_MIN = 0.6;
const CLOUD_SIZE_RANGE = 0.7;
const CLOUD_MIN_SIZE = 0.04;
const CLOUD_OPACITY = 0.12;
const DISC_CLOUDS = 280;
const DISC_CLOUD_SIZE = 0.1;
const DISC_OPACITY = 0.05;
const DISC_WARM = "#ffcf94";
const DISC_COOL = "#7fa6ff";
const DISC_AREA_TINT = 0.35;
const KNOT_SHARE = 0.12;
const KNOT_COLOR = "#ff5fb0";
const CORE_CLOUDS = 70;
const CORE_CLOUD_REACH = 14;
const CORE_CLOUD_SIZE = 0.35;
const CORE_CLOUD_OPACITY = 0.1;
const CORE_CLOUD_WARM = "#ffd28a";
const CORE_CLOUD_DEEP = "#e8925a";
const DUST_OPACITY = 0.3;
const DUST_COLOR = "#0b0806";
const CLOUD_NEAR_FADE = 0.6;
const TILE_PX = 256;

function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < 5; i++) {
    v += a * valueNoise(x, y, seed);
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 7.7;
    a *= 0.5;
  }
  return v;
}

function cloudAtlas(): DataTexture {
  const size = TILE_PX * 2;
  const pixels = new Uint8Array(size * size * 4);
  for (let tile = 0; tile < 4; tile++) {
    const ox = (tile % 2) * TILE_PX;
    const oy = Math.floor(tile / 2) * TILE_PX;
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const u = x / TILE_PX - 0.5;
        const v = y / TILE_PX - 0.5;
        const wx = fbm(u * 3 + 1.7, v * 3 + 9.2, tile + 1);
        const wy = fbm(u * 3 + 8.3, v * 3 + 2.8, tile + 1);
        const n = fbm(u * 4 + wx * 1.5, v * 4 + wy * 1.5, tile + 5);
        const r = Math.hypot(u, v) * 2;
        const falloff = Math.max(0, 1 - r) ** 1.6;
        const density = Math.max(0, Math.min(1, (n - 0.3) * 2.2)) * falloff;
        const i = ((oy + y) * size + ox + x) * 4;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
        pixels[i + 3] = Math.round(density * 255);
      }
    }
  }
  const texture = new DataTexture(pixels, size, size, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export function createClouds(
  galaxy: Galaxy,
  colorOf: (area: string) => string,
  placeGlsl: string,
  uniforms: Record<string, IUniform>,
) {
  const clusterByName = new Map(galaxy.clusters.map((c) => [c.name, c]));
  const byRoot = new Map<string, Star[]>();
  for (const star of galaxy.stars) {
    if (star.archived || star.kind !== "note" || !star.area) continue;
    const root = clusterByName.get(star.area)?.root;
    if (!root || clusterByName.get(root)?.archived) continue;
    const list = byRoot.get(root) ?? [];
    list.push(star);
    byRoot.set(root, list);
  }

  interface Cloud {
    star: Star;
    root: string;
    size: number;
    angle: number;
    tile: number;
  }
  const clouds: Cloud[] = [];
  for (const [root, stars] of byRoot) {
    const extent = Math.max(clusterByName.get(root)?.radius ?? 0, galaxy.radius * CLOUD_MIN_SIZE);
    const rand = seededRandom(hashSeed(`cloud:${root}`));
    const count = Math.min(MAX_CLOUDS_PER_AREA, Math.round(CLOUDS_PER_SQRT_STAR * Math.sqrt(stars.length)));
    for (let i = 0; i < count; i++) {
      clouds.push({
        star: stars[Math.floor(rand() * stars.length)],
        root,
        size: extent * (CLOUD_SIZE_MIN + CLOUD_SIZE_RANGE * rand()),
        angle: rand() * Math.PI * 2,
        tile: Math.floor(rand() * 4),
      });
    }
  }
  const kept = clouds.sort((a, b) => b.size - a.size).slice(0, MAX_CLOUDS);

  interface Quad {
    at: { x: number; y: number; z: number };
    size: number;
    angle: number;
    tile: number;
    color: string;
  }
  const atlas = cloudAtlas();
  const quadMesh = (quads: Quad[], opacity: number, blending: Blending, renderOrder: number) => {
    const n = quads.length * 4;
    const position = new Float32Array(n * 3);
    const center = new Float32Array(n * 3);
    const corner = new Float32Array(n * 2);
    const color = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const angle = new Float32Array(n);
    const tile = new Float32Array(n);
    const hidden = new Float32Array(n);
    const index: number[] = [];
    const tint = new Color();
    quads.forEach((quad, c) => {
      tint.setStyle(quad.color);
      CORNERS.forEach(([x, y], k) => {
        const v = c * 4 + k;
        position.set([quad.at.x, quad.at.y, quad.at.z], v * 3);
        corner.set([x, y], v * 2);
        color.set([tint.r, tint.g, tint.b], v * 3);
        size[v] = quad.size;
        angle[v] = quad.angle;
        tile[v] = quad.tile;
      });
      index.push(c * 4, c * 4 + 1, c * 4 + 2, c * 4, c * 4 + 2, c * 4 + 3);
    });
    const geometry = new BufferGeometry();
    geometry.setIndex(index);
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("aCenter", new BufferAttribute(center, 3));
    geometry.setAttribute("aCorner", new BufferAttribute(corner, 2));
    geometry.setAttribute("aColor", new BufferAttribute(color, 3));
    geometry.setAttribute("aSize", new BufferAttribute(size, 1));
    geometry.setAttribute("aAngle", new BufferAttribute(angle, 1));
    geometry.setAttribute("aTile", new BufferAttribute(tile, 1));
    const hiddenAttribute = new BufferAttribute(hidden, 1);
    geometry.setAttribute("aHidden", hiddenAttribute);
    const material = new ShaderMaterial({
      uniforms: { ...uniforms, uAtlas: { value: atlas }, uOpacity: { value: opacity } },
      vertexShader: /* glsl */ `
${placeGlsl}
uniform float uOpacity;
attribute vec2 aCorner;
attribute vec3 aColor;
attribute float aSize;
attribute float aAngle;
attribute float aTile;
attribute float aHidden;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (aHidden > 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float worldSize = aSize * length(modelMatrix[0].xyz);
  vec4 mv = modelViewMatrix * vec4(place(position), 1.0);
  float c = cos(aAngle);
  float s = sin(aAngle);
  mv.xy += mat2(c, -s, s, c) * aCorner * worldSize;
  gl_Position = projectionMatrix * mv;
  vUv = (aCorner * 0.5 + 0.5) * 0.5 + vec2(mod(aTile, 2.0), floor(aTile / 2.0)) * 0.5;
  vColor = aColor;
  vAlpha = uOpacity * uIntro * smoothstep(0.0, ${CLOUD_NEAR_FADE.toFixed(3)}, -mv.z / worldSize) * (1.0 - 0.8 * max(uSpot, uCollide));
}
`,
      fragmentShader: /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float a = texture2D(uAtlas, vUv).a * vAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vColor, a);
}
`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    return { mesh, hidden, hiddenAttribute };
  };

  const gas = quadMesh(
    kept.map((cloud) => ({ at: cloud.star, size: cloud.size, angle: cloud.angle, tile: cloud.tile, color: colorOf(cloud.root) })),
    CLOUD_OPACITY,
    AdditiveBlending,
    -0.5,
  );
  const dustRand = seededRandom(hashSeed("dust"));
  const dust = quadMesh(
    galaxy.dust.map((d) => ({ at: d, size: d.size, angle: dustRand() * Math.PI * 2, tile: Math.floor(dustRand() * 4), color: DUST_COLOR })),
    DUST_OPACITY,
    NormalBlending,
    1,
  );
  const discStars = galaxy.stars.filter((s) => !s.archived && s.area !== null && (s.kind === "note" || s.kind === "day"));
  const discRand = seededRandom(hashSeed("disc"));
  const warm = new Color(DISC_WARM);
  const cool = new Color(DISC_COOL);
  const disc = quadMesh(
    discStars.length === 0
      ? []
      : Array.from({ length: DISC_CLOUDS }, () => {
          const star = discStars[Math.floor(discRand() * discStars.length)];
          return {
            at: star,
            size: galaxy.radius * DISC_CLOUD_SIZE * (0.6 + 0.8 * discRand()),
            angle: discRand() * Math.PI * 2,
            tile: Math.floor(discRand() * 4),
            color: discRand() < KNOT_SHARE
              ? KNOT_COLOR
              : warm
                  .clone()
                  .lerp(cool, star.rank)
                  .lerp(new Color(colorOf(star.area ?? "")), DISC_AREA_TINT)
                  .getStyle(),
          };
        }),
    DISC_OPACITY,
    AdditiveBlending,
    -0.6,
  );
  const coreRand = seededRandom(hashSeed("core-clouds"));
  const coreReach = (galaxy.core || galaxy.radius * 0.05) * CORE_CLOUD_REACH;
  const coreTint = new Color(CORE_CLOUD_WARM);
  const coreClouds = quadMesh(
    Array.from({ length: CORE_CLOUDS }, () => {
      const a = coreRand() * Math.PI * 2;
      const r = Math.sqrt(coreRand()) * coreReach;
      return {
        at: { x: r * Math.sin(a), y: (coreRand() - 0.5) * coreReach * 0.08, z: r * Math.cos(a) },
        size: coreReach * CORE_CLOUD_SIZE * (0.6 + 0.8 * coreRand()),
        angle: coreRand() * Math.PI * 2,
        tile: Math.floor(coreRand() * 4),
        color: coreTint.clone().lerp(new Color(CORE_CLOUD_DEEP), coreRand() * (r / coreReach)).getStyle(),
      };
    }),
    CORE_CLOUD_OPACITY,
    AdditiveBlending,
    -0.62,
  );
  const mesh = new Group();
  mesh.add(disc.mesh, coreClouds.mesh, gas.mesh);

  return {
    mesh,
    dust: dust.mesh,
    showOnly(root: string | null) {
      kept.forEach((cloud, c) => {
        gas.hidden.fill(root !== null && cloud.root !== root ? 1 : 0, c * 4, c * 4 + 4);
      });
      gas.hiddenAttribute.needsUpdate = true;
      dust.mesh.visible = root === null;
      disc.mesh.visible = root === null;
      coreClouds.mesh.visible = root === null;
    },
    dispose() {
      for (const m of [gas.mesh, dust.mesh, disc.mesh, coreClouds.mesh]) {
        m.geometry.dispose();
        (m.material as ShaderMaterial).dispose();
      }
      atlas.dispose();
    },
  };
}
