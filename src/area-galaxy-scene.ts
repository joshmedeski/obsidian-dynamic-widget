import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  SRGBColorSpace,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type WebGLRenderer,
} from "three";
import {
  type Cluster,
  type Collision,
  type Galaxy,
  type GalaxyArea,
  type GalaxyNote,
  type Star,
  type Vec3,
  clusterLabel,
  collisionName,
  collisionPoint,
  SWIRL_SPEED,
  hashSeed,
  layoutGalaxy,
  liftLightness,
  seededRandom,
  swirl,
} from "./area-galaxy";
import { createClouds } from "./area-galaxy-clouds";
import { createNebula } from "./area-galaxy-nebula";

export type GalaxyDataNote = GalaxyNote & { title: string; icon?: string; person?: boolean };

export interface GalaxyData {
  areas: (GalaxyArea & { color: string | null; path: string; icon?: string | null })[];
  notes: GalaxyDataNote[];
  links: [number, number][];
  labelIcons?: Record<string, string>;
}

export const BACKGROUND = 0x05060a;
export const NORTH_STAR_COLOR = "#ffd36b";
export const WORLD_PER_SIZE = 3;
export const FLY_SECONDS = 1.1;
export const SKY_DISTANCE = 8;
export const ISO_ELEVATION = Math.atan(1 / Math.SQRT2);
export const ISO_AZIMUTH = Math.PI / 4;
const BRAIN_COLOR = "#d6e6ff";
const DAY_COLOR = "#f3e6cf";
const HALO_COLOR = "#a9b1c6";
const SKY_STARS = 3000;
const SKY_TINTS = ["#ffffff", "#cdd9ff", "#ffe9c9", "#d9e4ff"];
const MIN_POINT_PX = 3;
const LIGHTEN = 0.3;
const HUE_JITTER = 0.08;
const SATURATION_JITTER = 0.6;
const LIGHTNESS_JITTER = 0.12;
const BRIGHTNESS_JITTER = 0.45;
const SIZE_JITTER = 0.35;
const HOT_CORE = 0.35;
const ARCHIVE_GREY = "#8a90a0";
const ARCHIVE_FADE = 0.6;
const ARCHIVE_BRIGHTNESS = 0.5;
const NORTH_SPRITE_SCALE = 4;
const CORE_GLOW_CORES = 7;
const BULGE_CORES = 34;
const BULGE_COLOR = "255, 205, 130";
const BULGE_OPACITY = 0.55;
const UNDERGLOW_SPAN = 1.6;
const UNDERGLOW_OPACITY = 0.14;
const CORE_GLOW_COLOR = "255, 214, 160";
const BRIDGE_OPACITY = 0.18;
const PERSON_MIN_BACKLINKS = 25;
const PERSON_MIN_HALO = 0.15;
const PERSON_SECOND_ORBIT = 0.75;
const HALO_ROOM = 1;
const AREA_ROOM = 1.8;
const MAX_MOONS = 8;
export const INTRO_SECONDS = 3.5;
export const LABEL_STAGGER_MS = 400;
const REVEAL_SPAN = 0.15;
const RECENT_DAYS = 3;
const RECENT_GROW = 0.6;
const TINT = 0.18;
const WARM = "#ffcf8a";
const COOL = "#9fc0ff";
const SPOT_DIM = 0.2;
const SPOT_GROW = 2.5;
const SPOT_EASE = 0.08;
const SPARE_STARS = 500;
const COLLISION_COLOR = "#ff7ac8";
const COLLISION_RGB = "255, 122, 200";
const COLLIDE_DIM = 0.15;
const COLLIDE_GROW = 1.6;
const COLLIDE_TINT = 0.7;
const COLLIDE_EASE = 0.06;
const STREAM_PER_NOTE = 2;
const STREAM_MIN = 3;
const STREAM_MAX = 200;
const STREAM_SIZE = 1.2;
const STREAM_FLOW = 0.04;
const ARC_SEGMENTS = 48;
const ARC_OPACITY = 0.22;
const KNOT_SPAN = 0.05;
const PROMINENT = 0.3;
const KIND_CODE = { note: 0, day: 0, brain: 1, north: 2 } as const;

const f = (n: number) => n.toFixed(5);

const PLACE_GLSL = /* glsl */ `
uniform float uSwirl;
uniform float uIntro;
uniform float uSpot;
uniform float uCollide;
attribute vec3 aCenter;
vec3 place(vec3 p) {
  vec3 o = p - aCenter;
  float a = uSwirl * ${f(SWIRL_SPEED)};
  float c = cos(a);
  float s = sin(a);
  vec3 q = aCenter + vec3(o.x * c - o.z * s, o.y, o.x * s + o.z * c);
  return q;
}
`;

const STAR_VERTEX = /* glsl */ `
${PLACE_GLSL}
uniform float uTime;
uniform float uScale;
uniform float uShowArchived;
attribute vec3 aColor;
attribute float aDim;
attribute float aHidden;
attribute float aHalo;
attribute float aArea;
attribute float aSpot;
attribute float aCollide;
attribute float aRank;
attribute float aRecent;
attribute float aSize;
attribute float aPhase;
attribute float aKind;
varying vec3 vColor;
varying float vKind;
varying float vBright;
varying float vHalo;
varying float vArea;
varying float vPhase;
void main() {
  if (aHidden > 0.5 || (aDim > 0.5 && uShowArchived < 0.5)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  float reveal = smoothstep(aRank * ${f(1 - REVEAL_SPAN)}, aRank * ${f(1 - REVEAL_SPAN)} + ${f(REVEAL_SPAN)}, uIntro);
  if (reveal <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec4 mv = modelViewMatrix * vec4(place(position), 1.0);
  gl_Position = projectionMatrix * mv;
  float sprite = aKind > 1.5 ? ${f(NORTH_SPRITE_SCALE)} : 1.0;
  float room = aArea > 0.5 ? ${f(AREA_ROOM)} : 1.0 + ${f(HALO_ROOM)} * aHalo;
  float spot = uSpot * aSpot;
  float collide = uCollide * aCollide;
  float lit = uCollide * step(0.01, aCollide);
  gl_PointSize = max(${f(MIN_POINT_PX)}, aSize * ${f(WORLD_PER_SIZE)} * sprite * room * (1.0 + ${f(SPOT_GROW)} * spot) * (1.0 + ${f(COLLIDE_GROW)} * collide) * (1.0 + ${f(RECENT_GROW)} * aRecent) * reveal * uScale / -mv.z);
  vColor = mix(aColor, vec3(${new Color(COLLISION_COLOR).toArray().map(f).join(", ")}), lit * ${f(COLLIDE_TINT)});
  vHalo = aHalo;
  vArea = aArea;
  vPhase = aPhase;
  vKind = aKind;
  vBright = aKind > 1.5 ? 1.0 : aDim > 0.5 ? ${f(ARCHIVE_BRIGHTNESS)} : (0.75 + 0.25 * sin(uTime * 1.7 + aPhase)) * (${f(1 - BRIGHTNESS_JITTER)} + ${f(2 * BRIGHTNESS_JITTER)} * fract(aPhase * 7.31));
  vBright = mix(vBright, 1.35 + 0.35 * sin(uTime * 4.0 + aPhase), aRecent * (1.0 - aDim));
  vBright = mix(vBright * (1.0 - ${f(1 - COLLIDE_DIM)} * uCollide), 0.6 + 0.6 * aCollide, lit);
  vBright = mix(vBright * (1.0 - ${f(1 - SPOT_DIM)} * uSpot), 1.0, spot) * reveal;
}
`;

const STAR_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
varying float vKind;
varying float vBright;
varying float vHalo;
varying float vArea;
varying float vPhase;
float orbit(vec2 p, float a, float radius, float width) {
  vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
  float r = length(vec2(q.x, q.y / 0.42));
  return exp(-pow((r - radius) / width, 2.0));
}
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float rc = length(p);
  float alpha;
  if (vKind > 1.5) {
    float d = length(p) * ${f(NORTH_SPRITE_SCALE)};
    float core = smoothstep(0.5, 0.0, d);
    float glow = exp(-d * 2.2) * 0.5;
    alpha = clamp(core + glow, 0.0, 1.0);
  } else if (vArea > 0.5) {
    float room = ${f(AREA_ROOM)};
    vec2 c = p * room;
    rc = length(c);
    float core = pow(smoothstep(0.5, 0.0, rc), 1.2);
    float track = 0.4 * room;
    float ring = exp(-pow((rc - track) / (0.018 * room), 2.0)) * 0.3;
    float n = vArea - 1.0;
    float moons = 0.0;
    for (int k = 0; k < ${MAX_MOONS}; k++) {
      if (float(k) >= n) break;
      float a = uTime * 0.12 + vPhase + float(k) * 6.2831853 / n;
      moons += exp(-pow(length(c - track * vec2(cos(a), sin(a))) / (0.04 * room), 2.0));
    }
    alpha = clamp(core + ring + moons, 0.0, 1.0);
  } else if (vHalo > 0.0) {
    float room = 1.0 + ${f(HALO_ROOM)} * vHalo;
    vec2 c = p * room;
    rc = length(c);
    float core = pow(smoothstep(0.5, 0.0, rc), 1.2);
    float radius = 0.39 * room;
    float width = 0.045 * room;
    float spin = uTime * 0.25 + vPhase;
    float ring = orbit(c, spin, radius, width);
    ring += step(${f(PERSON_SECOND_ORBIT)}, vHalo) * orbit(c, 1.6 - spin * 0.8, radius * 0.9, width);
    float pulse = 0.8 + 0.2 * sin(uTime * 1.3 + vPhase);
    float glow = exp(-rc * 2.5) * 0.3 * vHalo;
    alpha = clamp(core + ring * (0.35 + 0.5 * vHalo) * pulse + glow, 0.0, 1.0);
  } else {
    alpha = pow(smoothstep(0.5, 0.0, rc), 1.2);
  }
  if (alpha < 0.01) discard;
  vec3 hot = mix(vColor, vec3(1.0), smoothstep(0.22, 0.0, rc) * ${f(HOT_CORE)});
  gl_FragColor = vec4(hot * vBright, alpha);
}
`;

const SKY_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = (0.35 + 0.25 * sin(uTime * 0.8 + aPhase * 7.0)) * aSize / 2.5;
  gl_PointSize = aSize * uPixelRatio;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.0, d));
}
`;

const STREAM_VERTEX = /* glsl */ `
${PLACE_GLSL}
uniform float uTime;
uniform float uScale;
attribute vec3 aVia;
attribute vec3 aTo;
attribute float aT;
attribute float aDir;
attribute float aSize;
attribute float aBright;
attribute float aShow;
varying float vAlpha;
void main() {
  float t = fract(aT + aDir * uTime * ${f(STREAM_FLOW)});
  float u = 1.0 - t;
  vec3 p = u * u * position + 2.0 * u * t * aVia + t * t * aTo;
  vec4 mv = modelViewMatrix * vec4(place(p), 1.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = uCollide * aShow * aBright * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.92, t);
  gl_PointSize = vAlpha <= 0.0 ? 0.0 : max(2.0, aSize * ${f(WORLD_PER_SIZE)} * uScale / -mv.z);
}
`;

const STREAM_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  if (a * vAlpha < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(${new Color(COLLISION_COLOR).toArray().map(f).join(", ")}), vec3(1.0), smoothstep(0.2, 0.0, d) * 0.6), a * vAlpha);
}
`;

const LINE_VERTEX = /* glsl */ `
${PLACE_GLSL}
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(place(position), 1.0);
}
`;

const LINE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  gl_FragColor = vec4(uColor, uOpacity);
}
`;

export const LABEL_LIGHTNESS = 0.78;

export function readableOnSky(css: string): string {
  const c = new Color(css);
  [c.r, c.g, c.b] = liftLightness([c.r, c.g, c.b], LABEL_LIGHTNESS);
  return c.getStyle();
}

export const HOME_ELEVATION = (42 * Math.PI) / 180;
const FIT_RADIUS = 0.8;
export const homeDirection = new Vector3(
  Math.sin(ISO_AZIMUTH) * Math.cos(HOME_ELEVATION),
  Math.sin(HOME_ELEVATION),
  Math.cos(ISO_AZIMUTH) * Math.cos(HOME_ELEVATION),
);

export function homePose(radius: number, fov: number, aspect: number, edge: number, topRoom: number | "centred"): { camera: Vector3; target: Vector3 } {
  const rim = Array.from({ length: 64 }, (_, k) => {
    const a = (k / 64) * Math.PI * 2;
    return new Vector3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(radius * FIT_RADIUS);
  });
  const towardCamera = new Vector3(homeDirection.x, 0, homeDirection.z).normalize();
  const probe = new PerspectiveCamera(fov, aspect, 0.1, radius * 50);
  const tanHalf = Math.tan((fov * Math.PI) / 360);
  const target = new Vector3();
  let distance = radius * 2;
  const point = new Vector3();
  for (let step = 0; step < 24; step++) {
    probe.position.copy(target).addScaledVector(homeDirection, distance);
    probe.lookAt(target);
    probe.updateMatrixWorld();
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of rim) {
      point.copy(p).project(probe);
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    const room = topRoom === "centred" ? 0 : topRoom;
    const tooHigh = topRoom === "centred" ? (maxY + minY) / 2 : maxY - (1 - room - edge);
    target.addScaledVector(towardCamera, (-tooHigh * distance * tanHalf) / Math.sin(HOME_ELEVATION));
    distance *= Math.max((maxY - minY) / (2 - room - 2 * edge), (maxX - minX) / 2 / (1 - edge));
  }
  return { camera: target.clone().addScaledVector(homeDirection, distance), target };
}

export const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function fallbackColor(name: string): string {
  return `hsl(${hashSeed(name) % 360}, 70%, 68%)`;
}

export type GalaxyScene = ReturnType<typeof createGalaxyScene>;

export function createGalaxyScene(data: GalaxyData, renderer: WebGLRenderer) {
  const pixelRatio = renderer.getPixelRatio();
  const galaxy: Galaxy = layoutGalaxy(data.areas, data.notes);
  const clusterByName = new Map(galaxy.clusters.map((c) => [c.name, c]));
  const areaByName = new Map(data.areas.map((a) => [a.name, a]));

  const colorOf = (area: string): string => {
    if (clusterByName.get(area)?.folder) return `hsl(${hashSeed(area) % 360}, 30%, 72%)`;
    const seen = new Set<string>();
    for (let n: string | null = area; n !== null && !seen.has(n); n = clusterByName.get(n)?.parent ?? null) {
      seen.add(n);
      const color = areaByName.get(n)?.color;
      if (color) return color;
    }
    return fallbackColor(clusterByName.get(area)?.root ?? area);
  };
  const starColor = (star: Star): string =>
    star.kind === "north"
      ? NORTH_STAR_COLOR
      : star.kind === "brain"
        ? BRAIN_COLOR
        : star.kind === "day"
          ? DAY_COLOR
          : star.area
            ? colorOf(star.area)
            : HALO_COLOR;

  const uniforms = {
    uTime: { value: 0 },
    uSwirl: { value: 0 },
    uIntro: { value: 0 },
    uScale: { value: 1 },
    uShowArchived: { value: 1 },
    uSpot: { value: 0 },
    uCollide: { value: 0 },
  };
  let showArchived = true;
  let isolated: Cluster | null = null;
  const inSubtree = (name: string | null, root: Cluster) => {
    const seen = new Set<string>();
    for (let n = name; n !== null && !seen.has(n); n = clusterByName.get(n)?.parent ?? null) {
      if (n === root.name) return true;
      seen.add(n);
    }
    return false;
  };
  let northHidden = false;
  const visible = (star: Star) =>
    (showArchived || !star.archived) &&
    (!isolated || inSubtree(star.area, isolated)) &&
    !(northHidden && star.kind === "north");

  const n = galaxy.stars.length + SPARE_STARS;
  const positions = new Float32Array(n * 3);
  const centers = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);
  const sizes = new Float32Array(n);
  const phases = new Float32Array(n);
  const kinds = new Float32Array(n);
  const dims = new Float32Array(n);
  const hidden = new Float32Array(n);
  const halos = new Float32Array(n);
  const areaRings = new Float32Array(n);
  const childCount = new Map<string, number>();
  for (const c of galaxy.clusters) {
    if (c.parent !== null && !c.archived) childCount.set(c.parent, (childCount.get(c.parent) ?? 0) + 1);
  }
  const spots = new Float32Array(n);
  const collides = new Float32Array(n);
  const ranks = new Float32Array(n);
  const recents = new Float32Array(n);
  const loadedAt = Date.now();
  const warm = new Color(WARM);
  const cool = new Color(COOL);
  const indexByPath = new Map(data.notes.map((note, i) => [note.id, i]));
  const weight = (b: number) => Math.log2(1 + b);
  const heaviest = Math.max(
    PERSON_MIN_BACKLINKS + 1,
    ...data.notes.filter((note) => note.person).map((note) => note.backlinks),
  );
  const color = new Color();
  const hsl = { h: 0, s: 0, l: 0 };
  const white = new Color(1, 1, 1);
  const grey = new Color(ARCHIVE_GREY);
  const writeStar = (star: Star, i: number) => {
    positions.set([star.x, star.y, star.z], i * 3);
    centers.set([star.center.x, star.center.y, star.center.z], i * 3);
    color.setStyle(starColor(star));
    if (!star.archived && (star.kind === "note" || star.kind === "day")) {
      const jitter = seededRandom(hashSeed(`hue:${star.id}`));
      const spread = () => jitter() * 2 - 1;
      color.getHSL(hsl, SRGBColorSpace);
      color.setHSL(
        (hsl.h + spread() * HUE_JITTER + 1) % 1,
        Math.min(1, Math.max(0, hsl.s * (1 + spread() * SATURATION_JITTER))),
        Math.min(1, Math.max(0, hsl.l + spread() * LIGHTNESS_JITTER)),
        SRGBColorSpace,
      );
    }
    const note = data.notes[i];
    const isArea = note.anchor !== null && star.area === note.anchor;
    if (star.archived) color.lerp(grey, ARCHIVE_FADE);
    else if (star.kind === "note" && !isArea) color.lerp(white, LIGHTEN);
    if (!star.archived && (star.kind === "note" || star.kind === "day")) {
      color.lerp(warm, TINT * (1 - star.rank)).lerp(cool, TINT * star.rank);
    }
    ranks[i] = star.rank;
    const sinceEdit = (loadedAt - (note.modified ?? 0)) / 86_400_000;
    recents[i] = sinceEdit < RECENT_DAYS * 4 ? Math.exp(-Math.max(0, sinceEdit) / RECENT_DAYS) : 0;
    areaRings[i] = isArea ? 1 + Math.min(MAX_MOONS, childCount.get(note.anchor ?? "") ?? 0) : 0;
    dims[i] = star.archived ? 1 : 0;
    colors.set([color.r, color.g, color.b], i * 3);
    const isNote = !star.archived && (star.kind === "note" || star.kind === "day");
    sizes[i] = isNote ? star.size * (1 + (seededRandom(hashSeed(`size:${star.id}`))() * 2 - 1) * SIZE_JITTER) : star.size;
    phases[i] = (hashSeed(star.id) % 6283) / 1000;
    kinds[i] = KIND_CODE[star.kind];
    halos[i] =
      note.person && note.backlinks >= PERSON_MIN_BACKLINKS
        ? Math.max(
            PERSON_MIN_HALO,
            (weight(note.backlinks) - weight(PERSON_MIN_BACKLINKS)) /
              (weight(heaviest) - weight(PERSON_MIN_BACKLINKS)),
          )
        : 0;
  };
  galaxy.stars.forEach(writeStar);

  const starGeometry = new BufferGeometry();
  starGeometry.setAttribute("position", new BufferAttribute(positions, 3));
  starGeometry.setAttribute("aCenter", new BufferAttribute(centers, 3));
  starGeometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  starGeometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  starGeometry.setAttribute("aPhase", new BufferAttribute(phases, 1));
  starGeometry.setAttribute("aKind", new BufferAttribute(kinds, 1));
  starGeometry.setAttribute("aDim", new BufferAttribute(dims, 1));
  const hiddenAttribute = new BufferAttribute(hidden, 1);
  starGeometry.setAttribute("aHidden", hiddenAttribute);
  starGeometry.setAttribute("aHalo", new BufferAttribute(halos, 1));
  starGeometry.setAttribute("aArea", new BufferAttribute(areaRings, 1));
  const spotAttribute = new BufferAttribute(spots, 1);
  starGeometry.setAttribute("aSpot", spotAttribute);
  const collideAttribute = new BufferAttribute(collides, 1);
  starGeometry.setAttribute("aCollide", collideAttribute);
  starGeometry.setAttribute("aRank", new BufferAttribute(ranks, 1));
  starGeometry.setAttribute("aRecent", new BufferAttribute(recents, 1));
  starGeometry.setDrawRange(0, galaxy.stars.length);
  const points = new Points(
    starGeometry,
    new ShaderMaterial({
      uniforms,
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    }),
  );
  points.frustumCulled = false;

  const sky = (() => {
    const rand = seededRandom(hashSeed("sky"));
    const distance = galaxy.radius * SKY_DISTANCE;
    const pos = new Float32Array(SKY_STARS * 3);
    const col = new Float32Array(SKY_STARS * 3);
    const size = new Float32Array(SKY_STARS);
    const phase = new Float32Array(SKY_STARS);
    const tint = new Color();
    for (let i = 0; i < SKY_STARS; i++) {
      const y = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(a) * r * distance, y * distance, Math.sin(a) * r * distance], i * 3);
      tint.setStyle(SKY_TINTS[Math.floor(rand() * SKY_TINTS.length)]);
      col.set([tint.r, tint.g, tint.b], i * 3);
      size[i] = 1 + 1.5 * rand() ** 4;
      phase[i] = rand();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(pos, 3));
    geometry.setAttribute("aColor", new BufferAttribute(col, 3));
    geometry.setAttribute("aSize", new BufferAttribute(size, 1));
    geometry.setAttribute("aPhase", new BufferAttribute(phase, 1));
    const p = new Points(
      geometry,
      new ShaderMaterial({
        uniforms: { uTime: uniforms.uTime, uPixelRatio: { value: pixelRatio } },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: AdditiveBlending,
      }),
    );
    p.frustumCulled = false;
    p.renderOrder = -1;
    return p;
  })();
  const nebula = createNebula(renderer, galaxy.radius * SKY_DISTANCE * 0.98);
  sky.add(nebula.mesh);

  const lineMaterial = (hex: string, opacity: number) =>
    new ShaderMaterial({
      uniforms: { ...uniforms, uColor: { value: new Color(hex) }, uOpacity: { value: opacity } },
      vertexShader: LINE_VERTEX,
      fragmentShader: LINE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
  const lineGeometry = (pairs: [Star, Star][]) => {
    const geometry = new BufferGeometry();
    const pos = new Float32Array(pairs.length * 6);
    const cen = new Float32Array(pairs.length * 6);
    pairs.forEach(([a, b], i) => {
      pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      cen.set([a.center.x, a.center.y, a.center.z, b.center.x, b.center.y, b.center.z], i * 6);
    });
    geometry.setAttribute("position", new BufferAttribute(pos, 3));
    geometry.setAttribute("aCenter", new BufferAttribute(cen, 3));
    return geometry;
  };

  const north = galaxy.stars.find((s) => s.kind === "north");
  const constellation = new LineSegments(
    lineGeometry(north ? galaxy.stars.filter((s) => s.kind === "brain").map((s): [Star, Star] => [north, s]) : []),
    lineMaterial(NORTH_STAR_COLOR, 0.12),
  );
  constellation.frustumCulled = false;

  const linkLines = new LineSegments(new BufferGeometry(), lineMaterial("#ffffff", 0.35));
  linkLines.frustumCulled = false;

  const polyline = (points: Vec3[]): [Star, Star][] =>
    points.slice(1).map((p, k): [Star, Star] => [
      { ...galaxy.stars[0], ...points[k], center: { x: 0, y: 0, z: 0 } },
      { ...galaxy.stars[0], ...p, center: { x: 0, y: 0, z: 0 } },
    ]);
  const bridgeLines = new LineSegments(new BufferGeometry(), lineMaterial("#ffffff", BRIDGE_OPACITY));
  bridgeLines.frustumCulled = false;


  const gradient = (stops: [number, string][]) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    for (const [at, color] of stops) g.addColorStop(at, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  };
  const glowMaterial = (stops: [number, string][]) => ({
    map: gradient(stops),
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    transparent: true,
  });
  const coreGlow = new Sprite(
    new SpriteMaterial(
      glowMaterial([
        [0, `rgba(${CORE_GLOW_COLOR}, 0.9)`],
        [0.12, `rgba(${CORE_GLOW_COLOR}, 0.55)`],
        [0.4, `rgba(${CORE_GLOW_COLOR}, 0.15)`],
        [1, `rgba(${CORE_GLOW_COLOR}, 0)`],
      ]),
    ),
  );
  coreGlow.scale.setScalar((galaxy.core || galaxy.radius * 0.05) * CORE_GLOW_CORES);
  coreGlow.renderOrder = -0.5;
  const flatGlow = (diameter: number, stops: [number, string][], order: number) => {
    const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ ...glowMaterial(stops), side: DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(diameter);
    mesh.renderOrder = order;
    return mesh;
  };
  const bulge = flatGlow(
    (galaxy.core || galaxy.radius * 0.05) * BULGE_CORES,
    [
      [0, `rgba(${BULGE_COLOR}, ${BULGE_OPACITY})`],
      [0.25, `rgba(${BULGE_COLOR}, ${BULGE_OPACITY * 0.7})`],
      [0.6, `rgba(${BULGE_COLOR}, ${BULGE_OPACITY * 0.25})`],
      [1, `rgba(${BULGE_COLOR}, 0)`],
    ],
    -0.65,
  );
  const underglow = flatGlow(
    galaxy.radius * UNDERGLOW_SPAN,
    [
      [0, `rgba(255, 200, 130, ${UNDERGLOW_OPACITY})`],
      [0.3, `rgba(220, 160, 120, ${UNDERGLOW_OPACITY * 0.6})`],
      [0.55, `rgba(110, 140, 255, ${UNDERGLOW_OPACITY * 0.5})`],
      [0.8, `rgba(90, 110, 230, ${UNDERGLOW_OPACITY * 0.25})`],
      [1, "rgba(80, 100, 220, 0)"],
    ],
    -0.7,
  );

  const busiest = Math.max(1, ...galaxy.collisions.map((c) => c.stars.length));
  const prominent = (c: Collision) => c.stars.length >= busiest * PROMINENT;
  const streams = (() => {
    const counts = galaxy.collisions.map((c) => Math.min(STREAM_MAX, Math.max(STREAM_MIN, Math.round(c.stars.length * STREAM_PER_NOTE))));
    const total = counts.reduce((a, b) => a + b, 0);
    const from = new Float32Array(total * 3);
    const via = new Float32Array(total * 3);
    const to = new Float32Array(total * 3);
    const center = new Float32Array(total * 3);
    const t = new Float32Array(total);
    const dir = new Float32Array(total);
    const size = new Float32Array(total);
    const bright = new Float32Array(total);
    const owner = new Int32Array(total);
    let k = 0;
    galaxy.collisions.forEach((c, ci) => {
      const rand = seededRandom(hashSeed(`stream:${collisionName(c)}`));
      const weight = Math.sqrt(c.stars.length / busiest);
      for (let j = 0; j < counts[ci]; j++, k++) {
        from.set([c.from.x, c.from.y, c.from.z], k * 3);
        via.set([c.via.x, c.via.y, c.via.z], k * 3);
        to.set([c.to.x, c.to.y, c.to.z], k * 3);
        t[k] = (j + rand()) / counts[ci];
        dir[k] = j % 2 === 0 ? 1 : -1;
        size[k] = STREAM_SIZE * (0.5 + weight) * (0.7 + 0.6 * rand());
        bright[k] = 0.45 + 0.55 * (c.projects / c.stars.length);
        owner[k] = ci;
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(from, 3));
    geometry.setAttribute("aCenter", new BufferAttribute(center, 3));
    geometry.setAttribute("aVia", new BufferAttribute(via, 3));
    geometry.setAttribute("aTo", new BufferAttribute(to, 3));
    geometry.setAttribute("aT", new BufferAttribute(t, 1));
    geometry.setAttribute("aDir", new BufferAttribute(dir, 1));
    geometry.setAttribute("aSize", new BufferAttribute(size, 1));
    geometry.setAttribute("aBright", new BufferAttribute(bright, 1));
    const show = new BufferAttribute(new Float32Array(total), 1);
    geometry.setAttribute("aShow", show);
    const mesh = new Points(
      geometry,
      new ShaderMaterial({
        uniforms,
        vertexShader: STREAM_VERTEX,
        fragmentShader: STREAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: AdditiveBlending,
      }),
    );
    mesh.frustumCulled = false;
    const showOnly = (shown: Set<Collision>) => {
      owner.forEach((ci, i) => {
        show.array[i] = shown.has(galaxy.collisions[ci]) ? 1 : 0;
      });
      show.needsUpdate = true;
    };
    return { mesh, showOnly };
  })();
  const arcLines = new LineSegments(new BufferGeometry(), lineMaterial(COLLISION_COLOR, ARC_OPACITY));
  arcLines.frustumCulled = false;
  const arcPoints = (c: Collision) => Array.from({ length: ARC_SEGMENTS + 1 }, (_, k) => collisionPoint(c, k / ARC_SEGMENTS));
  const knotMaterial = () =>
    new SpriteMaterial(
      glowMaterial([
        [0, `rgba(${COLLISION_RGB}, 0.9)`],
        [0.15, `rgba(${COLLISION_RGB}, 0.45)`],
        [0.45, `rgba(${COLLISION_RGB}, 0.12)`],
        [1, `rgba(${COLLISION_RGB}, 0)`],
      ]),
    );
  const knots = galaxy.collisions.map((c) => {
    const sprite = new Sprite(knotMaterial());
    sprite.scale.setScalar(galaxy.radius * KNOT_SPAN * (0.4 + Math.sqrt(c.stars.length / busiest)));
    sprite.visible = false;
    return { sprite, apex: collisionPoint(c, 0.5), collision: c };
  });

  const root = new Group();
  const clouds = createClouds(galaxy, colorOf, PLACE_GLSL, uniforms);
  root.add(underglow, bulge, coreGlow, clouds.mesh, bridgeLines, arcLines, points, streams.mesh, constellation, linkLines, clouds.dust, ...knots.map((k) => k.sprite));

  const neighbours: number[][] = galaxy.stars.map(() => []);
  for (const [a, b] of data.links) {
    neighbours[a].push(b);
    neighbours[b].push(a);
  }

  let highlighted: number | null = null;
  const highlight = (i: number | null) => {
    if (i === highlighted) return;
    highlighted = i;
    linkLines.geometry.dispose();
    linkLines.geometry =
      i === null
        ? new BufferGeometry()
        : lineGeometry(
            neighbours[i]
              .filter((j) => visible(galaxy.stars[j]))
              .map((j): [Star, Star] => [galaxy.stars[i], galaxy.stars[j]]),
          );
  };

  const setShowArchived = (value: boolean) => {
    showArchived = value;
    uniforms.uShowArchived.value = value ? 1 : 0;
    highlight(null);
  };

  const startedAt = performance.now();
  let introAt = startedAt - INTRO_SECONDS * 1000 - LABEL_STAGGER_MS * galaxy.clusters.length;
  const elapsed = () => (performance.now() - startedAt) / 1000;
  const intro = () => Math.min(1, (performance.now() - introAt) / 1000 / INTRO_SECONDS);
  const origin = { x: 0, y: 0, z: 0 };
  let swirlTime = 0;
  let lastTick = performance.now();
  const placed = (star: Star): Vec3 => swirl(star, star.center, swirlTime);
  const anchor = (c: Cluster): Vec3 => swirl(c, origin, swirlTime);
  const labelAnchor = (c: Cluster): Vec3 => swirl(c.label, origin, swirlTime);


  const labelClusters = galaxy.clusters
    .filter((c) => !c.archived || c.parent !== null)
    .sort((a, b) => a.depth - b.depth || b.extent - a.extent);
  const noonSwirl = () => {
    const first = labelClusters.filter((c) => c.parent === null).sort((a, b) => b.angle - a.angle)[0];
    if (!first) return 0;
    const turn = Math.atan2(first.label.x, first.label.z) - (ISO_AZIMUTH + Math.PI);
    return (((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / SWIRL_SPEED;
  };
  swirlTime = noonSwirl();

  let focused: Cluster | null = null;
  let openParents = new Set<string>();
  const hiddenFor = (star: Star) =>
    (isolated !== null && !inSubtree(star.area, isolated)) || (northHidden && star.kind === "north");
  const refreshHidden = () => {
    galaxy.stars.forEach((star, i) => {
      hidden[i] = hiddenFor(star) ? 1 : 0;
    });
    hiddenAttribute.needsUpdate = true;
    constellation.visible = isolated === null && !northHidden;
    coreGlow.visible = isolated === null && !northHidden;
    bulge.visible = isolated === null && !northHidden;
    underglow.visible = isolated === null;
    clouds.showOnly(isolated?.root ?? null);
    highlight(null);
  };
  const isolate = (cluster: Cluster | null) => {
    isolated = cluster;
    refreshHidden();
  };
  const hideNorth = (value: boolean) => {
    northHidden = value;
    refreshHidden();
  };
  const toggleIsolation = (cluster: Cluster): boolean => {
    if (cluster !== focused) return false;
    isolate(isolated === cluster ? null : cluster);
    return true;
  };
  const leaveIsolation = (): boolean => {
    if (!isolated || focused !== isolated) return false;
    isolate(null);
    return true;
  };
  let collisionMode = false;
  let pair: Collision | null = null;
  const refreshBridges = () => {
    bridgeLines.geometry.dispose();
    const shown = focused;
    const inPair = new Set(pair?.stars ?? []);
    const bridges = pair
      ? galaxy.bridges.filter((b) => inPair.has(b.star) && pair?.roots.includes(clusterByName.get(b.area)?.root ?? ""))
      : shown === null
        ? []
        : galaxy.bridges.filter((b) => inSubtree(galaxy.stars[b.star].area, shown) || inSubtree(b.area, shown));
    bridgeLines.geometry = lineGeometry(bridges.flatMap((b) => polyline(b.points)));
  };
  const shownCollisions = () => new Set(collisionMode ? (pair ? [pair] : galaxy.collisions) : []);
  const setCollisions = (on: boolean, only: Collision | null = null) => {
    collisionMode = on;
    pair = on ? only : null;
    const shown = shownCollisions();
    collides.fill(0);
    for (const c of shown) for (const i of c.stars) collides[i] = data.notes[i].project ? 1 : 0.5;
    collideAttribute.needsUpdate = true;
    streams.showOnly(shown);
    arcLines.geometry.dispose();
    arcLines.geometry = lineGeometry([...shown].filter((c) => pair || prominent(c)).flatMap((c) => polyline(arcPoints(c))));
    for (const k of knots) k.sprite.visible = shown.has(k.collision);
    refreshBridges();
  };
  const focus = (cluster: Cluster | null) => {
    if (isolated && !(cluster && inSubtree(cluster.name, isolated))) isolate(null);
    const changed = cluster !== focused;
    focused = cluster;
    if (changed) refreshBridges();
    const opening = new Set<string>();
    for (let c = cluster; c; c = c.parent ? (clusterByName.get(c.parent) ?? null) : null) opening.add(c.name);
    const now = performance.now();
    for (const name of opening) if (!openParents.has(name)) openedAt.set(name, now);
    openParents = opening;
  };
  const openedAt = new Map<string, number>();
  const rankOf = new Map<string, number>();
  {
    const siblings = new Map<string | null, Cluster[]>();
    for (const c of labelClusters) siblings.set(c.parent, [...(siblings.get(c.parent) ?? []), c]);
    for (const [parent, list] of siblings) {
      const ordered = parent === null ? list.slice().sort((a, b) => b.angle - a.angle) : list;
      ordered.forEach((c, i) => rankOf.set(c.name, i));
    }
  }
  const revealed = (c: Cluster) => {
    const start = c.parent === null ? introAt + INTRO_SECONDS * 1000 : (openedAt.get(c.parent) ?? 0);
    return intro() >= 1 && performance.now() >= start + (rankOf.get(c.name) ?? 0) * LABEL_STAGGER_MS;
  };
  const labelShown = (c: Cluster) =>
    (c.parent === null || openParents.has(c.parent)) &&
    revealed(c) &&
    (showArchived || !c.archived) &&
    (!isolated || inSubtree(c.name, isolated));
  const backTarget = (): Cluster | null => {
    const parent = focused?.parent ? clusterByName.get(focused.parent) : undefined;
    return parent && !parent.archived ? parent : null;
  };

  let spotlit: number | null = null;
  const spotlight = (i: number | null) => {
    if (spotlit !== null) spots[spotlit] = 0;
    spotlit = i;
    if (i !== null) spots[i] = 1;
    spotAttribute.needsUpdate = true;
  };

  const addNote = (note: GalaxyDataNote): number | null => {
    const i = galaxy.stars.length;
    if (i >= n || indexByPath.has(note.id)) return indexByPath.get(note.id) ?? null;
    const star = galaxy.starFor(note);
    galaxy.stars.push(star);
    data.notes.push(note);
    neighbours.push([]);
    indexByPath.set(note.id, i);
    writeStar(star, i);
    hidden[i] = hiddenFor(star) ? 1 : 0;
    for (const attribute of Object.values(starGeometry.attributes)) attribute.needsUpdate = true;
    starGeometry.setDrawRange(0, galaxy.stars.length);
    return i;
  };

  const describe = (i: number): string => {
    const { icon, title } = data.notes[i];
    return icon ? `${icon} ${title}` : title;
  };

  return {
    galaxy,
    root,
    sky,
    uniforms,
    north,
    clusterByName,
    labelClusters,
    hasArchived: galaxy.stars.some((s) => s.archived),
    colorOf,
    visible,
    get showArchived() {
      return showArchived;
    },
    setShowArchived,
    highlight,
    placed,
    anchor,
    labelAnchor,
    replayIntro() {
      introAt = performance.now();
      swirlTime = noonSwirl();
    },
    intro,
    get focused() {
      return focused;
    },
    focus,
    get isolated() {
      return isolated;
    },
    isolate,
    toggleIsolation,
    leaveIsolation,
    labelShown,
    hideNorth,
    backTarget,
    describe,
    pathOf: (i: number) => data.notes[i].id,
    indexOf: (path: string) => indexByPath.get(path) ?? null,
    addNote,
    spotlight,
    areaPath: (name: string) => areaByName.get(name)?.path ?? null,
    areaLabel: (name: string) => {
      const icon = areaByName.get(name)?.icon ?? data.labelIcons?.[name];
      return icon ? `${icon} ${clusterLabel(name)}` : clusterLabel(name);
    },
    collisions: galaxy.collisions,
    get collisionMode() {
      return collisionMode;
    },
    get pair() {
      return pair;
    },
    setCollisions,
    collisionAnchor: (c: Collision): Vec3 => swirl(collisionPoint(c, 0.5), origin, swirlTime),
    at: (p: Vec3): Vec3 => swirl(p, origin, swirlTime),
    collisionShown: (c: Collision) => collisionMode && (pair === null ? prominent(c) : pair === c) && intro() >= 1,
    collisionLabel: (c: Collision) => ({
      title: collisionName(c),
      detail: `${c.stars.length} ${c.stars.length === 1 ? "note" : "notes"} · ${c.projects} ${c.projects === 1 ? "project" : "projects"}`,
    }),
    tick(swirling = true) {
      const now = performance.now();
      if (swirling && focused === null && isolated === null && pair === null) swirlTime += (now - lastTick) / 1000;
      lastTick = now;
      uniforms.uSwirl.value = swirlTime;
      uniforms.uTime.value = elapsed();
      uniforms.uIntro.value = intro();
      uniforms.uSpot.value += ((spotlit === null ? 0 : 1) - uniforms.uSpot.value) * SPOT_EASE;
      uniforms.uCollide.value += ((collisionMode ? 1 : 0) - uniforms.uCollide.value) * COLLIDE_EASE;
      for (const k of knots) {
        if (!k.sprite.visible) continue;
        const at = swirl(k.apex, origin, swirlTime);
        k.sprite.position.set(at.x, at.y, at.z);
        k.sprite.material.opacity = uniforms.uCollide.value;
      }
    },
    dispose() {
      nebula.dispose();
      clouds.dispose();
      for (const glow of [coreGlow, bulge, underglow, ...knots.map((k) => k.sprite)]) {
        glow.material.map?.dispose();
        glow.material.dispose();
      }
      bulge.geometry.dispose();
      underglow.geometry.dispose();
      for (const obj of [sky, points, constellation, linkLines, bridgeLines, arcLines, streams.mesh]) {
        obj.geometry.dispose();
        (obj.material as ShaderMaterial).dispose();
      }
    },
  };
}
