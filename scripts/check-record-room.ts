import assert from "node:assert/strict";
import { type Run, parseNote } from "../src/note-markdown.ts";
import {
  BIN_BASE,
  BIN_DEPTH,
  BINS_PER_CABINET,
  CABINETS,
  CABINET_LENGTH,
  DISPLAY_COLUMNS,
  DISPLAY_SIDE_GAP,
  BIN_PITCH,
  DISPLAYS_PER_CABINET,
  SHELF_DEPTH,
  SHELF_LEAN,
  SHELF_THICKNESS,
  SHELF_TOPS,
  FRONT_EDGE,
  ROOM_DEPTH,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  SLEEVE,
  type Slot,
  WALL_Z,
  dividers,
  curate,
  displaySlots,
  runs,
  shelves,
  letterOf,
  shelfOrder,
  toWorld,
  wallLayout,
  albumHeader,
} from "../src/record-room.ts";

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const corners = (s: Slot) =>
  [-1, 1].flatMap((sx) =>
    [-1, 1].map((sy) => {
      const ly = (sy * SLEEVE) / 2;
      const c = Math.cos(s.yaw);
      const n = Math.sin(s.yaw);
      const lx = (sx * SLEEVE) / 2;
      const lz = -ly * Math.sin(s.tilt);
      return { x: s.x + lx * c + lz * n, y: s.y + ly * Math.cos(s.tilt), z: s.z - lx * n + lz * c };
    }),
  );

for (const cabinet of CABINETS) {
  const shelf = displaySlots(cabinet);
  assert.equal(shelf.length, DISPLAYS_PER_CABINET);
  assert.equal(DISPLAY_COLUMNS, BINS_PER_CABINET, "one shelf column over each bin");
  assert.ok(DISPLAY_COLUMNS * BIN_PITCH <= CABINET_LENGTH + 1e-9, `${cabinet.name}: shelf records fit over the cabinet`);
  assert.ok(near(Math.hypot(shelf[2].x - shelf[0].x, shelf[2].z - shelf[0].z) - SLEEVE, DISPLAY_SIDE_GAP), `${cabinet.name}: columns evenly spaced`);
  assert.ok(shelf[0].y > shelf[1].y, "each column fills the top shelf then the bottom");
  for (const d of shelf) {
    assert.equal(d.tilt, SHELF_LEAN, "records lean back slightly");
    assert.equal(d.yaw, cabinet.yaw, "facing the room like their cabinet");
    for (const p of corners(d)) {
      assert.ok(Math.abs(p.x) <= ROOM_WIDTH / 2 + 1e-9 && p.z >= WALL_Z - 1e-9 && p.z <= WALL_Z + ROOM_DEPTH, `${cabinet.name}: leaning on the wall, not through it`);
    }
  }
  const lean = shelf.flatMap(corners);
  const fromWall = (p: { x: number; z: number }) => (cabinet.yaw === 0 ? p.z - WALL_Z : ROOM_WIDTH / 2 - Math.abs(p.x));
  assert.ok(Math.min(...lean.map(fromWall)) >= 0 && Math.max(...lean.map(fromWall)) <= SHELF_DEPTH, `${cabinet.name}: records stand within the shelf's depth`);
}
assert.ok(SHELF_LEAN > 0.1 && SHELF_LEAN < 0.25, "about a 10° lean");
assert.ok(SHELF_TOPS[0] - SHELF_TOPS[1] > SLEEVE * Math.cos(SHELF_LEAN) + SHELF_THICKNESS, "the top shelf clears the records below");
for (const set of [CABINETS, CABINETS.filter((c) => c.yaw !== 0), CABINETS.filter((c) => c.yaw === 0)]) {
  const built = shelves(set);
  assert.equal(built.length, new Set(set.map((c) => c.yaw)).size, "one shelf per wall with cabinets");
  for (const shelf of built) {
    const ends = [toWorld(shelf, -shelf.length / 2, 0, 0), toWorld(shelf, shelf.length / 2, 0, SHELF_DEPTH)];
    for (const p of ends) assert.ok(Math.abs(p.x) <= ROOM_WIDTH / 2 + 1e-9 && p.z >= WALL_Z - 1e-9 && p.z <= WALL_Z + ROOM_DEPTH + 1e-9, `${shelf.name} shelf inside the room`);
    const along = set
      .filter((c) => c.yaw === shelf.yaw)
      .flatMap(displaySlots)
      .flatMap((d) => [-SLEEVE / 2, SLEEVE / 2].map((e) => (d.x - shelf.x) * Math.cos(shelf.yaw) - (d.z - shelf.z) * Math.sin(shelf.yaw) + e));
    assert.ok(near(-shelf.length / 2, Math.min(...along) - DISPLAY_SIDE_GAP), `${shelf.name}: shelf stops one gap past its first record`);
    assert.ok(near(shelf.length / 2, Math.max(...along) + DISPLAY_SIDE_GAP), `${shelf.name}: shelf stops one gap past its last record`);
  }
}

for (const yaw of new Set(CABINETS.map((c) => c.yaw))) {
  const side = CABINETS.filter((c) => c.yaw === yaw);
  const run = runs(side, CABINET_LENGTH);
  assert.equal(run.length, 1, "cabinets on one wall join into one run");
  assert.ok(near(run[0].length, side.length * CABINET_LENGTH), "a run is exactly its cabinets end to end");
  for (const kind of ["display", "bin"] as const) {
    const top = kind === "display" ? side.flatMap(displaySlots).filter((_, i) => i % 2 === 0) : wallLayout(1000).slots.filter((s) => s.kind === "bin" && s.depth === 0 && s.yaw === yaw);
    const along = top.map((d) => (d.x - run[0].x) * Math.cos(yaw) - (d.z - run[0].z) * Math.sin(yaw)).sort((a, b) => a - b);
    for (let k = 1; k < along.length; k++) assert.ok(near(along[k] - along[k - 1], BIN_PITCH), `${kind} columns evenly spaced across the whole wall`);
  }
}
assert.equal(runs(CABINETS.filter((c) => c.yaw === 0), CABINET_LENGTH * 0.8).length, 2, "cabinets with a gap between them stay separate");

const day = 86_400_000;
const now = 1000 * day;
const a = (artist: string, title: string, purchasedDaysAgo: number | null) => ({
  artist,
  title,
  purchased: purchasedDaysAgo === null ? 0 : now - purchasedDaysAgo * day,
});
const section = [
  ...["Echo", "Foxes", "Gold", "Hollow", "Inkwell"].map((t, i) => a("Mt. Joy", t, 400 + i * 10)),
  a("Mt. Joy", "Latest", 300),
  a("Beck", "Odelay", 900),
  a("Beck", "Sea Change", 800),
  a("Billie Eilish", "Hit Me Hard", 10),
  a("Bon Iver", "22", null),
  a("Caamp", "Boys", 1200),
];
const picks = curate(section, 3, now);
assert.deepEqual(picks.map((p) => p.title), ["Sea Change", "Hit Me Hard", "Latest"], "recent buys, then the artists I own most of");
assert.equal(new Set(picks.map((p) => p.artist)).size, picks.length, "one shelf spot per artist");
assert.deepEqual(curate(section, 10, now).map((p) => p.artist), ["Beck", "Billie Eilish", "Bon Iver", "Caamp", "Mt. Joy"], "laid out alphabetically");
assert.equal(curate([], 8, now).length, 0);

for (const count of [0, 1, 4, 5, 7, 11, 24, 25, 26, 100, 300, 1000]) {
  const { slots: all, cabinets, binsPerCabinet } = wallLayout(count);
  const slots = all.filter((s) => s.kind === "bin");
  assert.equal(slots.length, count, `${count}: every record shown`);
  assert.ok(binsPerCabinet <= BINS_PER_CABINET);
  const sizes = Array.from({ length: cabinets.length * binsPerCabinet }, (_, b) => slots.filter((s) => s.bin === b).length);
  assert.ok(sizes.every((n) => n >= 1), `${count}: no empty bin`);
  if (sizes.length) assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count}: bins split evenly`);
}
const l300 = wallLayout(300);
assert.deepEqual(l300.cabinets.map((c) => c.name), CABINETS.map((c) => c.name), "300 records use all four cabinets");
assert.equal(l300.slots.filter((s) => s.bin === 0).length, 15, "15 records per bin");
assert.deepEqual(wallLayout(5).cabinets.map((c) => c.name), ["front left"], "a small collection starts on the wall facing you");
assert.deepEqual(wallLayout(10).cabinets.map((c) => c.name), ["front left", "front right"], "then fills that wall");

const fronts = l300.slots.filter((s) => s.kind === "bin" && s.depth === 0);
const cabinetOf = (s: Slot) => Math.floor(s.bin / BINS_PER_CABINET);
const leftSide = fronts.filter((s) => cabinetOf(s) === 0);
const rightSide = fronts.filter((s) => cabinetOf(s) === 3);
assert.ok(leftSide[0].z > leftSide[4].z && leftSide.every((s) => s.x < 0), "A starts at the back left, running toward the front");
assert.ok(rightSide[0].z < rightSide[4].z && rightSide.every((s) => s.x > 0), "and the alphabet ends at the back right");
const front = fronts.filter((s) => cabinetOf(s) === 1 || cabinetOf(s) === 2);
assert.ok(front.every((s, i) => !i || s.x > front[i - 1].x) && front.every((s) => s.z < FRONT_EDGE), "the front wall reads left to right");

const full = [...wallLayout(1000).slots, ...CABINETS.flatMap(displaySlots)];
for (const s of full) {
  for (const p of corners(s)) {
    assert.ok(Math.abs(p.x) < ROOM_WIDTH / 2 && p.z > WALL_Z && p.z < WALL_Z + ROOM_DEPTH, "every sleeve inside the room");
  }
}
for (const c of CABINETS) {
  const ends = [toWorld(c, -CABINET_LENGTH / 2, 0, 0), toWorld(c, CABINET_LENGTH / 2, BIN_DEPTH, BIN_DEPTH)];
  for (const p of ends) assert.ok(Math.abs(p.x) <= ROOM_WIDTH / 2 + 1e-9 && p.z >= WALL_Z - 1e-9 && p.z <= WALL_Z + ROOM_DEPTH, `${c.name} inside the room`);
  if (c.yaw !== 0) assert.ok(Math.min(...ends.map((p) => p.z)) >= FRONT_EDGE - 1e-9, `${c.name} clear of the front cabinet`);
}
assert.ok(ROOM_WIDTH - (2 * CABINET_LENGTH + 2 * BIN_DEPTH) < 0.5, "the room is only a little wider than the cabinets");
assert.ok(ROOM_WIDTH > ROOM_DEPTH, "the wall you face is the long one");
const binTop = Math.max(...full.filter((s) => s.kind === "bin").flatMap(corners).map((p) => p.y));
assert.ok(binTop < 1.05, "bins at sitting height");
assert.ok(BIN_BASE < 0.7);
assert.ok(binTop < Math.min(...SHELF_TOPS) - SHELF_THICKNESS, "bins stay below the shelves");
assert.ok(Math.max(...SHELF_TOPS) + SLEEVE < ROOM_HEIGHT, "shelf records below the ceiling");

const r = (artist: string, title = "x") => ({ artist, title });
assert.deepEqual(
  shelfOrder([r("Mogwai"), r("Beck"), r("aphex Twin"), r("", "Akira")]).map((x) => x.artist || x.title),
  ["Akira", "aphex Twin", "Beck", "Mogwai"],
);
const g = (artist: string, title: string, ...genres: string[]) => ({ artist, title, genres });
assert.deepEqual(
  shelfOrder([
    g("Vince Guaraldi", "A Charlie Brown Christmas", "Soundtrack", "Christmas"),
    g("Various", "Sing 2", "Soundtrack"),
    g("Zappa", "Hot Rats"),
    g("Michael Bublé", "Christmas", "christmas"),
    g("Daft Punk", "TRON Legacy", "Soundtrack"),
    g("Various", "Baby Driver", "Soundtrack"),
    g("Abba", "Arrival", "Pop"),
  ]).map((x) => x.title),
  ["Arrival", "Hot Rats", "Baby Driver", "Sing 2", "TRON Legacy", "Christmas", "A Charlie Brown Christmas"],
  "A–Z, then soundtracks by title, then Christmas (which wins over Soundtrack) by artist",
);
const rel = (title: string, released?: string) => ({ artist: "Radiohead", title, released: released ? Date.parse(released) : 0 });
assert.deepEqual(
  shelfOrder([rel("Undated"), rel("Kid A", "2000-10-02"), rel("Pablo Honey", "1993"), rel("OK Computer", "1997-05-21")]).map((x) => x.title),
  ["Pablo Honey", "OK Computer", "Kid A", "Undated"],
  "an artist's records run earliest release first, undated last",
);
assert.equal(letterOf(g("Various", "Sing 2", "Soundtrack")), "Soundtrack");
assert.equal(letterOf(g("Vince Guaraldi", "A Charlie Brown Christmas", "Soundtrack", "Christmas")), "Christmas");
assert.equal(letterOf(r("beck")), "B");
assert.equal(letterOf(r("2Pac")), "P", "leading digits and punctuation are skipped");
assert.equal(letterOf(r("“Weird Al”")), "W");
assert.equal(letterOf(r("1999")), "A", "no letters files under A, never #");

assert.deepEqual(
  dividers([r("Abba"), r("Abba"), r("Beck"), r("Cher"), r("Cher"), g("Various", "Sing 2", "Soundtrack"), g("Bublé", "Christmas", "Christmas")]),
  [
    { index: 0, label: "A" },
    { index: 2, label: "B" },
    { index: 3, label: "C" },
    { index: 5, label: "Soundtrack" },
    { index: 6, label: "Christmas" },
  ],
  "one divider before the first record of each letter and section",
);

const header = albumHeader({ title: "Mud - Remi Wolf", artist: "Remi Wolf", released: Date.parse("2026-10-09") }, "en-US");
assert.deepEqual(header, { title: "Mud", meta: "Remi Wolf · October 9, 2026" }, "header drops the artist suffix and spells out the date");

const note = parseNote(`> [!abstract]
> This is [[Remi Wolf]]'s third album, ==the saddest== one.

## How it got made

- **Started in 2024**, touring *[[Big Ideas - Remi Wolf|Big Ideas]]*.
  - nested

![[Mud Cover Art.jpg]]

| # | Title |
|---|---|
| 1 | Bottle |

Total length: **43:55**.
Second line.`);
assert.deepEqual(
  note.map((b) => b.kind),
  ["callout", "quote", "heading", "item", "item", "table", "paragraph"],
  "blocks: callout, quote, heading, items, table, paragraph; embeds dropped",
);
assert.deepEqual(note[0], { kind: "callout", runs: [{ text: "Abstract" }] });
assert.deepEqual(
  (note[1] as { runs: Run[] }).runs,
  [{ text: "This is " }, { link: true, text: "Remi Wolf" }, { text: "'s third album, " }, { mark: true, text: "the saddest" }, { text: " one." }],
);
assert.deepEqual(
  (note[3] as { runs: Run[] }).runs,
  [{ bold: true, text: "Started in 2024" }, { text: ", touring " }, { italic: true, link: true, text: "Big Ideas" }, { text: "." }],
  "nested bold/italic/link styles merge, aliases win",
);
assert.equal((note[4] as { depth: number }).depth, 1, "indented items nest");
assert.equal((note[5] as { rows: Run[][][] }).rows.length, 2, "table separator row is skipped");
assert.equal((note[6] as { runs: Run[] }).runs.map((r) => r.text).join(""), "Total length: 43:55. Second line.", "soft-wrapped lines join");

console.log("record room ok");
