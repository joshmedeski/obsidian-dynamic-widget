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
  created?: number;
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
}

export interface Star extends Vec3 {
  id: string;
  kind: StarKind;
  area: string | null;
  size: number;
  center: Vec3;
  archived: boolean;
}

export interface Bridge {
  star: number;
  points: Vec3[];
}

export interface Galaxy {
  core: number;
  days: number;
  clusters: Cluster[];
  stars: Star[];
  bridges: Bridge[];
  radius: number;
  starFor: (note: GalaxyNote) => Star;
}

const RADIUS_PER_SQRT_NOTE = 6;
const MIN_CLUSTER_RADIUS = 10;
const NORTH_STAR_SIZE = 16;
const CORE_GAP = 3;
const DISC_PER_SQRT_NOTE = 9;
const DISC_MIN_SPAN = 3;
const ARM_TWIST = 1.1;
const ARM_FILL = 0.6;
const ARM_DRIFT = 0.5;
const LANE_FILL = 0.8;
const LANE_SPREAD = 0.3;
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

export function starSize(words: number, backlinks: number): number {
  return 1 + 0.8 * Math.log2(1 + backlinks) + 0.4 * Math.log2(1 + words / 250);
}

export function swirl(p: Vec3, center: Vec3, t: number): Vec3 {
  const dx = p.x - center.x;
  const dz = p.z - center.z;
  const a = t * SWIRL_SPEED;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { x: center.x + dx * cos - dz * sin, y: p.y, z: center.z + dx * sin + dz * cos };
}

function resolveParents(areas: GalaxyArea[]): Map<string, string | null> {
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
  const times = notes
    .filter(placed)
    .map((n) => n.created ?? 0)
    .sort((a, b) => a - b);
  const ageOf = (created = 0) => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= created) lo = mid + 1;
      else hi = mid;
    }
    return times.length <= 1 ? 0.5 : Math.min(1, (times.length - lo) / (times.length - 1));
  };

  const brainCount = notes.filter((n) => n.kind === "brain").length;
  const core = brainCount === 0 ? 0 : Math.max(MIN_CLUSTER_RADIUS, RADIUS_PER_SQRT_NOTE * Math.sqrt(brainCount));
  const inner = Math.max(core * CORE_GAP, MIN_CLUSTER_RADIUS);
  const outer = Math.max(inner * DISC_MIN_SPAN, DISC_PER_SQRT_NOTE * Math.sqrt(times.length));
  const halo = outer * HALO_GAP;
  const radiusAt = (age: number) => Math.sqrt(inner ** 2 + (outer ** 2 - inner ** 2) * age);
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
  for (const root of liveRoots) {
    const w = (2 * Math.PI * armWeight(root)) / totalWeight;
    const drift = (seededRandom(hashSeed(`arm:${root}`))() * 2 - 1) * ARM_DRIFT * ((w * (1 - ARM_FILL)) / 2);
    const mid = start + w / 2 + drift;
    splitLane(root, { lo: mid - (w * ARM_FILL) / 2, hi: mid + (w * ARM_FILL) / 2 });
    start += w;
  }
  const haloAngle = (root: string) => seededRandom(hashSeed(`halo:${root}`))() * 2 * Math.PI;

  const agesOf = new Map<string, number[]>();
  for (const note of notes) {
    const primary = placed(note) ? primaryOf(note) : null;
    if (primary === null) continue;
    for (const a of lineage(primary)) agesOf.set(a, [...(agesOf.get(a) ?? []), ageOf(note.created)]);
  }
  const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

  const clusters = new Map<string, Cluster>();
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
      clusters.set(name, { ...base, angle, radius: MIN_CLUSTER_RADIUS, extent: MIN_CLUSTER_RADIUS, ...onDisc(angle, halo, 0) });
      continue;
    }
    const ages = (agesOf.get(name) ?? []).slice().sort((a, b) => a - b);
    const r = radiusAt(ages.length > 0 ? quantile(ages, 0.5) : 0.5);
    const angle = (lane.lo + lane.hi) / 2;
    const theta = spiral(angle, r);
    const width = Math.max(MIN_CLUSTER_RADIUS, (r * (lane.hi - lane.lo)) / 2);
    const span = ages.length > 0 ? (radiusAt(quantile(ages, 0.9)) - radiusAt(quantile(ages, 0.1))) / 2 : 0;
    clusters.set(name, { ...base, angle, radius: width, extent: Math.max(width, span), ...onDisc(theta, r, warp(theta, r)) });
  }

  const starFor = (given: GalaxyNote): Star => {
    const note = asPlaced(given);
    const rand = seededRandom(hashSeed(note.id));
    const size = starSize(note.words, note.backlinks);
    if (note.kind === "north") {
      return { id: note.id, kind: "north", area: null, archived: false, size: Math.max(size, NORTH_STAR_SIZE), center: origin, ...origin };
    }
    if (note.kind === "brain") {
      const dir = { x: gaussian(rand), y: gaussian(rand) * BRAIN_FLATTEN, z: gaussian(rand) };
      const k = (core * (0.6 + 0.4 * rand())) / (Math.hypot(dir.x, dir.y, dir.z) || 1);
      return { id: note.id, kind: "brain", area: null, archived: false, size, center: origin, x: dir.x * k, y: dir.y * k, z: dir.z * k };
    }
    const kind = isLooseDay(given) ? "day" : "note";
    const anchor = note.anchor !== null ? clusters.get(note.anchor) : undefined;
    if (anchor) {
      return { id: note.id, kind: "note", area: anchor.name, archived: anchor.archived, size, center: origin, x: anchor.x, y: anchor.y, z: anchor.z };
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
        size,
        center: origin,
        ...onDisc(theta, r, gaussian(rand) * outer * HALO_HEIGHT),
      };
    }
    const r = Math.max(inner, radiusAt(ageOf(note.created)) + gaussian(rand) * RADIAL_JITTER * outer);
    const theta = spiral((lane.lo + lane.hi) / 2 + gaussian(rand) * LANE_SPREAD * (lane.hi - lane.lo), r);
    return {
      id: note.id,
      kind,
      area: primary,
      archived: isArchived(primary),
      size,
      center: origin,
      ...onDisc(theta, r, gaussian(rand) * thickness(r) + warp(theta, r)),
    };
  };

  const stars = givenNotes.map(starFor);
  const bridges: Bridge[] = [];
  notes.forEach((note, i) => {
    const star = stars[i];
    if (note.anchor !== null || star.area === null || star.archived || !placed(note)) return;
    const r = Math.hypot(star.x, star.z);
    const from = Math.atan2(star.x, star.z);
    const skip = new Set(lineage(star.area));
    for (const other of new Set(note.areas)) {
      const lane = lanes.get(other);
      if (!lane || skip.has(other) || isArchived(other)) continue;
      const own = ownLanes.get(other) ?? lane;
      const to = spiral((own.lo + own.hi) / 2, r);
      const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
      const steps = Math.max(2, Math.ceil(Math.abs(delta) / BRIDGE_STEP));
      const endY = warp(to, r);
      bridges.push({
        star: i,
        points: Array.from({ length: steps + 1 }, (_, k) => {
          const t = k / steps;
          return onDisc(from + delta * t, r, star.y + (endY - star.y) * t);
        }),
      });
    }
  });

  return {
    core,
    days: core,
    clusters: [...clusters.values()],
    stars,
    bridges,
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
