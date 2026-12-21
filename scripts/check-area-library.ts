import assert from "node:assert/strict";
import { ARM_W, CASE_D, RETURNS, ROW_BASE, ROW_PITCH, ROWS, SPECIAL_COLLECTIONS, armAxis, layoutAreaLibrary } from "../src/area-library.ts";
import type { GalaxyNote } from "../src/area-galaxy.ts";

const note = (id: string, areas: string[], extra: Partial<GalaxyNote> = {}): GalaxyNote => ({
  id,
  kind: "note",
  areas,
  anchor: null,
  folder: null,
  words: 100,
  backlinks: 0,
  ...extra,
});

const areas = [
  { name: "Personal", parent: null, priority: 1 },
  { name: "Work", parent: null, priority: 2 },
  { name: "Health", parent: "Personal" },
  { name: "Dentist", parent: "Health" },
  { name: "Tiny", parent: "Work" },
  { name: "Tinier", parent: "Tiny" },
  { name: "Tiniest", parent: "Tiny" },
  { name: "Old", parent: null, archived: true },
];
const notes: GalaxyNote[] = [
  note("Brain/North Star.md", [], { kind: "north" }),
  note("Brain/Values.md", [], { kind: "brain", backlinks: 9 }),
  note("Brain/Focus.md", [], { kind: "brain" }),
  note("Areas/Personal.md", [], { anchor: "Personal" }),
  note("Days/2026-12-07.md", [], { kind: "day" }),
  note("Days/2025-01-02.md", [], { kind: "day" }),
  note("Projects/Active/Ship.md", ["Work"], { project: true }),
  note("Old note.md", ["Old"]),
  note("Loose.md", []),
  ...Array.from({ length: 12 }, (_, i) => note(`Tiny${i}.md`, ["Tiny"])),
  note("TinierA.md", ["Tinier"]),
  note("TiniestA.md", ["Tiniest"]),
  ...Array.from({ length: 900 }, (_, i) => note(`n${i}.md`, [["Personal", "Work", "Health", "Dentist"][i % 4]], { backlinks: i % 17, words: (i * 37) % 2000 })),
];

const library = layoutAreaLibrary(areas, notes);
assert.equal(JSON.stringify(library), JSON.stringify(layoutAreaLibrary(areas, notes)), "layout is deterministic");

const ids = [library.north, ...library.featured.map((b) => b.id), ...library.books.map((b) => b.id)];
assert.equal(new Set(ids).size, ids.length, "every note has one place");
assert.equal(ids.length, notes.length, "every note is placed");
assert.equal(library.north, "Brain/North Star.md", "the North Star is on the desk");
assert.deepEqual(library.featured.map((b) => b.id), ["Brain/Values.md", "Brain/Focus.md"], "Brain stands on the desk");
assert.equal(library.books.find((b) => b.id === "Projects/Active/Ship.md")?.area, "Work", "projects are shelved with their area");

assert.deepEqual(library.wings.map((w) => w.name), ["Personal", "Work", "Days", SPECIAL_COLLECTIONS, RETURNS], "wings in priority order, archive and loose last");
assert.equal(library.books.find((b) => b.id === "Old note.md")?.root, SPECIAL_COLLECTIONS);
assert.equal(library.books.find((b) => b.id === "Loose.md")?.root, RETURNS);
const gap = (2 * Math.PI) / (library.wings.length + 1);
assert.ok(2 * Math.asin(ARM_W / 2 / library.hub) < gap, "arm openings don't overlap on the hub");
assert.ok(library.wings.every((w, i) => Math.abs(w.angle - (i + 1) * gap) < 1e-9), "arms are evenly spaced, the entrance first");

const wingOf = new Map(library.wings.map((w) => [w.name, w]));
for (const b of library.books) {
  const w = wingOf.get(b.root)!;
  const { d, p } = armAxis(w.angle);
  const t = b.x * d.x + b.z * d.z;
  const off = Math.abs(b.x * p.x + b.z * p.z);
  assert.ok(t > library.start && t < library.start + w.length, `${b.id} is inside its arm`);
  assert.ok(off > ARM_W / 2 - CASE_D && off < ARM_W / 2, `${b.id} is in a bookcase`);
}

const personal = library.sections.filter((s) => s.root === "Personal").map((s) => s.name);
assert.deepEqual(personal, ["Personal", "Health"], "a wing's first section is its own notes, then its second-level areas");
assert.ok(library.tags.some((t) => t.name === "Dentist"), "third-level areas are tagged shelves inside their section");
for (const [i, a] of library.tags.entries())
  for (const b of library.tags.slice(i + 1))
    if (Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.yaw - b.yaw) < 1e-6)
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= (a.w + b.w) / 2 - 1e-9, `${a.name} and ${b.name} tags don't overlap`);
for (const section of library.sections) {
  assert.equal(section.cols, Math.ceil(section.count / ROWS), `${section.name} is only as wide as its books`);
  if (section.count > ROWS) assert.ok(section.count > section.cols * (ROWS - 1), `${section.name} has at most its top shelf part-empty`);
}

const level = (b: { y: number; h: number }) => Math.round((b.y - b.h / 2 - ROW_BASE) / ROW_PITCH);
const work = library.books.filter((b) => b.area === "Work");
const byGravity = [...work].sort((a, b) => {
  const na = notes.find((n) => n.id === a.id)!;
  const nb = notes.find((n) => n.id === b.id)!;
  return nb.backlinks - na.backlinks || nb.words - na.words;
});
assert.ok(level(byGravity[0]) <= level(byGravity.at(-1)!), "the most linked notes sit lowest");
assert.ok(library.books.every((b) => level(b) < ROWS), "books stay on the shelves");
const spots = new Set(library.books.map((b) => `${b.x.toFixed(3)},${b.y.toFixed(3)},${b.z.toFixed(3)}`));
assert.equal(spots.size, library.books.length, "no two books share a slot");

const { inside, solid } = library.walk;
assert.ok(inside(library.eye.x, library.eye.z), "you start inside the door");
assert.ok(!solid.some((r) => library.eye.x > r.x0 && library.eye.x < r.x1 && library.eye.z > r.z0 && library.eye.z < r.z1), "the door is clear");
for (const w of library.wings) {
  const { d } = armAxis(w.angle);
  const mid = library.start + w.length / 2;
  const past = library.start + w.length + 0.5;
  assert.ok(inside(d.x * mid, d.z * mid), `${w.name}'s corridor is walkable`);
  assert.ok(!inside(d.x * past, d.z * past), `${w.name} ends in a wall`);
}
assert.ok(!inside(library.overview.eye.x, library.overview.eye.z), "the overview is outside the building");
console.log("area-library ok");
