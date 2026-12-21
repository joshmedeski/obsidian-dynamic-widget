import {
  DAYS,
  type GalaxyArea,
  type GalaxyNote,
  UNDATED,
  hashSeed,
  monthOf,
  resolveParents,
  seededRandom,
  starSize,
  yearOf,
} from "./area-galaxy.ts";

export type LotKind = "hall" | "civic" | "tower" | "house" | "site";

export interface Lot {
  id: string;
  kind: LotKind;
  area: string | null;
  root: string;
  mixed: string | null;
  archived: boolean;
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  height: number;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface District extends Rect {
  name: string;
  parent: string | null;
  root: string;
  depth: number;
  archived: boolean;
}

export interface Block extends Rect {
  area: string;
  root: string;
  archived: boolean;
}

export interface City {
  lots: Lot[];
  districts: District[];
  blocks: Block[];
  civic: Rect;
  bounds: Rect;
  radius: number;
}

export const HISTORIC = "Historic District";
export const PERMIT_OFFICE = "Permit Office";
export const PITCH = 1;
export const STREET = 0.8;
export const AVENUE = 1.8;
export const BOULEVARD = 3.5;
const SIDEWALK = 0.25;
const FOOTPRINT = 0.78;
const BLOCK_COLS = 6;
const BLOCK_ROWS = 3;
export const HALL_TOWER = 0.6;
const HALL_SIZE = 4;
const HALL_WALK = 1;
const HEIGHT_BASE = 0.5;
const HEIGHT_POW = 1.7;
const HOUSE_HEIGHT = 0.45;
const HALL_OVER = 1.3;
const HEIGHT_JITTER = 0.15;
const EPS = 1e-6;

export function buildingHeight(words: number, backlinks: number): number {
  return HEIGHT_BASE * starSize(words, backlinks) ** HEIGHT_POW;
}

interface Item {
  w: number;
  d: number;
  put: (x: number, z: number) => void;
}

const touches = (a: Rect, b: Rect, gap: number) =>
  a.x0 < b.x1 + gap - EPS && b.x0 < a.x1 + gap - EPS && a.z0 < b.z1 + gap - EPS && b.z0 < a.z1 + gap - EPS;

export function pack(sizes: { w: number; d: number }[], gap: number): Rect[] {
  const at: Rect[] = [];
  for (const { w, d } of sizes) {
    if (!at.length) {
      at.push({ x0: -w / 2, z0: -d / 2, x1: w / 2, z1: d / 2 });
      continue;
    }
    const extent = Math.max(...at.map((r) => Math.max(-r.x0, r.x1, -r.z0, r.z1)));
    let best = { rect: at[0], reach: Number.POSITIVE_INFINITY, near: Number.POSITIVE_INFINITY };
    for (const p of at) {
      const beside = [p.x1 + gap, p.x0 - gap - w].flatMap((x) => [p.z0, p.z1 - d].map((z) => [x, z]));
      const stacked = [p.z1 + gap, p.z0 - gap - d].flatMap((z) => [p.x0, p.x1 - w].map((x) => [x, z]));
      for (const [x, z] of [...beside, ...stacked]) {
        const rect = { x0: x, z0: z, x1: x + w, z1: z + d };
        if (at.some((q) => touches(rect, q, gap))) continue;
        const reach = Math.max(extent, -rect.x0, rect.x1, -rect.z0, rect.z1);
        const near = Math.hypot(x + w / 2, z + d / 2);
        if (reach < best.reach - EPS || (reach < best.reach + EPS && near < best.near)) best = { rect, reach, near };
      }
    }
    at.push(best.rect);
  }
  return at;
}

function group(items: Item[], gap: number, pad: number, onPut?: (rect: Rect) => void): Item {
  const at = pack(items, gap);
  const x0 = Math.min(...at.map((r) => r.x0));
  const z0 = Math.min(...at.map((r) => r.z0));
  const w = Math.max(...at.map((r) => r.x1)) - x0 + pad * 2;
  const d = Math.max(...at.map((r) => r.z1)) - z0 + pad * 2;
  return {
    w,
    d,
    put: (x, z) => {
      onPut?.({ x0: x, z0: z, x1: x + w, z1: z + d });
      items.forEach((item, i) => item.put(x + pad + at[i].x0 - x0, z + pad + at[i].z0 - z0));
    },
  };
}

function cells(cols: number, rows: number): { cx: number; cz: number }[] {
  const all = Array.from({ length: cols * rows }, (_, i) => ({ cx: (i % cols) + 0.5, cz: Math.floor(i / cols) + 0.5 }));
  const mx = cols / 2;
  const mz = rows / 2;
  return all.sort((a, b) => Math.hypot(a.cx - mx, a.cz - mz) - Math.hypot(b.cx - mx, b.cz - mz) || a.cz - b.cz || a.cx - b.cx);
}

export function areaTree(givenAreas: GalaxyArea[], givenNotes: GalaxyNote[], archivedRoot = HISTORIC, looseRoot = PERMIT_OFFICE) {
  const givenNames = new Set(givenAreas.map((a) => a.name));
  const isLooseDay = (n: GalaxyNote) => n.kind === "day" && n.anchor === null && !n.areas.some((a) => givenNames.has(a));
  const dayNotes = givenNotes.filter(isLooseDay);
  const years = [...new Set(dayNotes.map((n) => yearOf(n.id)))].sort().reverse();
  const months = [...new Set(dayNotes.map((n) => monthOf(n.id)).filter((m) => m !== UNDATED))].sort();
  const areas: GalaxyArea[] = [
    ...givenAreas,
    ...(years.length
      ? [
          { name: DAYS, parent: null },
          ...years.map((name) => ({ name, parent: DAYS })),
          ...months.map((name) => ({ name, parent: name.slice(0, 4) })),
        ]
      : []),
  ];
  const parentOf = resolveParents(areas);
  const archivedSelf = new Set(areas.filter((a) => a.archived).map((a) => a.name));
  const priorityOf = new Map(areas.map((a) => [a.name, a.priority ?? Number.POSITIVE_INFINITY]));
  const lineage = (name: string): string[] => {
    const chain: string[] = [];
    for (let n: string | null = name; n !== null && !chain.includes(n); n = parentOf.get(n) ?? null) chain.push(n);
    return chain;
  };
  const rootOf = (name: string) => lineage(name).at(-1) ?? name;
  const isArchived = (name: string) => lineage(name).some((n) => archivedSelf.has(n));

  const notes = givenNotes.map((n) => {
    if (!isLooseDay(n)) return n;
    const month = monthOf(n.id);
    return { ...n, areas: [parentOf.has(month) ? month : yearOf(n.id)] };
  });
  const primaryOf = (note: GalaxyNote): string => {
    if (note.anchor !== null && parentOf.has(note.anchor) && !isArchived(note.anchor)) return note.anchor;
    const known = [...new Set(note.areas)].filter((a) => parentOf.has(a));
    const live = known.find((a) => !isArchived(a));
    return live ?? (known.length ? archivedRoot : looseRoot);
  };
  const mixedOf = (note: GalaxyNote, root: string): string | null => {
    const other = note.areas.filter((a) => parentOf.has(a) && !isArchived(a)).map(rootOf).find((r) => r !== root);
    return other ?? null;
  };

  const placed = notes.filter((n) => n.kind === "note" || n.kind === "day");
  const byArea = new Map<string, GalaxyNote[]>();
  for (const note of placed) {
    const area = primaryOf(note);
    byArea.set(area, [...(byArea.get(area) ?? []), note]);
  }

  const children = new Map<string | null, string[]>();
  for (const [name, parent] of parentOf) {
    if (isArchived(name)) continue;
    children.set(parent, [...(children.get(parent) ?? []), name]);
  }
  const subtree = new Map<string, number>();
  const count = (name: string): number => {
    const total = (byArea.get(name)?.length ?? 0) + (children.get(name) ?? []).reduce((s, c) => s + count(c), 0);
    subtree.set(name, total);
    return total;
  };
  const byPriority = (a: string, b: string) =>
    (priorityOf.get(a) ?? Number.POSITIVE_INFINITY) - (priorityOf.get(b) ?? Number.POSITIVE_INFINITY) || a.localeCompare(b);
  const roots = (children.get(null) ?? []).sort(byPriority);
  for (const r of roots) count(r);
  const outskirts = [archivedRoot, looseRoot].filter((n) => byArea.has(n));
  for (const n of outskirts) subtree.set(n, byArea.get(n)?.length ?? 0);
  const weight = (name: string) => subtree.get(name) ?? 0;

  const sortKey = (note: GalaxyNote, anchor: string): [number, number, number, number] => {
    const tie = hashSeed(note.id);
    if (note.anchor === anchor) return [0, Number.NEGATIVE_INFINITY, 0, tie];
    if (note.kind === "day") {
      const date = Date.parse(/\d{4}-\d{2}-\d{2}/.exec(note.id)?.[0] ?? "");
      return [1, Number.isFinite(date) ? -date : Number.POSITIVE_INFINITY, 0, tie];
    }
    if (note.person) return [2, -(note.met ?? Number.NEGATIVE_INFINITY), 0, tie];
    return [1, -note.backlinks, -note.words, tie];
  };
  const compare = (area: string) => (a: GalaxyNote, b: GalaxyNote) => {
    const ka = sortKey(a, area);
    const kb = sortKey(b, area);
    for (let i = 0; i < 4; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return 0;
  };

  const isCalendar = (name: string) => name === DAYS || parentOf.get(name) === DAYS;
  const childOrder = (parent: string) => (a: string, b: string) =>
    isCalendar(parent) ? b.localeCompare(a) : weight(b) - weight(a) || a.localeCompare(b);
  const depthOf = (name: string) => (name === archivedRoot || name === looseRoot ? 0 : lineage(name).length - 1);
  return { notes, parentOf, lineage, rootOf, isArchived, primaryOf, mixedOf, byArea, children, roots, outskirts, weight, compare, isCalendar, childOrder, depthOf };
}

export function layoutCity(givenAreas: GalaxyArea[], givenNotes: GalaxyNote[]): City {
  const { notes, parentOf, mixedOf, byArea, children, roots, outskirts, compare, childOrder, depthOf } = areaTree(givenAreas, givenNotes);
  const lots: Lot[] = [];
  const districts: District[] = [];
  const blocks: Block[] = [];

  const block = (area: string, root: string, archived: boolean, chunk: GalaxyNote[]): Item => {
    const cols = Math.min(BLOCK_COLS, chunk.length);
    const rows = Math.ceil(chunk.length / cols);
    const spots = cells(cols, rows);
    const rand = seededRandom(hashSeed(`${area}/${chunk[0].id}`));
    return {
      w: cols * PITCH,
      d: rows * PITCH,
      put: (x, z) => {
        blocks.push({ area, root, archived, x0: x, z0: z, x1: x + cols * PITCH, z1: z + rows * PITCH });
        chunk.forEach((note, i) => {
          const kind: LotKind = note.person ? "house" : note.project ? "site" : "tower";
          const height =
            kind === "house"
              ? HOUSE_HEIGHT * (1 + HEIGHT_JITTER * rand())
              : buildingHeight(note.words, note.backlinks) * (1 + HEIGHT_JITTER * (rand() - 0.5));
          lots.push({
            id: note.id,
            kind,
            area: archived ? null : area,
            root,
            mixed: archived ? null : mixedOf(note, root),
            archived,
            x: x + spots[i].cx * PITCH,
            z: z + spots[i].cz * PITCH,
            yaw: 0,
            width: FOOTPRINT * PITCH,
            depth: FOOTPRINT * PITCH,
            height,
          });
        });
      },
    };
  };
  const downtown = (area: string, root: string, archived: boolean): Item | null => {
    const own = [...(byArea.get(area) ?? [])].sort(compare(area));
    if (!own.length) return null;
    const size = BLOCK_COLS * BLOCK_ROWS;
    const chunks = Array.from({ length: Math.ceil(own.length / size) }, (_, i) => own.slice(i * size, (i + 1) * size));
    return group(chunks.map((c) => block(area, root, archived, c)), STREET, 0);
  };
  const district = (name: string, root: string, archived: boolean): Item | null => {
    const depth = depthOf(name);
    const kids = [...(children.get(name) ?? [])].sort(childOrder(name));
    const items = [downtown(name, root, archived), ...kids.map((k) => district(k, root, archived))].filter((i): i is Item => i !== null);
    if (!items.length) return null;
    const parent = depth === 0 ? null : (parentOf.get(name) ?? null);
    return group(items, depth === 0 ? AVENUE : STREET, SIDEWALK, (rect) =>
      districts.push({ name, parent, root, depth, archived, ...rect }),
    );
  };

  const north = notes.find((n) => n.kind === "north");
  const brains = notes.filter((n) => n.kind === "brain").sort((a, b) => b.backlinks - a.backlinks || hashSeed(a.id) - hashSeed(b.id));
  const core = HALL_SIZE + HALL_WALK * 2;
  let side = core;
  const ringCells = () => cells(side, side).filter((c) => Math.max(Math.abs(c.cx - side / 2), Math.abs(c.cz - side / 2)) > core / 2);
  while (ringCells().length < brains.length) side += 2;
  const civicSpots = ringCells();
  const civicSize = side * PITCH + SIDEWALK * 2;
  let civic: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
  const civicItem: Item = {
    w: civicSize,
    d: civicSize,
    put: (x, z) => {
      civic = { x0: x, z0: z, x1: x + civicSize, z1: z + civicSize };
      brains.forEach((note, i) => {
        lots.push({
          id: note.id,
          kind: "civic",
          area: null,
          root: "",
          mixed: null,
          archived: false,
          x: x + SIDEWALK + civicSpots[i].cx * PITCH,
          z: z + SIDEWALK + civicSpots[i].cz * PITCH,
          yaw: 0,
          width: FOOTPRINT * PITCH,
          depth: FOOTPRINT * PITCH,
          height: buildingHeight(note.words, note.backlinks),
        });
      });
    },
  };

  const tops = [...roots.map((r) => district(r, r, false)), ...outskirts.map((r) => district(r, r, true))].filter(
    (i): i is Item => i !== null,
  );
  const items = [civicItem, ...tops];
  pack(items, BOULEVARD).forEach((r, i) => items[i].put(r.x0, r.z0));

  const rects = [civic, ...districts];
  const bounds = {
    x0: Math.min(...rects.map((r) => r.x0)),
    z0: Math.min(...rects.map((r) => r.z0)),
    x1: Math.max(...rects.map((r) => r.x1)),
    z1: Math.max(...rects.map((r) => r.z1)),
  };
  const tallest = Math.max(0, ...lots.map((l) => l.height));
  if (north) lots.unshift({ id: north.id, kind: "hall", area: null, root: "", mixed: null, archived: false, x: 0, z: 0, yaw: 0, width: HALL_SIZE, depth: HALL_SIZE, height: tallest * HALL_OVER });
  const radius = Math.hypot(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0) / 2;
  return { lots, districts, blocks, civic, bounds, radius };
}
