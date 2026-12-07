export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GalaxyArea {
  name: string;
  parent: string | null;
  archived?: boolean;
  priority?: number | null;
}

export type StarKind = "north" | "brain" | "day" | "note";

export interface GalaxyNote {
  id: string;
  kind: StarKind;
  areas: string[];
  anchor: string | null;
  folder: string | null;
  words: number;
  backlinks: number;
  modified?: number;
  person?: boolean;
  met?: number;
  project?: boolean;
}

export interface Cluster extends Vec3 {
  name: string;
  parent: string | null;
  root: string;
  depth: number;
  radius: number;
  extent: number;
  archived: boolean;
  folder: boolean;
  angle: number;
  label: Vec3;
}

export interface Star extends Vec3 {
  id: string;
  kind: StarKind;
  area: string | null;
  size: number;
  center: Vec3;
  archived: boolean;
  rank: number;
}

export interface Bridge {
  star: number;
  area: string;
  points: Vec3[];
}

export interface Collision {
  roots: [string, string];
  stars: number[];
  projects: number;
  from: Vec3;
  via: Vec3;
  to: Vec3;
}

export interface Dust extends Vec3 {
  size: number;
}

export interface Galaxy {
  core: number;
  days: number;
  clusters: Cluster[];
  stars: Star[];
  bridges: Bridge[];
  collisions: Collision[];
  dust: Dust[];
  radius: number;
  starFor: (note: GalaxyNote) => Star;
}

const RADIUS_PER_SQRT_NOTE = 6;
const MIN_CLUSTER_RADIUS = 10;
const NORTH_STAR_SIZE = 22;
const SIZE_KNEE = 5;
const SIZE_SOFTEN = 0.35;
const CORE_GAP = 4;
const DISC_PER_SQRT_NOTE = 9;
const DISC_MIN_SPAN = 3;
const ARM_TWIST = 1.1;
const ARM_FILL = 0.82;
const ARM_DRIFT = 0.5;
const LANE_FILL = 0.9;
const LANE_SPREAD = 0.36;
const STRAND_DEPTH = 1;
const MIN_WEIGHT = 2;
const RADIAL_JITTER = 0.02;
const DISC_THICKNESS = 0.02;
const BULGE_THICKNESS = 0.1;
const BULGE_FALLOFF = 0.2;
const BRAIN_FLATTEN = 0.5;
const WARP = 0.05;
const HALO_GAP = 1.12;
const HALO_THICKNESS = 0.2;
const HALO_HEIGHT = 0.06;
const ARCHIVE_SPREAD = 0.15;
const BRIDGE_STEP = 0.08;
const COLLISION_LIFT = 0.25;
const TIP_GAP = 0.04;
const DUST_PER_GAP = 12;
const DUST_WIDTH = 0.5;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const SWIRL_SPEED = 0.03;

export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

export function parseMet(raw: unknown): number | undefined {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  const match = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(text);
  if (!match) return undefined;
  const [, year, month, day] = match;
  return Date.UTC(Number(year), month ? Number(month) - 1 : 0, day ? Number(day) : 1);
}

export function liftLightness(rgb: [number, number, number], minL: number): [number, number, number] {
  const [r, g, b] = rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = Math.max(minL, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const l3 = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m3 = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s3 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return [
    clamp(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    clamp(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    clamp(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  ];
}

export function starSize(words: number, backlinks: number): number {
  const raw = 1 + 0.8 * Math.log2(1 + backlinks) + 0.4 * Math.log2(1 + words / 250);
  return raw <= SIZE_KNEE ? raw : SIZE_KNEE + (raw - SIZE_KNEE) * SIZE_SOFTEN;
}

export function swirl(p: Vec3, center: Vec3, t: number): Vec3 {
  const dx = p.x - center.x;
  const dz = p.z - center.z;
  const a = t * SWIRL_SPEED;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { x: center.x + dx * cos - dz * sin, y: p.y, z: center.z + dx * sin + dz * cos };
}

export function resolveParents(areas: GalaxyArea[]): Map<string, string | null> {
  const declared = new Map(areas.map((a) => [a.name, a.parent]));
  const parentOf = new Map<string, string | null>();
  for (const { name, parent } of areas) {
    const seen = new Set<string>();
    let n: string | null = name;
    while (n !== null && declared.has(n) && !seen.has(n)) {
      seen.add(n);
      n = declared.get(n) ?? null;
    }
    const cyclic = n === name;
    parentOf.set(name, !cyclic && parent !== null && declared.has(parent) ? parent : null);
  }
  return parentOf;
}

export function yearOf(id: string): string {
  return /(\d{4})-\d{2}-\d{2}/.exec(id)?.[1] ?? UNDATED;
}

export function monthOf(id: string): string {
  return /(\d{4}-\d{2})-\d{2}/.exec(id)?.[1] ?? UNDATED;
}

export function clusterLabel(name: string): string {
  const month = /^\d{4}-(\d{2})$/.exec(name);
  return month ? (MONTHS[Number(month[1]) - 1] ?? name) : name;
}

export const DAYS = "Days";
export const UNDATED = "Undated";

export function collisionPoint(c: Collision, t: number): Vec3 {
  const u = 1 - t;
  const along = (k: "x" | "y" | "z") => u * u * c.from[k] + 2 * u * t * c.via[k] + t * t * c.to[k];
  return { x: along("x"), y: along("y"), z: along("z") };
}

export const collisionName = (c: Collision) => c.roots.join(" × ");

export function layoutGalaxy(givenAreas: GalaxyArea[], givenNotes: GalaxyNote[]): Galaxy {
  const givenNames = new Set(givenAreas.map((a) => a.name));
  const isLooseDay = (n: GalaxyNote) => n.kind === "day" && n.anchor === null && !n.areas.some((a) => givenNames.has(a));
  const dayNotes = givenNotes.filter(isLooseDay);
  const years = [...new Set(dayNotes.map((n) => yearOf(n.id)))].sort();
  const months = [...new Set(dayNotes.map((n) => monthOf(n.id)).filter((m) => m !== UNDATED))].sort();
  const synthetic = new Set(years.length > 0 ? [DAYS, ...years, ...months] : []);
  const areas: GalaxyArea[] = [
    ...givenAreas,
    ...(years.length > 0
      ? [
          { name: DAYS, parent: null },
          ...years.map((name) => ({ name, parent: DAYS })),
          ...months.map((name) => ({ name, parent: name.slice(0, 4) })),
        ]
      : []),
  ];

  const parentOf = resolveParents(areas);
  const archivedSelf = new Set(areas.filter((a) => a.archived).map((a) => a.name));
  const priorityOf = new Map(areas.map((a) => [a.name, a.priority ?? Infinity]));
  const childrenOf = new Map<string | null, string[]>();
  for (const [name, parent] of parentOf) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), name]);
  const lineage = (name: string): string[] => {
    const chain: string[] = [];
    for (let n: string | null = name; n !== null && !chain.includes(n); n = parentOf.get(n) ?? null) chain.push(n);
    return chain;
  };
  const rootOf = (name: string) => lineage(name).at(-1) ?? name;
  const isArchived = (name: string) => lineage(name).some((n) => archivedSelf.has(n));

  const asPlaced = (given: GalaxyNote): GalaxyNote => {
    if (!isLooseDay(given)) return given;
    const month = monthOf(given.id);
    return { ...given, areas: [parentOf.has(month) ? month : yearOf(given.id)] };
  };
  const primaryOf = (note: GalaxyNote): string | null => {
    if (note.anchor !== null && parentOf.has(note.anchor)) return note.anchor;
    const known = [...new Set(note.areas)].filter((a) => parentOf.has(a));
    return known.find((a) => !isArchived(a)) ?? known[0] ?? null;
  };
  const placed = (note: GalaxyNote) => note.kind === "note" || note.kind === "day";

  const notes = givenNotes.map(asPlaced);
  const placedCount = notes.filter(placed).length;

  type Key = [number, number, number];
  const groupOf = (note: GalaxyNote, root: string) =>
    synthetic.has(root) ? "day" : !note.person ? "note" : note.met !== undefined ? "met" : "person";
  const keyOf = (note: GalaxyNote, root: string): Key => {
    const group = groupOf(note, root);
    if (group === "day") {
      const date = Date.parse(/\d{4}-\d{2}-\d{2}/.exec(note.id)?.[0] ?? "");
      return [Number.isFinite(date) ? -date : Number.POSITIVE_INFINITY, 0, hashSeed(note.id)];
    }
    if (group === "met") return [-(note.met ?? 0), 0, hashSeed(note.id)];
    if (group === "person") return [hashSeed(`person:${note.id}`), 0, 0];
    return [-note.backlinks, -note.words, hashSeed(note.id)];
  };
  const laneKey = (note: GalaxyNote, root: string) => `${root}\u0000${groupOf(note, root)}`;
  const before = (a: Key, b: Key) => (a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2]);
  const keysByRoot = new Map<string, Key[]>();
  for (const note of notes) {
    const primary = placed(note) ? primaryOf(note) : null;
    if (primary === null || isArchived(rootOf(primary))) continue;
    const root = rootOf(primary);
    const lane = laneKey(note, root);
    keysByRoot.set(lane, [...(keysByRoot.get(lane) ?? []), keyOf(note, root)]);
  }
  for (const keys of keysByRoot.values()) keys.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
  const rankOf = (note: GalaxyNote, primary: string) => {
    const root = rootOf(primary);
    const keys = keysByRoot.get(laneKey(note, root)) ?? [];
    const key = keyOf(note, root);
    let lo = 0;
    let hi = keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (before(keys[mid], key)) lo = mid + 1;
      else hi = mid;
    }
    return keys.length <= 1 ? 0.5 : Math.min(1, lo / (keys.length - 1));
  };

  const brainCount = notes.filter((n) => n.kind === "brain").length;
  const core = brainCount === 0 ? 0 : Math.max(MIN_CLUSTER_RADIUS, RADIUS_PER_SQRT_NOTE * Math.sqrt(brainCount));
  const inner = Math.max(core * CORE_GAP, MIN_CLUSTER_RADIUS);
  const outer = Math.max(inner * DISC_MIN_SPAN, DISC_PER_SQRT_NOTE * Math.sqrt(placedCount));
  const halo = outer * HALO_GAP;
  const radiusAt = (rank: number) => Math.sqrt(inner ** 2 + (outer ** 2 - inner ** 2) * rank);
  const spiral = (angle: number, r: number) => angle + ARM_TWIST * Math.log(r / inner);
  const warp = (theta: number, r: number) => WARP * outer * Math.sin(theta + 0.7) * (r / outer) ** 2;
  const thickness = (r: number) =>
    outer * (DISC_THICKNESS + BULGE_THICKNESS * Math.exp(-(r - inner) / (outer * BULGE_FALLOFF)));
  const onDisc = (theta: number, r: number, y: number): Vec3 => ({ x: r * Math.sin(theta), y, z: r * Math.cos(theta) });
  const origin = { x: 0, y: 0, z: 0 };

  const direct = new Map<string, number>();
  const subtree = new Map<string, number>();
  for (const note of notes) {
    const primary = placed(note) ? primaryOf(note) : null;
    if (primary === null) continue;
    direct.set(primary, (direct.get(primary) ?? 0) + 1);
    for (const a of lineage(primary)) subtree.set(a, (subtree.get(a) ?? 0) + 1);
  }
  const weightOf = (name: string) => Math.sqrt(Math.max(MIN_WEIGHT, subtree.get(name) ?? 0));

  interface Lane {
    lo: number;
    hi: number;
  }
  const lanes = new Map<string, Lane>();
  const ownLanes = new Map<string, Lane>();
  const splitLane = (name: string, lane: Lane) => {
    lanes.set(name, lane);
    const kids = childrenOf.get(name) ?? [];
    if (synthetic.has(name) || kids.length === 0) {
      ownLanes.set(name, lane);
      for (const kid of kids) splitLane(kid, lane);
      return;
    }
    const ordered = kids
      .slice()
      .sort((a, b) => (priorityOf.get(a) ?? Infinity) - (priorityOf.get(b) ?? Infinity) || weightOf(b) - weightOf(a) || a.localeCompare(b));
    const left = ordered.filter((_, i) => i % 2 === 1).reverse();
    const right = ordered.filter((_, i) => i % 2 === 0);
    const slots: (string | null)[] = [...left, null, ...right];
    const weights = slots.map((slot) => (slot === null ? Math.sqrt(direct.get(name) ?? 0) : weightOf(slot)));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    let at = lane.lo;
    slots.forEach((slot, i) => {
      const w = ((lane.hi - lane.lo) * weights[i]) / sum;
      if (slot === null) ownLanes.set(name, { lo: at, hi: at + w });
      else {
        const pad = (w * (1 - LANE_FILL)) / 2;
        splitLane(slot, { lo: at + pad, hi: at + w - pad });
      }
      at += w;
    });
  };
  const liveRoots = (childrenOf.get(null) ?? [])
    .filter((n) => !archivedSelf.has(n))
    .sort((a, b) => (priorityOf.get(a) ?? Infinity) - (priorityOf.get(b) ?? Infinity) || a.localeCompare(b));
  const areaRoots = liveRoots.filter((n) => !synthetic.has(n));
  const typicalArm = areaRoots.length > 0 ? areaRoots.reduce((sum, n) => sum + weightOf(n), 0) / areaRoots.length : 1;
  const armWeight = (root: string) => (synthetic.has(root) ? typicalArm : weightOf(root));
  const totalWeight = liveRoots.reduce((sum, n) => sum + armWeight(n), 0) || 1;
  let start = 0;
  const gaps: { angle: number; width: number }[] = [];
  for (const root of liveRoots) {
    const w = (2 * Math.PI * armWeight(root)) / totalWeight;
    gaps.push({ angle: -start, width: w * (1 - ARM_FILL) });
    const drift = (seededRandom(hashSeed(`arm:${root}`))() * 2 - 1) * ARM_DRIFT * ((w * (1 - ARM_FILL)) / 2);
    const mid = -(start + w / 2 + drift);
    splitLane(root, { lo: mid - (w * ARM_FILL) / 2, hi: mid + (w * ARM_FILL) / 2 });
    start += w;
  }
  const haloAngle = (root: string) => seededRandom(hashSeed(`halo:${root}`))() * 2 * Math.PI;

  const ranksOf = new Map<string, number[]>();
  for (const note of notes) {
    const primary = placed(note) ? primaryOf(note) : null;
    if (primary === null) continue;
    const rank = rankOf(note, primary);
    for (const a of lineage(primary)) ranksOf.set(a, [...(ranksOf.get(a) ?? []), rank]);
  }
  const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

  const clusters = new Map<string, Cluster>();
  const clusterRank = new Map<string, number>();
  for (const area of areas) {
    const name = area.name;
    if (clusters.has(name)) continue;
    const root = rootOf(name);
    const lane = lanes.get(name);
    const base = {
      name,
      parent: parentOf.get(name) ?? null,
      root,
      depth: lineage(name).length - 1,
      archived: isArchived(name),
      folder: synthetic.has(name),
    };
    if (!lane) {
      const angle = haloAngle(root);
      const at = onDisc(angle, halo, 0);
      clusters.set(name, { ...base, angle, radius: MIN_CLUSTER_RADIUS, extent: MIN_CLUSTER_RADIUS, label: at, ...at });
      clusterRank.set(name, 1);
      continue;
    }
    const ranks = (ranksOf.get(name) ?? []).slice().sort((a, b) => a - b);
    const median = ranks.length > 0 ? quantile(ranks, 0.5) : 0.5;
    clusterRank.set(name, median);
    const r = radiusAt(median);
    const angle = (lane.lo + lane.hi) / 2;
    const theta = spiral(angle, r);
    const width = Math.max(MIN_CLUSTER_RADIUS, (r * (lane.hi - lane.lo)) / 2);
    const span = ranks.length > 0 ? (radiusAt(quantile(ranks, 0.9)) - radiusAt(quantile(ranks, 0.1))) / 2 : 0;
    const at = onDisc(theta, r, warp(theta, r));
    const tipR = Math.min(halo * 0.98, radiusAt(ranks.length > 0 ? quantile(ranks, 0.97) : 1) + TIP_GAP * outer);
    const tipTheta = spiral(angle, tipR);
    const label = base.depth === 0 ? onDisc(tipTheta, tipR, warp(tipTheta, tipR)) : at;
    clusters.set(name, { ...base, angle, radius: width, extent: Math.max(width, span), label, ...at });
  }

  const starFor = (given: GalaxyNote): Star => {
    const note = asPlaced(given);
    const rand = seededRandom(hashSeed(note.id));
    const size = starSize(note.words, note.backlinks);
    if (note.kind === "north") {
      return { id: note.id, kind: "north", area: null, archived: false, rank: 0, size: Math.max(size, NORTH_STAR_SIZE), center: origin, ...origin };
    }
    if (note.kind === "brain") {
      const dir = { x: gaussian(rand), y: gaussian(rand) * BRAIN_FLATTEN, z: gaussian(rand) };
      const k = (core * (0.6 + 0.4 * rand())) / (Math.hypot(dir.x, dir.y, dir.z) || 1);
      return { id: note.id, kind: "brain", area: null, archived: false, rank: 0, size, center: origin, x: dir.x * k, y: dir.y * k, z: dir.z * k };
    }
    const kind = isLooseDay(given) ? "day" : "note";
    const anchor = note.anchor !== null ? clusters.get(note.anchor) : undefined;
    if (anchor) {
      return {
        id: note.id,
        kind: "note",
        area: anchor.name,
        archived: anchor.archived,
        rank: clusterRank.get(anchor.name) ?? 0.5,
        size,
        center: origin,
        x: anchor.x,
        y: anchor.y,
        z: anchor.z,
      };
    }
    const primary = primaryOf(note);
    const lane = primary !== null ? (ownLanes.get(primary) ?? lanes.get(primary)) : undefined;
    if (primary === null || !lane) {
      const archivedRoot = primary !== null;
      const theta = archivedRoot ? haloAngle(rootOf(primary)) + gaussian(rand) * ARCHIVE_SPREAD : rand() * 2 * Math.PI;
      const r = halo * (1 + HALO_THICKNESS * rand());
      return {
        id: note.id,
        kind: archivedRoot ? kind : "note",
        area: primary,
        archived: true,
        rank: 1,
        size,
        center: origin,
        ...onDisc(theta, r, gaussian(rand) * outer * HALO_HEIGHT),
      };
    }
    const rank = rankOf(note, primary);
    const base = radiusAt(rank);
    const strand = base * (lane.hi - lane.lo) * LANE_SPREAD;
    const scattered = base + gaussian(rand) * RADIAL_JITTER * outer + gaussian(rand) * strand;
    const inside = scattered < inner ? 2 * inner - scattered : scattered > outer ? 2 * outer - scattered : scattered;
    const r = Math.min(outer, Math.max(inner, inside));
    const theta = spiral((lane.lo + lane.hi) / 2 + gaussian(rand) * LANE_SPREAD * (lane.hi - lane.lo), r);
    return {
      id: note.id,
      kind,
      area: primary,
      archived: isArchived(primary),
      rank,
      size,
      center: origin,
      ...onDisc(theta, r, gaussian(rand) * Math.min(thickness(r), strand * STRAND_DEPTH) + warp(theta, r)),
    };
  };

  const stars = givenNotes.map(starFor);
  const bridges: Bridge[] = [];
  notes.forEach((note, i) => {
    const star = stars[i];
    if (note.anchor !== null || star.area === null || star.archived || !placed(note)) return;
    const r = Math.hypot(star.x, star.z);
    const from = Math.atan2(star.x, star.z);
    const root = rootOf(star.area);
    for (const other of new Set(note.areas)) {
      const lane = lanes.get(other);
      if (!lane || rootOf(other) === root || isArchived(other)) continue;
      const own = ownLanes.get(other) ?? lane;
      const to = spiral((own.lo + own.hi) / 2, r);
      const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
      const steps = Math.max(2, Math.ceil(Math.abs(delta) / BRIDGE_STEP));
      const endY = warp(to, r);
      bridges.push({
        star: i,
        area: other,
        points: Array.from({ length: steps + 1 }, (_, k) => {
          const t = k / steps;
          return onDisc(from + delta * t, r, star.y + (endY - star.y) * t);
        }),
      });
    }
  });

  const byPair = new Map<string, Collision>();
  notes.forEach((note, i) => {
    if (note.anchor !== null || !placed(note) || stars[i].archived) return;
    const roots = [
      ...new Set(note.areas.filter((a) => parentOf.has(a) && !isArchived(a)).map(rootOf)),
    ]
      .filter((r) => !synthetic.has(r))
      .sort();
    for (let a = 0; a < roots.length; a++) {
      for (let b = a + 1; b < roots.length; b++) {
        const key = `${roots[a]}\u0000${roots[b]}`;
        let collision = byPair.get(key);
        if (!collision) {
          const from = clusters.get(roots[a]) as Cluster;
          const to = clusters.get(roots[b]) as Cluster;
          const chord = Math.hypot(from.x - to.x, from.z - to.z);
          const via = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + COLLISION_LIFT * chord, z: (from.z + to.z) / 2 };
          collision = { roots: [roots[a], roots[b]], stars: [], projects: 0, from: { x: from.x, y: from.y, z: from.z }, via, to: { x: to.x, y: to.y, z: to.z } };
          byPair.set(key, collision);
        }
        collision.stars.push(i);
        if (note.project) collision.projects++;
      }
    }
  });
  const collisions = [...byPair.values()].sort((a, b) => b.stars.length - a.stars.length || b.projects - a.projects);

  const dust: Dust[] = gaps.flatMap((gap) => {
    const rand = seededRandom(hashSeed(`dust:${gap.angle.toFixed(6)}`));
    return Array.from({ length: DUST_PER_GAP }, () => {
      const r = Math.sqrt(inner ** 2 + (outer ** 2 - inner ** 2) * rand());
      const theta = spiral(gap.angle + (rand() - 0.5) * gap.width * 0.3, r);
      return { ...onDisc(theta, r, warp(theta, r)), size: r * gap.width * DUST_WIDTH * (0.7 + 0.6 * rand()) };
    });
  });

  return {
    core,
    days: core,
    clusters: [...clusters.values()],
    stars,
    bridges,
    collisions,
    dust,
    radius: halo * (1 + HALO_THICKNESS),
    starFor,
  };
}

export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_LABEL_SLOTS = 12;

function boxesOverlap(a: LabelBox, b: LabelBox, gap: number): boolean {
  return Math.abs(a.x - b.x) * 2 < a.width + b.width + gap && Math.abs(a.y - b.y) * 2 < a.height + b.height + gap;
}

function slotOrder(preferred: number): number[] {
  const order = [preferred, 0];
  for (let k = 1; k <= MAX_LABEL_SLOTS; k++) order.push(k, -k);
  return order;
}

export function spreadLabels(boxes: (LabelBox | null)[], gap: number, preferred: number[] = []): number[] {
  const placed: LabelBox[] = [];
  return boxes.map((box, i) => {
    if (!box) return 0;
    for (const slot of slotOrder(preferred[i] ?? 0)) {
      const moved = { ...box, y: box.y + slot * (box.height + gap) };
      if (!placed.some((p) => boxesOverlap(p, moved, gap))) {
        placed.push(moved);
        return slot;
      }
    }
    placed.push(box);
    return 0;
  });
}
