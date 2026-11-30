export const CASE = { w: 0.15, h: 0.225, d: 0.03 };
export const COL_PITCH = 0.19;
export const BAY_COLS = 5;
export const ROWS = 5;
export const BAY_POST = 0.04;
export const BAY_W = BAY_COLS * COL_PITCH + BAY_POST;
export const PER_BAY = BAY_COLS * ROWS;
export const SHELF_D = 0.32;
export const ROW_BASE = 0.34;
export const ROW_PITCH = 0.3;
export const SHELF_LEAN = 0.2;
export const LEDGE_FRONT = SHELF_D - 0.03;
export const UNIT_H = ROW_BASE + (ROWS - 1) * ROW_PITCH + CASE.h + 0.14;
export const SIGN_H = 0.32;
export const SIGN_Y = UNIT_H + 0.12 + SIGN_H / 2;
export const STORE_H = 2.9;
export const FRONT_ZONE = 2.8;
export const MIN_BACK_BAYS = 4;
export const AISLE = 1.3;
export const BACK_AISLE = 1.3;
export const GONDOLA_BAYS = 4;
export const SPINE = 0.04;
export const GONDOLA_D = 2 * SHELF_D + SPINE;
export const FACE_GAP = 0.035;
export const MIN_SECTION = 2 * BAY_COLS;
export const NEW_RELEASES = "New Releases";
export const CATCH_ALL = "Movies";
export const TELEVISION = "Television";
const WALK_MARGIN = 0.35;

export interface Unit {
  rows: number;
  base: number;
  pitch: number;
  height: number;
  slope: number;
}

export const WALL_UNIT: Unit = { rows: ROWS, base: ROW_BASE, pitch: ROW_PITCH, height: UNIT_H, slope: 0 };
const AFRAME = { rows: 4, base: 0.1, pitch: 0.27 };
export const ROW_UNIT: Unit = { ...AFRAME, height: AFRAME.base + (AFRAME.rows - 1) * AFRAME.pitch + CASE.h + 0.05, slope: Math.tan(SHELF_LEAN) };
export const unitOf = (bay: Pick<Bay, "wall">): Unit => (bay.wall.startsWith("row") ? ROW_UNIT : WALL_UNIT);
const capacity = (bay: Bay) => unitOf(bay).rows * BAY_COLS;

export interface Title {
  title: string;
  kind: "movie" | "tv show";
  genres?: string[];
  released?: number;
}

export interface Bay {
  x: number;
  z: number;
  yaw: number;
  wall: string;
  section: string | null;
}

export interface Slot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tilt: number;
  bay: number;
}

export interface Sign {
  label: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  width: number;
}

export interface StoreLayout<T> {
  width: number;
  depth: number;
  bays: Bay[];
  slots: Slot[];
  stock: T[];
  signs: Sign[];
  gondolas: Obstacle[];
  walk: { x: number; zMin: number; zMax: number; solid: Obstacle[] };
}

export interface Obstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const filedUnder = (t: Title) => t.title.replace(/^(the|a|an)\s+/i, "").replace(/^[^\p{L}]+/u, "");

export function sectionOf(t: Title): string {
  if (t.kind === "tv show") return TELEVISION;
  return t.genres?.[0] ?? CATCH_ALL;
}

const sectionRank = (name: string) => (name === TELEVISION ? 2 : name === CATCH_ALL ? 1 : 0);

export function shelfOrder<T extends Title>(titles: T[], section: (t: T) => string = sectionOf): T[] {
  return [...titles].sort(
    (a, b) =>
      sectionRank(section(a)) - sectionRank(section(b)) ||
      section(a).localeCompare(section(b)) ||
      filedUnder(a).localeCompare(filedUnder(b)) ||
      (a.released || 0) - (b.released || 0) ||
      a.title.localeCompare(b.title),
  );
}

export function newReleases<T extends Title>(titles: T[], n = BAY_COLS): T[] {
  return titles
    .filter((t) => t.kind === "movie" && t.released)
    .sort((a, b) => (b.released ?? 0) - (a.released ?? 0))
    .slice(0, n);
}

function toWorld(bay: Bay, x: number, y: number, z: number) {
  const c = Math.cos(bay.yaw);
  const s = Math.sin(bay.yaw);
  return { x: bay.x + x * c + z * s, y, z: bay.z - x * s + z * c };
}

export function slotIn(bay: Bay, bayIndex: number, k: number): Slot {
  const unit = unitOf(bay);
  const col = k % BAY_COLS;
  const row = Math.floor(k / BAY_COLS);
  const half = CASE.h / 2;
  const ledge = unit.base + (unit.rows - 1 - row) * unit.pitch;
  const p = toWorld(
    bay,
    (col - (BAY_COLS - 1) / 2) * COL_PITCH,
    ledge + half * Math.cos(SHELF_LEAN) + (CASE.d / 2) * Math.sin(SHELF_LEAN),
    LEDGE_FRONT - ledge * unit.slope - CASE.d / 2 - half * Math.sin(SHELF_LEAN),
  );
  return { ...p, yaw: bay.yaw, tilt: SHELF_LEAN, bay: bayIndex };
}

export function storeLayout<T extends Title>(titles: T[]): StoreLayout<T> {
  const fresh = newReleases(titles);
  const isFresh = new Set(fresh);
  const counts = new Map<string, number>();
  for (const t of titles) if (!isFresh.has(t)) counts.set(sectionOf(t), (counts.get(sectionOf(t)) ?? 0) + 1);
  const shelvedUnder = (t: T) => {
    const name = sectionOf(t);
    return name === TELEVISION || (counts.get(name) ?? 0) >= MIN_SECTION ? name : CATCH_ALL;
  };
  const sections: { name: string; items: T[] }[] = fresh.length ? [{ name: NEW_RELEASES, items: fresh }] : [];
  for (const t of shelfOrder(titles, shelvedUnder)) {
    if (isFresh.has(t)) continue;
    const name = shelvedUnder(t);
    const last = sections[sections.length - 1];
    if (last?.name === name) last.items.push(t);
    else sections.push({ name, items: [t] });
  }
  const run = BACK_AISLE + GONDOLA_BAYS * BAY_W;
  const side = Math.floor(run / BAY_W);
  const depth = SHELF_D + run + FRONT_ZONE;
  const halfD = depth / 2;
  const sideZ = (i: number) => -halfD + SHELF_D + (i + 0.5) * BAY_W;
  const zBack = -halfD + SHELF_D + BACK_AISLE;
  const rowZ = (j: number) => zBack + (j + 0.5) * BAY_W;
  const plan = (rows: number) => {
    const inner = Math.max(MIN_BACK_BAYS * BAY_W, (rows + 1) * AISLE + rows * GONDOLA_D);
    const back = Math.floor(inner / BAY_W);
    const width = inner + 2 * SHELF_D;
    const halfW = width / 2;
    const bays: Bay[] = [
      ...Array.from({ length: side }, (_, i): Bay => ({ x: -halfW, z: sideZ(side - 1 - i), yaw: Math.PI / 2, wall: "left", section: null })),
      ...Array.from({ length: back }, (_, i): Bay => ({ x: (i - (back - 1) / 2) * BAY_W, z: -halfD, yaw: 0, wall: "back", section: null })),
      ...Array.from({ length: side }, (_, i): Bay => ({ x: halfW, z: sideZ(i), yaw: -Math.PI / 2, wall: "right", section: null })),
    ];
    const gondolas: Obstacle[] = [];
    for (let g = rows - 1; g >= 0; g--) {
      const cx = (g - (rows - 1) / 2) * (GONDOLA_D + AISLE);
      gondolas.unshift({ x0: cx - GONDOLA_D / 2, x1: cx + GONDOLA_D / 2, z0: zBack, z1: zBack + GONDOLA_BAYS * BAY_W });
      for (let j = GONDOLA_BAYS - 1; j >= 0; j--) bays.push({ x: cx + SPINE / 2, z: rowZ(j), yaw: Math.PI / 2, wall: `row${g}e`, section: null });
      for (let j = 0; j < GONDOLA_BAYS; j++) bays.push({ x: cx - SPINE / 2, z: rowZ(j), yaw: -Math.PI / 2, wall: `row${g}w`, section: null });
    }
    return { width, halfW, bays, gondolas };
  };
  const fits = (bays: Bay[]) => {
    let b = 0;
    for (const section of sections) {
      for (let left = section.items.length; left > 0; b++) {
        if (b >= bays.length) return false;
        left -= capacity(bays[b]);
      }
    }
    return true;
  };
  let rows = 0;
  while (!fits(plan(rows).bays)) rows++;
  const { width, halfW, bays, gondolas } = plan(rows);

  const slots: Slot[] = [];
  const stock: T[] = [];
  let b = 0;
  for (const section of sections) {
    for (let start = 0; start < section.items.length; b++) {
      const bay = bays[b];
      const take = capacity(bay);
      bay.section = section.name;
      section.items.slice(start, start + take).forEach((t, k) => {
        slots.push(slotIn(bay, b, k));
        stock.push(t);
      });
      start += take;
    }
  }

  const signs: Sign[] = [];
  bays.forEach((bay, i) => {
    const prev = bays[i - 1];
    if (!bay.section) return;
    if (prev && prev.section === bay.section && prev.wall === bay.wall) {
      const sign = signs[signs.length - 1];
      sign.x = (sign.x * sign.width + bay.x * BAY_W) / (sign.width + BAY_W);
      sign.z = (sign.z * sign.width + bay.z * BAY_W) / (sign.width + BAY_W);
      sign.width += BAY_W;
      return;
    }
    const y = unitOf(bay) === ROW_UNIT ? ROW_UNIT.height + 0.04 + SIGN_H / 2 : SIGN_Y;
    signs.push({ label: bay.section, x: bay.x, z: bay.z, y, yaw: bay.yaw, width: BAY_W });
  });

  const solid = gondolas.map((r) => ({ x0: r.x0 - WALK_MARGIN, x1: r.x1 + WALK_MARGIN, z0: r.z0 - WALK_MARGIN, z1: r.z1 + WALK_MARGIN }));
  const walk = { x: halfW - SHELF_D - WALK_MARGIN, zMin: -halfD + SHELF_D + WALK_MARGIN, zMax: halfD - WALK_MARGIN, solid };
  return { width, depth, bays, slots, stock, signs, gondolas, walk };
}
