import assert from "node:assert/strict";
import { AVENUE, BOULEVARD, HISTORIC, PERMIT_OFFICE, type Rect, STREET, buildingHeight, layoutCity, pack } from "../src/area-city.ts";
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
  { name: "Old", parent: null, archived: true },
];
const notes: GalaxyNote[] = [
  note("Brain/North Star.md", [], { kind: "north" }),
  note("Brain/Values.md", [], { kind: "brain", backlinks: 9 }),
  note("Areas/Personal.md", [], { anchor: "Personal" }),
  note("Days/2026-12-07.md", [], { kind: "day" }),
  note("Days/2025-01-02.md", [], { kind: "day" }),
  note("Relationships/Ann.md", ["Personal"], { person: true, backlinks: 40 }),
  note("Projects/Ship.md", ["Work", "Health"], { project: true }),
  note("Old note.md", ["Old"]),
  note("Loose.md", []),
  note("Tiny.md", ["Tiny"]),
  ...Array.from({ length: 300 }, (_, i) => note(`n${i}.md`, [["Personal", "Work", "Health", "Dentist"][i % 4]], { backlinks: i % 17, words: (i * 37) % 2000 })),
];

const city = layoutCity(areas, notes);
assert.equal(JSON.stringify(city), JSON.stringify(layoutCity(areas, notes)), "layout is deterministic");

const ids = city.lots.map((l) => l.id);
assert.equal(new Set(ids).size, ids.length, "every note has one lot");
assert.equal(ids.length, notes.length, "every note is placed");

const hall = city.lots.find((l) => l.kind === "hall");
assert.ok(hall && hall.x === 0 && hall.z === 0, "City Hall is the North Star, at the origin");
assert.ok(city.lots.every((l) => l.kind === "hall" || l.height < (hall?.height ?? 0)), "City Hall is the tallest building");
assert.equal(city.lots.find((l) => l.id === "Brain/Values.md")?.kind, "civic");
const hallReach = Math.hypot(hall?.width ?? 0, hall?.depth ?? 0) / 2;
assert.ok(
  city.lots.every((l) => l.kind === "hall" || Math.hypot(l.x, l.z) - Math.hypot(l.width, l.depth) / 2 > hallReach),
  "nothing touches City Hall's podium",
);

const within = (l: { x: number; z: number }, r: Rect) => l.x > r.x0 && l.x < r.x1 && l.z > r.z0 && l.z < r.z1;
const gapBetween = (a: Rect, b: Rect) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.z0 - b.z1, b.z0 - a.z1);
const lot = (id: string) => city.lots.find((l) => l.id === id);
const district = (name: string) => city.districts.find((d) => d.name === name)!;
assert.ok(city.lots.filter((l) => l.kind === "civic").every((l) => within(l, city.civic)), "Brain notes are on the civic square");
for (const l of city.lots.filter((l) => l.kind !== "hall" && l.kind !== "civic")) {
  assert.ok(within(l, district(l.root)), `${l.id} is inside its domain`);
  if (l.area) assert.ok(within(l, district(l.area)), `${l.id} is inside its area`);
  assert.ok(city.blocks.some((b) => b.area === (l.area ?? b.area) && b.root === l.root && within(l, b)), `${l.id} sits on a block`);
}

const domains = city.districts.filter((d) => d.depth === 0);
for (const [i, a] of [city.civic, ...domains].entries())
  for (const b of [city.civic, ...domains].slice(i + 1)) assert.ok(gapBetween(a, b) >= BOULEVARD - 1e-6, "domains are a boulevard apart");
const siblings = city.districts.filter((d) => d.parent !== null);
for (const [i, a] of siblings.entries())
  for (const b of siblings.slice(i + 1))
    if (a.parent === b.parent) assert.ok(gapBetween(a, b) >= (a.depth === 1 ? AVENUE : STREET) - 1e-6, `${a.name} and ${b.name} have a road between them`);
const contains = (outer: Rect, inner: Rect) => inner.x0 >= outer.x0 && inner.x1 <= outer.x1 && inner.z0 >= outer.z0 && inner.z1 <= outer.z1;
assert.ok(city.districts.every((d) => d.parent === null || contains(district(d.parent), d)), "sub-areas nest inside their parents");

assert.equal(lot("Relationships/Ann.md")?.kind, "house", "relationships are houses");
assert.equal(lot("Projects/Ship.md")?.kind, "site", "projects are construction sites");
assert.equal(lot("Projects/Ship.md")?.mixed, "Personal", "a note under two roots is mixed-use");
assert.equal(lot("Old note.md")?.root, HISTORIC);
assert.equal(lot("Loose.md")?.root, PERMIT_OFFICE);
assert.equal(lot("Days/2026-12-07.md")?.root, "Days");
assert.ok(within(lot("Days/2026-12-07.md")!, district("2026-12")), "a day sits in its month");

const personal = city.lots.filter((l) => l.area === "Personal");
const mid = { x: personal.reduce((t, l) => t + l.x, 0) / personal.length, z: personal.reduce((t, l) => t + l.z, 0) / personal.length };
const fromCenter = (l: { x: number; z: number }) => Math.hypot(l.x - mid.x, l.z - mid.z);
const median = [...personal].map(fromCenter).sort((a, b) => a - b)[Math.floor(personal.length / 2)];
assert.ok(fromCenter(lot("Areas/Personal.md")!) < median, "an area's own note is downtown");
assert.ok(fromCenter(lot("Relationships/Ann.md")!) > median, "houses are in the suburbs");

const roots = domains.map((d) => d.name);
assert.deepEqual(roots, ["Personal", "Work", "Days", HISTORIC, PERMIT_OFFICE], "domains in priority order, outskirts last");

for (let i = 0; i < city.lots.length; i++) {
  for (let j = i + 1; j < city.lots.length; j++) {
    const a = city.lots[i];
    const b = city.lots[j];
    const reach = Math.max(Math.abs(a.x - b.x) - (a.width + b.width) / 2, Math.abs(a.z - b.z) - (a.depth + b.depth) / 2);
    assert.ok(reach > -1e-9, `${a.id} and ${b.id} overlap`);
  }
}

const packed = pack([{ w: 4, d: 4 }, ...Array.from({ length: 12 }, () => ({ w: 3, d: 2 }))], 1);
assert.ok(packed[0].x0 === -2 && packed[0].z1 === 2, "the first item is centred on the origin");
const extent = Math.max(...packed.map((r) => Math.max(-r.x0, r.x1, -r.z0, r.z1)));
assert.ok(extent <= 8, `packing stays compact around the first item (${extent})`);

assert.ok(buildingHeight(100, 50) > buildingHeight(100, 0), "backlinks make taller buildings");
console.log("area-city ok");
