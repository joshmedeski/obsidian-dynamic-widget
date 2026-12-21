import { areaTree } from "./area-city.ts";
import { type GalaxyArea, type GalaxyNote, hashSeed, seededRandom } from "./area-galaxy.ts";

export const SPECIAL_COLLECTIONS = "Archive";
export const RETURNS = "Unfiled";
export const CASE_D = 0.34;
export const ROWS = 5;
export const ROW_BASE = 0.14;
export const ROW_PITCH = 0.36;
export const CASE_H = ROW_BASE + ROWS * ROW_PITCH + 0.06;
export const WALL_H = CASE_H + 0.9;
export const BOOK_SLOT = 0.045;
export const DIVIDER = 0.04;
export const TAG_W = 0.2;
export const CORRIDOR = 1.3;
export const ARM_W = CORRIDOR + 2 * CASE_D;
export const PIER = 0.4;
export const HUB_MIN = 3;
export const ARM_MIN = 1.5;
export const ARM_END = 0.3;
export const ENTRY_L = 1.6;
export const DESK_H = 0.75;
export const DESK_D = 0.6;
export const DESK_X = -0.5;
export const DESK_PAD = 0.15;
export const RACK_TILT = 0.3;
export const RACK_D = 0.26;
export const RACK_LIFT = 0.07;
export const LECTERN_X = 0.55;
export const EYE_HEIGHT = 1.6;
const WALK_MARGIN = 0.25;
const OVERVIEW_FIT = 1.35;
const OVERVIEW_PITCH = Math.PI / 4;

export interface Placed {
  x: number;
  z: number;
  yaw: number;
}

export interface Book extends Placed {
  id: string;
  area: string;
  root: string;
  archived: boolean;
  y: number;
  tilt: number;
  w: number;
  h: number;
  d: number;
}

export interface Section extends Placed {
  name: string;
  root: string;
  depth: number;
  cols: number;
  count: number;
  w: number;
}

export interface ShelfTag extends Placed {
  name: string;
  root: string;
  y: number;
  w: number;
}

export interface Wing {
  name: string;
  archived: boolean;
  angle: number;
  length: number;
}

type Point = { x: number; y: number; z: number };

export interface AreaLibrary {
  hub: number;
  start: number;
  north: string | null;
  books: Book[];
  featured: Book[];
  desk: { x: number; w: number; rack: { y: number; z: number; w: number } };
  lectern: number;
  sections: Section[];
  tags: ShelfTag[];
  wings: Wing[];
  entry: number;
  walk: { x: number; zMin: number; zMax: number; inside: (x: number, z: number) => boolean; solid: { x0: number; x1: number; z0: number; z1: number }[] };
  eye: Point;
  look: Point;
  overview: { eye: Point; look: Point };
}

export const armAxis = (angle: number) => ({ d: { x: -Math.sin(angle), z: Math.cos(angle) }, p: { x: Math.cos(angle), z: Math.sin(angle) } });
export const inArm = (angle: number, t: number, off: number) => {
  const { d, p } = armAxis(angle);
  return { x: d.x * t + p.x * off, z: d.z * t + p.z * off };
};
const facing = (angle: number, side: number) => {
  const { p } = armAxis(angle);
  return Math.atan2(-side * p.x, -side * p.z);
};

export function bookSize(id: string, words: number): { w: number; h: number; d: number } {
  const rand = seededRandom(hashSeed(id));
  const thick = Math.min(1, Math.log10(Math.max(10, words)) / 4);
  return { w: BOOK_SLOT * (0.4 + 0.4 * thick + 0.12 * rand()), h: 0.19 + 0.12 * rand() ** 1.5, d: 0.15 + 0.08 * rand() };
}

export function layoutAreaLibrary(givenAreas: GalaxyArea[], givenNotes: GalaxyNote[]): AreaLibrary {
  const tree = areaTree(givenAreas, givenNotes, SPECIAL_COLLECTIONS, RETURNS);
  const { byArea, children, childOrder, compare, depthOf } = tree;
  const sorted = (area: string) => [...(byArea.get(area) ?? [])].sort(compare(area));
  const descendants = (area: string): string[] => [...(children.get(area) ?? [])].sort(childOrder(area)).flatMap((c) => [c, ...descendants(c)]);

  const plan = [...tree.roots, ...tree.outskirts]
    .map((root) => {
      const archived = tree.outskirts.includes(root);
      const heads = archived ? [root] : [root, ...[...(children.get(root) ?? [])].sort(childOrder(root))];
      const sections = heads
        .map((head) => {
          const runs = (head === root && !archived ? [head] : [head, ...descendants(head)])
            .map((area) => ({ area, notes: sorted(area) }))
            .filter((r) => r.notes.length);
          const count = runs.reduce((t, r) => t + r.notes.length, 0);
          const cols = Math.ceil(count / ROWS);
          return { head, runs, count, cols, width: cols * BOOK_SLOT + DIVIDER };
        })
        .filter((s) => s.count);
      return { root, archived, sections };
    })
    .filter((w) => w.sections.length);

  const slots = plan.length + 1;
  const hub = Math.max(HUB_MIN, (slots * (ARM_W + PIER)) / (2 * Math.PI));
  const start = Math.sqrt(hub * hub - (ARM_W / 2) ** 2);

  const books: Book[] = [];
  const sections: Section[] = [];
  const tags: ShelfTag[] = [];
  const wings: Wing[] = plan.map((wing, i) => {
    const angle = ((i + 1) / slots) * 2 * Math.PI;
    const walls = [0, 0];
    for (const section of wing.sections) {
      const side = walls[0] <= walls[1] ? 0 : 1;
      const sign = side === 0 ? 1 : -1;
      const t0 = start + walls[side];
      walls[side] += section.width;
      const yaw = facing(angle, sign);
      const centre = inArm(angle, t0 + section.width / 2, (sign * ARM_W) / 2);
      sections.push({ name: section.head, root: wing.root, depth: depthOf(section.head), cols: section.cols, count: section.count, w: section.width, yaw, ...centre });
      const starts = section.runs.reduce<number[]>((acc, r, i) => [...acc, i ? acc[i - 1] + section.runs[i - 1].notes.length : 0], []);
      let k = 0;
      for (const run of section.runs) {
        for (const note of run.notes) {
          const row = Math.floor(k / section.cols);
          const col = k % section.cols;
          const along = sign > 0 ? section.width - DIVIDER / 2 - (col + 0.5) * BOOK_SLOT : DIVIDER / 2 + (col + 0.5) * BOOK_SLOT;
          const shelfY = ROW_BASE + row * ROW_PITCH;
          const size = bookSize(note.id, note.words);
          const at = inArm(angle, t0 + along, sign * (ARM_W / 2 - CASE_D + size.d / 2 + 0.02));
          if (run.area !== section.head && note === run.notes[0]) {
            const next = starts.find((s) => s > k && Math.floor(s / section.cols) === row);
            const w = Math.min(TAG_W, ((next === undefined ? section.cols : next % section.cols) - col) * BOOK_SLOT);
            const mid = along - sign * (w / 2 - BOOK_SLOT / 2);
            tags.push({ name: run.area, root: wing.root, y: shelfY, yaw, w, ...inArm(angle, t0 + mid, sign * (ARM_W / 2 - CASE_D)) });
          }
          books.push({ id: note.id, area: run.area, root: wing.root, archived: wing.archived, y: shelfY + size.h / 2, tilt: 0, yaw, ...size, ...at });
          k++;
        }
      }
    }
    return { name: wing.root, archived: wing.archived, angle, length: Math.max(ARM_MIN, ...walls) + ARM_END };
  });

  const brains = tree.notes.filter((n) => n.kind === "brain").sort((a, b) => b.backlinks - a.backlinks || hashSeed(a.id) - hashSeed(b.id));
  const sizes = brains.map((n) => bookSize(n.id, n.words));
  const rackW = sizes.reduce((t, s) => t + s.w + 0.004, 0.04);
  const deskW = Math.max(0.9, rackW + 2 * DESK_PAD);
  const rack = { y: DESK_H + RACK_LIFT, z: -0.05, w: rackW };
  const [cos, sin] = [Math.cos(RACK_TILT), Math.sin(RACK_TILT)];
  let edge = DESK_X - rackW / 2 + 0.02;
  const featured = brains.map((note, i): Book => {
    const size = sizes[i];
    const [ly, lz] = [size.h / 2, -RACK_D / 2 + size.d / 2];
    const x = edge + size.w / 2;
    edge += size.w + 0.004;
    return { id: note.id, area: "", root: "", archived: false, ...size, x, y: rack.y + ly * cos + lz * sin, z: rack.z - ly * sin + lz * cos, yaw: 0, tilt: RACK_TILT };
  });

  const reach = start + ENTRY_L;
  const extent = Math.max(reach, ...wings.map((w) => start + w.length));
  const corridorHalf = CORRIDOR / 2 - WALK_MARGIN;
  const inside = (x: number, z: number) => {
    if (Math.hypot(x, z) < hub - WALK_MARGIN) return true;
    return [{ angle: 0, length: ENTRY_L }, ...wings].some(({ angle, length }) => {
      const { d, p } = armAxis(angle);
      const t = x * d.x + z * d.z;
      return t > 0 && t < start + length - WALK_MARGIN && Math.abs(x * p.x + z * p.z) < corridorHalf;
    });
  };
  const clear = 0.25;
  const solid = [{ x0: DESK_X - deskW / 2 - clear, x1: LECTERN_X + 0.3 + clear, z0: -DESK_D / 2 - clear, z1: DESK_D / 2 + clear }];
  const walk = { x: extent, zMin: -extent, zMax: extent, inside, solid };
  const eye = { x: 0, y: EYE_HEIGHT, z: reach - 0.6 };
  const distance = extent * OVERVIEW_FIT;
  const overview = {
    eye: { x: 0, y: distance * Math.sin(OVERVIEW_PITCH), z: distance * Math.cos(OVERVIEW_PITCH) },
    look: { x: 0, y: 0, z: 0 },
  };
  const north = tree.notes.find((n) => n.kind === "north")?.id ?? null;
  return { hub, start, north, books, featured, desk: { x: DESK_X, w: deskW, rack }, lectern: LECTERN_X, sections, tags, wings, entry: ENTRY_L, walk, eye, look: { x: 0, y: EYE_HEIGHT - 0.0015, z: eye.z - 0.01 }, overview };
}
