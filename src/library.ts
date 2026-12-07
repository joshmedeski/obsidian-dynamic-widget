function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ROOM_W = 6.5;
export const ROOM_H = 4.6;
export const FRONT_ZONE = 3.0;
export const MIN_ROOM_D = 7.5;
export const BAY_INNER = 0.9;
export const POST = 0.03;
export const BAY_PITCH = BAY_INNER + POST;
export const MIN_BAYS = 3;
export const CASE_D = 0.24;
export const BACK_PANEL = 0.02;
export const PLINTH = 0.1;
export const SHELF_T = 0.025;
export const ROW_PITCH = 0.34;
export const ROWS = 6;
export const CROWN = 0.14;
export const CASE_H = PLINTH + ROWS * ROW_PITCH + SHELF_T + CROWN;
export const PER_SHELF = 4;
export const PER_BAY = ROWS * PER_SHELF;
export const WIDTH = [0.13, 0.165];
export const ASPECT = 1.5;
export const THICKNESS = [0.015, 0.045];
export const LEAN = 0.17;
export const BACK_GAP = 0.005;
export const WALL_X = ROOM_W / 2;
export const FACE_X = WALL_X - CASE_D;
export const READ = "Read";
export const TO_READ = "To Read";
export const TABLE = { x: 0.55, z: -0.9, top: 0.58, lower: 0.48, h: 0.4, slab: 0.07, color: "#ddd5c8" };
const TABLE_SPOTS = [
  { dx: -0.14, dz: 0.08, yaw: 0.35 },
  { dx: 0.16, dz: -0.12, yaw: -0.6 },
  { dx: 0.12, dz: 0.3, yaw: 1.2 },
  { dx: -0.2, dz: -0.25, yaw: -0.15 },
];
const YAW = -Math.PI / 2;

export interface Book {
  title: string;
  authors: string[];
  released?: number;
  read: boolean;
  reading?: boolean;
}

export interface Slot {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  t: number;
  yaw: number;
  tilt: number;
  bay: number;
  row: number;
}

const sortKey = (s: string) => s.replace(/^(the|a|an)\s+/i, "").replace(/^[^\p{L}]+/u, "");

export function surname(author: string): string {
  const words = author.replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "").trim().split(/\s+/);
  return words[words.length - 1] ?? "";
}

export function filedUnder(book: Book): string {
  const author = book.authors[0];
  return author ? surname(author) : sortKey(book.title);
}

export function shelfOrder<T extends Book>(books: T[]): T[] {
  return [...books].sort(
    (a, b) =>
      filedUnder(a).localeCompare(filedUnder(b)) ||
      (a.authors[0] ?? "").localeCompare(b.authors[0] ?? "") ||
      (a.released || 0) - (b.released || 0) ||
      sortKey(a.title).localeCompare(sortKey(b.title)),
  );
}

export function bookSize(key: string): { w: number; h: number; t: number } {
  const rand = seededRandom(hashSeed(key));
  const w = WIDTH[0] + (WIDTH[1] - WIDTH[0]) * rand();
  return { w, h: w * ASPECT, t: THICKNESS[0] + (THICKNESS[1] - THICKNESS[0]) * rand() };
}

export const shelfY = (row: number) => PLINTH + row * ROW_PITCH + SHELF_T;

export function evenSplit(n: number, parts: number): number[] {
  return Array.from({ length: parts }, (_, i) => Math.floor(n / parts) + (i < n % parts ? 1 : 0));
}

export function libraryLayout<T extends Book & { id: string }>(books: T[]) {
  const sections = [
    { label: READ, items: shelfOrder(books.filter((b) => b.read)) },
    { label: TO_READ, items: shelfOrder(books.filter((b) => !b.read)) },
  ].filter((s) => s.items.length);
  const spans = sections.map((s) => Math.ceil(s.items.length / PER_BAY));
  const used = spans.reduce((a, b) => a + b, 0);
  const bays = Math.max(MIN_BAYS, used);
  const caseLength = bays * BAY_PITCH + POST;
  const roomD = Math.max(MIN_ROOM_D, caseLength + FRONT_ZONE);
  const backZ = -roomD / 2;
  const bayZ = (bay: number) => backZ + POST + bay * BAY_PITCH;

  const stock: T[] = [];
  const slots: Slot[] = [];
  const marks: { label: string; bay: number; bays: number }[] = [];
  let bay = bays - used;
  sections.forEach((section, k) => {
    marks.push({ label: section.label, bay, bays: spans[k] });
    let next = 0;
    evenSplit(section.items.length, spans[k] * ROWS).forEach((count, s) => {
      const b = bay + Math.floor(s / ROWS);
      const row = ROWS - 1 - (s % ROWS);
      for (let i = 0; i < count; i++) {
        const book = section.items[next++];
        const size = bookSize(book.id);
        const out = BACK_GAP + (size.h / 2) * Math.sin(LEAN) + (size.t / 2) * Math.cos(LEAN);
        slots.push({
          x: WALL_X - BACK_PANEL - out,
          y: shelfY(row) + (size.h / 2) * Math.cos(LEAN) + (size.t / 2) * Math.sin(LEAN),
          z: bayZ(b) + ((i + 0.5) / count) * BAY_INNER,
          ...size,
          yaw: YAW,
          tilt: LEAN,
          bay: b,
          row,
        });
        stock.push(book);
      }
    });
    bay += spans[k];
  });
  const tops = TABLE_SPOTS.map(() => TABLE.h + TABLE.slab / 2);
  shelfOrder(books.filter((b) => b.reading)).forEach((book, i) => {
    const size = bookSize(book.id);
    const k = i % TABLE_SPOTS.length;
    const spot = TABLE_SPOTS[k];
    slots.push({
      x: TABLE.x + spot.dx,
      y: tops[k] + size.t / 2,
      z: TABLE.z + spot.dz,
      ...size,
      yaw: YAW + spot.yaw,
      tilt: Math.PI / 2,
      bay: -1,
      row: -1,
    });
    stock.push(book);
    tops[k] += size.t;
  });
  return { stock, slots, sections: marks, bays, caseLength, roomD, backZ, bayZ };
}
