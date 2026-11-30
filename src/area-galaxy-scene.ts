import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  LineSegments,
  Points,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  type WebGLRenderer,
} from "three";
import {
  type Cluster,
  type Galaxy,
  type GalaxyArea,
  type GalaxyNote,
  type Star,
  type Vec3,
  clusterLabel,
  SWIRL_SPEED,
  hashSeed,
  layoutGalaxy,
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
const LIGHTEN = 0.45;
const ARCHIVE_GREY = "#8a90a0";
const ARCHIVE_FADE = 0.6;
const ARCHIVE_BRIGHTNESS = 0.5;
const NORTH_SPRITE_SCALE = 4;
const CORE_GLOW_CORES = 5;
const CORE_GLOW_COLOR = "255, 214, 160";
const BRIDGE_OPACITY = 0.07;
const PERSON_MIN_BACKLINKS = 25;
const PERSON_MIN_HALO = 0.15;
const PERSON_SECOND_ORBIT = 0.75;
const HALO_ROOM = 2;
const AREA_ROOM = 1.8;
const MAX_MOONS = 8;
const INTRO_SECONDS = 1.6;
const SPOT_DIM = 0.2;
const SPOT_GROW = 2.5;
const SPOT_EASE = 0.08;
const SPARE_STARS = 500;
const KIND_CODE = { note: 0, day: 0, brain: 1, north: 2 } as const;

const f = (n: number) => n.toFixed(5);

const PLACE_GLSL = /* glsl */ `
uniform float uSwirl;
uniform float uIntro;
uniform float uSpot;
attribute vec3 aCenter;
vec3 place(vec3 p) {
  vec3 o = p - aCenter;
  float a = uSwirl * ${f(SWIRL_SPEED)};
  float c = cos(a);
  float s = sin(a);
  vec3 q = aCenter + vec3(o.x * c - o.z * s, o.y, o.x * s + o.z * c);
  return q * (1.0 - pow(1.0 - uIntro, 3.0));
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
  vec4 mv = modelViewMatrix * vec4(place(position), 1.0);
  gl_Position = projectionMatrix * mv;
  float sprite = aKind > 1.5 ? ${f(NORTH_SPRITE_SCALE)} : 1.0;
  float room = aArea > 0.5 ? ${f(AREA_ROOM)} : 1.0 + ${f(HALO_ROOM)} * aHalo;
  float spot = uSpot * aSpot;
  gl_PointSize = max(${f(MIN_POINT_PX)}, aSize * ${f(WORLD_PER_SIZE)} * sprite * room * (1.0 + ${f(SPOT_GROW)} * spot) * uScale / -mv.z);
  vColor = aColor;
  vHalo = aHalo;
  vArea = aArea;
  vPhase = aPhase;
  vKind = aKind;
  vBright = aKind > 1.5 ? 1.0 : aDim > 0.5 ? ${f(ARCHIVE_BRIGHTNESS)} : 0.75 + 0.25 * sin(uTime * 1.7 + aPhase);
  vBright = mix(vBright * (1.0 - ${f(1 - SPOT_DIM)} * uSpot), 1.0, spot);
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
    float a = uTime * 0.15;
    vec2 q = abs(mat2(cos(a), -sin(a), sin(a), cos(a)) * p) * ${f(NORTH_SPRITE_SCALE)};
    float core = smoothstep(0.5, 0.0, length(q));
    float rays = max(exp(-q.x * 14.0) * max(0.0, 1.0 - q.y * 0.5), exp(-q.y * 14.0) * max(0.0, 1.0 - q.x * 0.5));
    float glow = exp(-length(q) * 2.2) * 0.5;
    alpha = clamp(core + rays + glow, 0.0, 1.0);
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
  vec3 hot = mix(vColor, vec3(1.0), smoothstep(0.22, 0.0, rc) * 0.7);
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
  const indexByPath = new Map(data.notes.map((note, i) => [note.id, i]));
  const weight = (b: number) => Math.log2(1 + b);
  const heaviest = Math.max(
    PERSON_MIN_BACKLINKS + 1,
    ...data.notes.filter((note) => note.person).map((note) => note.backlinks),
  );
  const color = new Color();
  const white = new Color(1, 1, 1);
  const grey = new Color(ARCHIVE_GREY);
  const writeStar = (star: Star, i: number) => {
    positions.set([star.x, star.y, star.z], i * 3);
    centers.set([star.center.x, star.center.y, star.center.z], i * 3);
    color.setStyle(starColor(star));
    const note = data.notes[i];
    const isArea = note.anchor !== null && star.area === note.anchor;
    if (star.archived) color.lerp(grey, ARCHIVE_FADE);
    else if (star.kind === "note" && !isArea) color.lerp(white, LIGHTEN);
    areaRings[i] = isArea ? 1 + Math.min(MAX_MOONS, childCount.get(note.anchor ?? "") ?? 0) : 0;
    dims[i] = star.archived ? 1 : 0;
    colors.set([color.r, color.g, color.b], i * 3);
    sizes[i] = star.size;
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

  const bridgeLines = new LineSegments(
    lineGeometry(
      galaxy.bridges.flatMap(({ points: arc }) =>
        arc.slice(1).map((p, k): [Star, Star] => [
          { ...galaxy.stars[0], ...arc[k], center: { x: 0, y: 0, z: 0 } },
          { ...galaxy.stars[0], ...p, center: { x: 0, y: 0, z: 0 } },
        ]),
      ),
    ),
    lineMaterial("#ffffff", BRIDGE_OPACITY),
  );
  bridgeLines.frustumCulled = false;

  const coreGlow = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, `rgba(${CORE_GLOW_COLOR}, 0.9)`);
    g.addColorStop(0.12, `rgba(${CORE_GLOW_COLOR}, 0.55)`);
    g.addColorStop(0.4, `rgba(${CORE_GLOW_COLOR}, 0.15)`);
    g.addColorStop(1, `rgba(${CORE_GLOW_COLOR}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const sprite = new Sprite(
      new SpriteMaterial({ map: new CanvasTexture(canvas), blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }),
    );
    sprite.scale.setScalar((galaxy.core || galaxy.radius * 0.05) * CORE_GLOW_CORES);
    sprite.renderOrder = -0.5;
    return sprite;
  })();

  const root = new Group();
  const clouds = createClouds(galaxy, colorOf, PLACE_GLSL, uniforms);
  root.add(coreGlow, clouds.mesh, bridgeLines, points, constellation, linkLines);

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
  const elapsed = () => (performance.now() - startedAt) / 1000;
  const intro = () => Math.min(1, elapsed() / INTRO_SECONDS);
  let swirlTime = 0;
  let lastTick = performance.now();
  const placed = (star: Star): Vec3 => {
    const p = swirl(star, star.center, swirlTime);
    const k = ease(intro());
    return { x: p.x * k, y: p.y * k, z: p.z * k };
  };
  const anchor = (c: Cluster): Vec3 => {
    const p = swirl(c, { x: 0, y: 0, z: 0 }, swirlTime);
    const k = ease(intro());
    return { x: p.x * k, y: p.y * k, z: p.z * k };
  };

  const labelClusters = galaxy.clusters
    .filter((c) => !c.archived || c.parent !== null)
    .sort((a, b) => a.depth - b.depth || b.extent - a.extent);

  let focused: Cluster | null = null;
  let openParents = new Set<string>();
  const refreshHidden = () => {
    galaxy.stars.forEach((star, i) => {
      hidden[i] = (isolated && !inSubtree(star.area, isolated)) || (northHidden && star.kind === "north") ? 1 : 0;
    });
    hiddenAttribute.needsUpdate = true;
    constellation.visible = isolated === null && !northHidden;
    coreGlow.visible = isolated === null && !northHidden;
    bridgeLines.visible = isolated === null;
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
  const focus = (cluster: Cluster | null) => {
    if (isolated && !(cluster && inSubtree(cluster.name, isolated))) isolate(null);
    focused = cluster;
    openParents = new Set();
    for (let c = cluster; c; c = c.parent ? (clusterByName.get(c.parent) ?? null) : null) openParents.add(c.name);
  };
  const labelShown = (c: Cluster) =>
    intro() >= 1 &&
    (c.parent === null || openParents.has(c.parent)) &&
    (showArchived || !c.archived) &&
    (!isolated || inSubtree(c.name, isolated));
  const northShown = () => intro() >= 1 && !isolated && !northHidden;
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
    hidden[i] = (isolated && !inSubtree(star.area, isolated)) ? 1 : 0;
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
    northShown,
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
    northLabel: (() => {
      const icon = data.notes.find((n) => n.kind === "north")?.icon;
      return icon ? `${icon} North Star` : "North Star";
    })(),
    tick(swirling = true) {
      const now = performance.now();
      if (swirling && focused === null && isolated === null) swirlTime += (now - lastTick) / 1000;
      lastTick = now;
      uniforms.uSwirl.value = swirlTime;
      uniforms.uTime.value = elapsed();
      uniforms.uIntro.value = intro();
      uniforms.uSpot.value += ((spotlit === null ? 0 : 1) - uniforms.uSpot.value) * SPOT_EASE;
    },
    dispose() {
      nebula.dispose();
      clouds.dispose();
      coreGlow.material.map?.dispose();
      coreGlow.material.dispose();
      for (const obj of [sky, points, constellation, linkLines, bridgeLines]) {
        obj.geometry.dispose();
        (obj.material as ShaderMaterial).dispose();
      }
    },
  };
}
