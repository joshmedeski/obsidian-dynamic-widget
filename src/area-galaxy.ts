export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GalaxyArea {
  name: string;
  parent: string | null;
  archived?: boolean;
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
}

export interface Star extends Vec3 {
  id: string;
  kind: StarKind;
  area: string | null;
  size: number;
  center: Vec3;
  archived: boolean;
}

export interface GalaxyOptions {
  archivedFolders?: string[];
}

export interface Galaxy {
  core: number;
  days: number;
  clusters: Cluster[];
  stars: Star[];
  radius: number;
}

const RADIUS_PER_SQRT_NOTE = 6;
const MIN_CLUSTER_RADIUS = 10;
const PACKING = 0.85;
const AFFINITY_PULL = 0.5;
const OBSTACLE_STEP = 1.02;
const STEM_DIRECTION = { x: 0, y: -0.85, z: -0.53 };
const BRAIN_FISSURE = 0.2;
const BRAIN_WIDTH = 0.55;
const BRAIN_TOP = 0.6;
const BRAIN_BOTTOM = 0.45;
const BRAIN_LENGTH = 1;
const STAR_SPREAD = 0.6;
const HALO_GAP = 1.3;
const HALO_THICKNESS = 0.12;
const CORE_GAP = 1.1;
const ARCHIVE_GAP = 1.15;
const NORTH_STAR_SIZE = 9;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export const SWIRL_SPEED = 0.06;
export const SWIRL_FALLOFF = 40;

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

export function fibonacciSphere(i: number, n: number): Vec3 {
  const y = 1 - (2 * i + 1) / n;
  const r = Math.sqrt(1 - y * y);
  return { x: Math.cos(GOLDEN_ANGLE * i) * r, y, z: Math.sin(GOLDEN_ANGLE * i) * r };
}

export function starSize(words: number, backlinks: number): number {
  return 1 + 0.8 * Math.log2(1 + backlinks) + 0.4 * Math.log2(1 + words / 250);
}

export function swirl(p: Vec3, center: Vec3, t: number): Vec3 {
  const dx = p.x - center.x;
  const dz = p.z - center.z;
  const d = Math.hypot(dx, p.y - center.y, dz);
  const a = (t * SWIRL_SPEED) / (1 + d / SWIRL_FALLOFF);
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

type Shape = (d: Vec3) => Vec3;
const sphere: Shape = (d) => d;

export function brainShape(d: Vec3): Vec3 {
  const side = d.x < 0 ? -1 : 1;
  return {
    x: side * BRAIN_FISSURE + d.x * BRAIN_WIDTH,
    y: d.y * (d.y > 0 ? BRAIN_TOP : BRAIN_BOTTOM),
    z: d.z * BRAIN_LENGTH,
  };
}

function shellDirs(n: number, shape: Shape): Vec3[] {
  return Array.from({ length: n }, (_, i) => shape(fibonacciSphere(i, n)));
}

interface Obstacle extends Vec3 {
  extent: number;
}

interface ShellFit {
  dirs: Vec3[];
  extents: number[];
  min: number;
  clear?: number;
  pack?: (i: number, j: number) => number;
  obstacles?: Obstacle[];
}

const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const sub = (a: Vec3, b: Vec3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (v: Vec3, k: number) => ({ x: v.x * k, y: v.y * k, z: v.z * k });

function fitShell({ dirs, extents, min, clear = -Infinity, pack = () => PACKING, obstacles = [] }: ShellFit): number {
  if (dirs.length === 0) return 0;
  let r = min;
  dirs.forEach((a, i) => {
    r = Math.max(r, (clear + extents[i]) / len(a));
    for (let j = i + 1; j < dirs.length; j++) r = Math.max(r, (pack(i, j) * (extents[i] + extents[j])) / len(sub(a, dirs[j])));
  });
  const blocked = () =>
    obstacles.some((o) => dirs.some((d, i) => len(sub(scale(d, r), o)) < PACKING * (extents[i] + o.extent)));
  while (r > 0 && blocked()) r *= OBSTACLE_STEP;
  return r;
}

function arrange(kids: string[], dirs: Vec3[], shared: (a: string, b: string) => number): string[] {
  const slots: (string | null)[] = dirs.map(() => null);
  const remaining = kids.slice();
  const placed: { name: string; dir: Vec3 }[] = [];
  const pull = (name: string) => placed.reduce((sum, p) => sum + shared(name, p.name), 0);
  while (remaining.length > 0) {
    let pick = 0;
    remaining.forEach((name, i) => {
      if (pull(name) > pull(remaining[pick])) pick = i;
    });
    const name = remaining.splice(pick, 1)[0];
    let slot = -1;
    let best = Infinity;
    slots.forEach((taken, i) => {
      if (taken !== null) return;
      const cost = placed.reduce((sum, p) => sum + shared(name, p.name) * len(sub(dirs[i], p.dir)), 0);
      if (cost < best) {
        best = cost;
        slot = i;
      }
    });
    slots[slot] = name;
    placed.push({ name, dir: dirs[slot] });
  }
  return slots as string[];
}

export function yearOf(id: string): string {
  return /(\d{4})-\d{2}-\d{2}/.exec(id)?.[1] ?? UNDATED;
}

export const UNSORTED = "Unsorted";
export const DAYS = "Days";
export const UNDATED = "Undated";

export function layoutGalaxy(
  givenAreas: GalaxyArea[],
  givenNotes: GalaxyNote[],
  options: GalaxyOptions = {},
): Galaxy {
  const givenNames = new Set(givenAreas.map((a) => a.name));
  const dayNotes = new Set(
    givenNotes.filter((n) => n.kind === "day" && n.anchor === null && !n.areas.some((a) => givenNames.has(a))),
  );
  const years = [...new Set([...dayNotes].map((n) => yearOf(n.id)))].sort();
  const synthetic = new Set(years.length > 0 ? [DAYS, ...years] : []);
  const areas: GalaxyArea[] = [
    ...givenAreas,
    ...(years.length > 0 ? [{ name: DAYS, parent: null }, ...years.map((name) => ({ name, parent: DAYS }))] : []),
  ];
  const notes = givenNotes.map((n) => (dayNotes.has(n) ? { ...n, areas: [yearOf(n.id)] } : n));

  const parentOf = resolveParents(areas);
  const areaNames = new Set(areas.map((a) => a.name));
  const filed = (note: GalaxyNote) => note.anchor !== null || note.areas.some((n) => areaNames.has(n));
  const isUnsorted = (note: GalaxyNote) => note.kind === "note" && !filed(note);
  const archivedFolders = new Set(options.archivedFolders ?? []);

  const brainCount = notes.filter((n) => n.kind === "brain").length;
  const core = brainCount === 0 ? 0 : Math.max(MIN_CLUSTER_RADIUS, RADIUS_PER_SQRT_NOTE * Math.sqrt(brainCount));
  const days = core;
  const sizeFor = (count: number) => Math.max(MIN_CLUSTER_RADIUS, RADIUS_PER_SQRT_NOTE * Math.sqrt(count));
  const origin = { x: 0, y: 0, z: 0 };
  const clusters = new Map<string, Cluster>();

  const direct = new Map(areas.map((a) => [a.name, 0]));
  for (const note of notes) {
    if (note.kind !== "note" && note.kind !== "day") continue;
    for (const name of new Set(note.areas)) if (direct.has(name)) direct.set(name, (direct.get(name) ?? 0) + 1);
  }
  const unsortedCount = notes.filter(isUnsorted).length;

  const lineage = (name: string): string[] => {
    const chain: string[] = [];
    for (let n: string | null = name; n !== null && !chain.includes(n); n = parentOf.get(n) ?? null) chain.push(n);
    return chain;
  };
  const subtreeCount = new Map<string, number>();
  const sharedCount = new Map<string, number>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  for (const note of notes) {
    if (note.kind !== "note" && note.kind !== "day") continue;
    const touched = [...new Set(note.areas.filter((n) => areaNames.has(n)).flatMap(lineage))];
    touched.forEach((a, i) => {
      subtreeCount.set(a, (subtreeCount.get(a) ?? 0) + 1);
      for (let j = i + 1; j < touched.length; j++) {
        const k = pairKey(a, touched[j]);
        sharedCount.set(k, (sharedCount.get(k) ?? 0) + 1);
      }
    });
  }
  const shared = (a: string, b: string) => sharedCount.get(pairKey(a, b)) ?? 0;
  const share = (a: string, b: string) =>
    Math.min(1, shared(a, b) / Math.max(1, Math.min(subtreeCount.get(a) ?? 0, subtreeCount.get(b) ?? 0)));

  const childrenOf = new Map<string | null, string[]>();
  for (const [name, parent] of parentOf) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), name]);

  const radiusOf = (name: string) => sizeFor(direct.get(name) ?? 0);

  const kidsOf = (parent: string | null) =>
    (childrenOf.get(parent) ?? []).slice().sort((a, b) => extentOf(b) - extentOf(a) || a.localeCompare(b));
  const shellFor = (kids: string[], shape: Shape, min: number, clear?: number, obstacles?: Obstacle[]) => {
    const dirs = shellDirs(kids.length, shape);
    const order = arrange(kids, dirs, shared);
    const r = fitShell({
      dirs,
      extents: order.map(extentOf),
      min,
      clear,
      obstacles,
      pack: (i, j) => PACKING * (1 - AFFINITY_PULL * share(order[i], order[j])),
    });
    return { order, dirs, r };
  };
  const extents = new Map<string, number>();
  const extentOf = (name: string): number => {
    const cached = extents.get(name);
    if (cached !== undefined) return cached;
    const kids = kidsOf(name);
    const own = radiusOf(name);
    const extent = kids.length === 0 ? own : Math.max(own, shellFor(kids, sphere, own).r + Math.max(...kids.map(extentOf)));
    extents.set(name, extent);
    return extent;
  };

  const archivedSelf = new Set(areas.filter((a) => a.archived).map((a) => a.name));
  const place = (
    kids: string[],
    parent: string | null,
    center: Vec3,
    min: number,
    depth: number,
    root: string | null,
    shape: Shape = sphere,
    clear?: number,
    obstacles?: Obstacle[],
  ) => {
    const { order, dirs, r: shell } = shellFor(kids, shape, min, clear, obstacles);
    order.forEach((name, i) => {
      const dir = dirs[i];
      const c: Cluster = {
        name,
        parent,
        root: root ?? name,
        depth,
        radius: radiusOf(name),
        extent: extentOf(name),
        archived: archivedSelf.has(name) || (parent !== null && (clusters.get(parent)?.archived ?? false)),
        folder: synthetic.has(name),
        x: center.x + dir.x * shell,
        y: center.y + dir.y * shell,
        z: center.z + dir.z * shell,
      };
      clusters.set(name, c);
      place(kidsOf(name), name, c, c.radius, depth + 1, root ?? name);
    });
  };
  const unsortedRadius = sizeFor(unsortedCount);
  const unsortedDistance = days * CORE_GAP + unsortedRadius;
  const unsorted: Cluster | null =
    unsortedCount === 0
      ? null
      : {
          name: UNSORTED,
          parent: null,
          root: UNSORTED,
          depth: 0,
          radius: unsortedRadius,
          extent: unsortedRadius,
          archived: false,
          folder: true,
          ...scale(STEM_DIRECTION, unsortedDistance / len(STEM_DIRECTION)),
        };
  const stem = unsorted ? [unsorted] : [];

  const liveRoots = kidsOf(null).filter((n) => !archivedSelf.has(n));
  const archivedRoots = kidsOf(null).filter((n) => archivedSelf.has(n));
  place(liveRoots, null, origin, 0, 0, null, brainShape, days * CORE_GAP, stem);

  const reach = () => {
    let r = unsorted ? unsortedDistance + unsortedRadius : days * CORE_GAP;
    for (const c of clusters.values()) r = Math.max(r, Math.hypot(c.x, c.y, c.z) + c.extent);
    return r;
  };
  if (archivedRoots.length > 0) {
    place(archivedRoots, null, origin, 0, 0, null, brainShape, reach() * ARCHIVE_GAP, stem);
  }
  if (unsorted) clusters.set(UNSORTED, unsorted);
  const extent = reach();
  const halo = extent * HALO_GAP + MIN_CLUSTER_RADIUS;

  const stars = notes.map((note, i): Star => {
    const rand = seededRandom(hashSeed(note.id));
    const size = starSize(note.words, note.backlinks);
    if (note.kind === "north") {
      return { id: note.id, kind: "north", area: null, archived: false, size: Math.max(size, NORTH_STAR_SIZE), center: origin, ...origin };
    }
    if (note.kind === "brain") {
      const dir = { x: gaussian(rand), y: gaussian(rand), z: gaussian(rand) };
      const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
      const dist = core * (0.6 + 0.4 * rand());
      return {
        id: note.id,
        kind: "brain",
        area: null,
        archived: false,
        size,
        center: origin,
        x: (dir.x / len) * dist,
        y: (dir.y / len) * dist,
        z: (dir.z / len) * dist,
      };
    }
    const anchor = note.anchor !== null ? clusters.get(note.anchor) : undefined;
    if (anchor) {
      const center = { x: anchor.x, y: anchor.y, z: anchor.z };
      return { id: note.id, kind: "note", area: anchor.name, archived: anchor.archived, size, center, ...center };
    }

    if (isUnsorted(note) && unsorted) {
      const center = { x: unsorted.x, y: unsorted.y, z: unsorted.z };
      const sigma = unsorted.radius * STAR_SPREAD;
      return {
        id: note.id,
        kind: "note",
        area: UNSORTED,
        archived: note.folder !== null && archivedFolders.has(note.folder),
        size,
        center,
        x: center.x + gaussian(rand) * sigma,
        y: center.y + gaussian(rand) * sigma,
        z: center.z + gaussian(rand) * sigma,
      };
    }

    const all = [...new Set(note.areas)].flatMap((n) => clusters.get(n) ?? []);
    const live = all.filter((c) => !c.archived);
    const known = live.length > 0 ? live : all;

    const mean = (k: "x" | "y" | "z" | "radius") => known.reduce((s, c) => s + c[k], 0) / known.length;
    const center = { x: mean("x"), y: mean("y"), z: mean("z") };
    const sigma = mean("radius") * STAR_SPREAD;
    return {
      id: note.id,
      kind: dayNotes.has(givenNotes[i]) ? "day" : "note",
      area: known[0].name,
      archived: known[0].archived,
      size,
      center,
      x: center.x + gaussian(rand) * sigma,
      y: center.y + gaussian(rand) * sigma,
      z: center.z + gaussian(rand) * sigma,
    };
  });

  return { core, days, clusters: [...clusters.values()], stars, radius: halo * (1 + 3 * HALO_THICKNESS) };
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
