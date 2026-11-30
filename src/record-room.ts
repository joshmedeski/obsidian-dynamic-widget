export const SLEEVE = 0.315;
export const STACK_BACK = 0.02;
export const STACK_RISE = 0.012;
export const BIN_DEPTH = 0.45;
export const LIP_HEIGHT = 0.14;
export const BIN_BASE = 0.55;
export const BIN_TILT = 0.35;
export const BINS_PER_CABINET = 5;
export const BIN_PITCH = SLEEVE + 0.03;
export const SHELF_PAD = 0.1;
export const CABINET_LENGTH = BINS_PER_CABINET * BIN_PITCH + SHELF_PAD;
export const SHELF_LEAN = 0.17;
export const SHELF_DEPTH = 0.08;
export const SHELF_THICKNESS = 0.025;
export const SHELF_LIP = 0.02;
export const DISPLAY_GAP = 0.06;
export const SHELF_TOPS = [1.14 + SLEEVE * Math.cos(SHELF_LEAN) + SHELF_THICKNESS + DISPLAY_GAP, 1.14];
export const DISPLAY_COLUMNS = Math.floor((CABINET_LENGTH + DISPLAY_GAP) / (SLEEVE + DISPLAY_GAP));
export const DISPLAYS_PER_CABINET = SHELF_TOPS.length * DISPLAY_COLUMNS;
export const RECENT_DAYS = 60;
const SIDE_GAP = 0.1;
const BEHIND = 0.6;
export const ROOM_WIDTH = CABINET_LENGTH + 2 * (BIN_DEPTH + SIDE_GAP);
export const ROOM_DEPTH = BIN_DEPTH + 2 * CABINET_LENGTH + BEHIND;
export const ROOM_HEIGHT = 2.6;
export const WALL_Z = -ROOM_DEPTH / 2;
export const FRONT_EDGE = WALL_Z + BIN_DEPTH;
const STACK_ROOM = BIN_DEPTH - 0.06 - SLEEVE * Math.sin(BIN_TILT);

export interface Cabinet {
  name: string;
  x: number;
  z: number;
  yaw: number;
}

const side = ROOM_WIDTH / 2;
const left = Math.PI / 2;
export const CABINETS: Cabinet[] = [
  { name: "left back", x: -side, z: FRONT_EDGE + 1.5 * CABINET_LENGTH, yaw: left },
  { name: "left front", x: -side, z: FRONT_EDGE + 0.5 * CABINET_LENGTH, yaw: left },
  { name: "front", x: 0, z: WALL_Z, yaw: 0 },
  { name: "right front", x: side, z: FRONT_EDGE + 0.5 * CABINET_LENGTH, yaw: -left },
  { name: "right back", x: side, z: FRONT_EDGE + 1.5 * CABINET_LENGTH, yaw: -left },
];
export interface Shelf extends Cabinet {
  length: number;
}

const CABINET_PRIORITY = ["front", "left front", "right front", "left back", "right back"];

export function toWorld(cabinet: Cabinet, x: number, y: number, z: number): { x: number; y: number; z: number } {
  const c = Math.cos(cabinet.yaw);
  const s = Math.sin(cabinet.yaw);
  return { x: cabinet.x + x * c + z * s, y, z: cabinet.z - x * s + z * c };
}

export interface Slot {
  kind: "display" | "bin";
  x: number;
  y: number;
  z: number;
  tilt: number;
  yaw: number;
  bin: number;
  depth: number;
}

export interface WallLayout {
  slots: Slot[];
  cabinets: Cabinet[];
  binsPerCabinet: number;
  width: number;
}

const row = (count: number, pitch: number, i: number) => (i - (count - 1) / 2) * pitch;

const DISPLAY_SPAN = DISPLAY_COLUMNS * (SLEEVE + DISPLAY_GAP) - DISPLAY_GAP;

export function shelves(cabinets: Cabinet[]): Shelf[] {
  const walls = new Map<number, Cabinet[]>();
  for (const c of cabinets) walls.set(c.yaw, [...(walls.get(c.yaw) ?? []), c]);
  return [...walls.values()].map((group) => {
    const [origin] = group;
    const along = group.map((c) => (c.x - origin.x) * Math.cos(origin.yaw) - (c.z - origin.z) * Math.sin(origin.yaw));
    const reach = DISPLAY_SPAN / 2 + DISPLAY_GAP;
    const [from, to] = [Math.min(...along) - reach, Math.max(...along) + reach];
    const center = toWorld(origin, (from + to) / 2, 0, 0);
    return { name: group.map((c) => c.name).join(" + "), x: center.x, z: center.z, yaw: origin.yaw, length: to - from };
  });
}

export function displaySlots(cabinet: Cabinet): Slot[] {
  const slots: Slot[] = [];
  for (let c = 0; c < DISPLAY_COLUMNS; c++) {
    for (const top of SHELF_TOPS) {
      const p = toWorld(
        cabinet,
        row(DISPLAY_COLUMNS, SLEEVE + DISPLAY_GAP, c),
        top + (SLEEVE / 2) * Math.cos(SHELF_LEAN),
        SHELF_DEPTH - SHELF_LIP - 0.005 - (SLEEVE / 2) * Math.sin(SHELF_LEAN),
      );
      slots.push({ kind: "display", ...p, tilt: SHELF_LEAN, yaw: cabinet.yaw, bin: -1, depth: 0 });
    }
  }
  return slots;
}

export function wallLayout(binned: number): WallLayout {
  const slots: Slot[] = [];
  const rest = binned;
  const wanted = Math.min(CABINETS.length * BINS_PER_CABINET, rest);
  let used = Math.ceil(wanted / BINS_PER_CABINET);
  const binsPerCabinet = used ? Math.ceil(wanted / used) : 0;
  if (used * binsPerCabinet > rest) used--;
  const keep = new Set(CABINET_PRIORITY.slice(0, used));
  const cabinets = CABINETS.filter((c) => keep.has(c.name));
  const bins = used * binsPerCabinet;
  const width = binsPerCabinet * BIN_PITCH + SHELF_PAD;


  let bin = 0;
  for (const cabinet of cabinets) {
    for (let c = 0; c < binsPerCabinet; c++, bin++) {
      const size = Math.floor(rest / bins) + (bin < rest % bins ? 1 : 0);
      const step = Math.min(STACK_BACK, STACK_ROOM / Math.max(1, size - 1));
      const rise = step * (STACK_RISE / STACK_BACK);
      for (let depth = 0; depth < size; depth++) {
        const p = toWorld(
          cabinet,
          row(binsPerCabinet, BIN_PITCH, c),
          BIN_BASE + depth * rise + (SLEEVE / 2) * Math.cos(BIN_TILT),
          BIN_DEPTH - 0.05 - depth * step - (SLEEVE / 2) * Math.sin(BIN_TILT),
        );
        slots.push({ kind: "bin", ...p, tilt: BIN_TILT, yaw: cabinet.yaw, bin, depth });
      }
    }
  }
  return { slots, cabinets, binsPerCabinet, width };
}

export interface RecordInfo {
  title: string;
  artist: string;
}

export function sortByArtist<T extends RecordInfo>(records: T[]): T[] {
  return [...records].sort(
    (a, b) => (a.artist || a.title).localeCompare(b.artist || b.title) || a.title.localeCompare(b.title),
  );
}

export function letterOf(record: RecordInfo): string {
  const first = (record.artist || record.title).trim().charAt(0).toUpperCase();
  return /\p{L}/u.test(first) ? first : "#";
}

export function binLabels(slots: Slot[], records: RecordInfo[]): string[] {
  const span: [string, string][] = [];
  slots.forEach((slot, i) => {
    if (slot.kind !== "bin" || !records[i]) return;
    const letter = letterOf(records[i]);
    span[slot.bin] = [span[slot.bin]?.[0] ?? letter, letter];
  });
  return Array.from(span, (s) => (!s ? "" : s[0] === s[1] ? s[0] : `${s[0]}–${s[1]}`));
}

export interface Curated extends RecordInfo {
  purchased: number;
}

export function curate<T extends Curated>(records: T[], n: number, now: number): T[] {
  const byArtist = new Map<string, T[]>();
  for (const r of records) {
    const key = r.artist || r.title;
    byArtist.set(key, [...(byArtist.get(key) ?? []), r]);
  }
  const recentSince = now - RECENT_DAYS * 86_400_000;
  const picks = [...byArtist.values()].map((list) => ({
    pick: list.reduce((a, b) => (b.purchased > a.purchased ? b : a)),
    count: list.length,
  }));
  const isRecent = (p: (typeof picks)[number]) => p.pick.purchased >= recentSince;
  picks.sort(
    (a, b) =>
      Number(isRecent(b)) - Number(isRecent(a)) ||
      (isRecent(a) ? b.pick.purchased - a.pick.purchased : b.count - a.count) ||
      b.pick.purchased - a.pick.purchased,
  );
  return sortByArtist(picks.slice(0, n).map((p) => p.pick));
}
