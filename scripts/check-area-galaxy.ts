import assert from "node:assert/strict";
import { DAYS, type GalaxyNote, UNDATED, clusterLabel, collisionName, collisionPoint, layoutGalaxy, liftLightness, parseMet, spreadLabels, starSize, swirl } from "../src/area-galaxy.ts";
import { CONTROLS, createTrail } from "../src/galaxy-nav.ts";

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
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a: { x: number; z: number }) => Math.hypot(a.x, a.z);
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const areas = [
  { name: "Personal", parent: null, priority: 1 },
  { name: "Life", parent: null, priority: 2 },
  { name: "Work", parent: null, priority: 3 },
  { name: "Side", parent: null, priority: 4 },
  { name: "Fun", parent: null, priority: 5 },
  { name: "Home", parent: "Life" },
  { name: "Garden", parent: "Home" },
  { name: "Food", parent: "Life" },
  { name: "Retired", parent: "Life", archived: true },
  { name: "Old", parent: null, archived: true },
  { name: "A", parent: "B" },
  { name: "B", parent: "A" },
];
const many = (prefix: string, area: string[], n: number) =>
  Array.from({ length: n }, (_, i) => note(`${prefix}${i}.md`, area, { backlinks: i }));
const notes: GalaxyNote[] = [
  note("Brain/North Star.md", [], { kind: "north" }),
  ...Array.from({ length: 12 }, (_, i) => note(`Brain/b${i}.md`, ["Work"], { kind: "brain" })),
  ...many("personal", ["Personal"], 30),
  ...many("life", ["Life"], 30),
  ...many("home", ["Home"], 20),
  ...many("garden", ["Garden"], 10),
  ...many("food", ["Food"], 10),
  ...many("work", ["Work"], 40),
  ...many("side", ["Side"], 20),
  ...many("fun", ["Fun"], 20),
  ...many("retired", ["Retired"], 5),
  ...many("old", ["Old"], 5),
  note("bridge.md", ["Work", "Fun"], { backlinks: 15 }),
  note("nested.md", ["Garden", "Life"], { backlinks: 15 }),
  note("mixed.md", ["Retired", "Work"], { backlinks: 15 }),
  note("siblings.md", ["Garden", "Food"]),
  note("venture.md", ["Fun", "Work", "Personal"], { project: true }),
  note("loose.md", []),
  note("Areas/Work.md", [], { anchor: "Work" }),
  ...Array.from({ length: 10 }, (_, i) =>
    note(`Days/2024-03-${String(i + 1).padStart(2, "0")}.md`, [], { kind: "day" }),
  ),
  ...Array.from({ length: 10 }, (_, i) =>
    note(`Days/2025-05-${String(i + 1).padStart(2, "0")}.md`, [], { kind: "day" }),
  ),
  note("Days/notes.md", [], { kind: "day" }),
  note("Days/filed.md", ["Work"], { kind: "day" }),
];

const galaxy = layoutGalaxy(areas, notes);
const strip = (g: typeof galaxy) => ({ ...g, starFor: null });
assert.deepEqual(strip(layoutGalaxy(areas, notes)), strip(galaxy), "layout is deterministic");
notes.forEach((n, i) => assert.deepEqual(galaxy.starFor(n), galaxy.stars[i], "starFor places a note as the layout did"));

const cluster = (name: string) => {
  const c = galaxy.clusters.find((c) => c.name === name);
  assert.ok(c, name);
  return c;
};
const star = (id: string) => {
  const s = galaxy.stars.find((s) => s.id === id);
  assert.ok(s, id);
  return s;
};
const origin = { x: 0, y: 0, z: 0 };

assert.equal(cluster("Garden").root, "Life");
assert.equal(cluster("A").parent, null, "cycles become roots");

const north = star("Brain/North Star.md");
assert.deepEqual([north.x, north.y, north.z], [0, 0, 0], "the north star is the galaxy's core");
assert.ok(north.size >= 16, "the core outshines everything");
for (const b of galaxy.stars.filter((s) => s.kind === "brain")) {
  assert.ok(dist(b, origin) <= galaxy.core + 1e-9 && b.area === null, "brain notes form the bulge");
}

const live = galaxy.stars.filter((s) => !s.archived && s.kind !== "north" && s.kind !== "brain");
const span = (k: "x" | "y" | "z") => Math.max(...live.map((s) => s[k])) - Math.min(...live.map((s) => s[k]));
assert.ok(span("y") < 0.35 * Math.max(span("x"), span("z")), "the galaxy is a disc");
assert.ok(span("y") > 0, "but not a flat one");
{
  const strand = galaxy.stars.filter((s) => s.area === "Garden");
  const spread = (k: "x" | "y" | "z") => Math.max(...strand.map((s) => s[k])) - Math.min(...strand.map((s) => s[k]));
  assert.ok(spread("y") < 1.5 * Math.max(spread("x"), spread("z")), "a narrow strand is a blob, not a vertical column");
}

const roots = ["Personal", "Life", "Work", "Side", "Fun", DAYS].map(cluster);
roots.forEach((root, i) => {
  if (i === 0) return;
  assert.ok(root.angle < roots[i - 1].angle, `${root.name} follows ${roots[i - 1].name} clockwise around the disc`);
});
assert.ok(Math.abs(turn(cluster("Work").angle - cluster("Life").angle)) < Math.abs(turn(cluster("Fun").angle - cluster("Life").angle)), "neighbours in priority are neighbouring arms");

const avgAngleGap = (prefix: string, own: string, other: string) => {
  const s = galaxy.stars.filter((x) => x.id.startsWith(prefix));
  const gap = (name: string) => s.reduce((sum, x) => sum + Math.abs(turn(Math.atan2(x.x, x.z) - Math.atan2(cluster(name).x, cluster(name).z))), 0);
  return gap(own) < gap(other);
};
assert.equal(star("work0.md").area, "Work");
assert.ok(avgAngleGap("work", "Work", "Personal"), "notes gather in their own arm");

assert.ok(flat(star("work39.md")) < flat(star("work0.md")), "the most linked notes sink toward the core");
assert.ok(flat(star("work0.md")) <= galaxy.radius, "barely linked notes trail out to the arm tips");
{
  const g = layoutGalaxy([{ name: "Solo", parent: null }], [
    note("long.md", ["Solo"], { backlinks: 3, words: 5000 }),
    note("short.md", ["Solo"], { backlinks: 3, words: 10 }),
    ...many("solo", ["Solo"], 20),
  ]);
  const at = (id: string) => g.stars.find((x) => x.id === id) as (typeof g.stars)[number];
  assert.ok(at("long.md").rank < at("short.md").rank, "word count breaks a backlink tie");
}
for (const root of ["Work", "Fun", DAYS]) {
  const ranks = galaxy.stars.filter((s) => s.area !== null && cluster(s.area).root === root && !s.id.startsWith("Areas/")).map((s) => s.rank);
  assert.ok(Math.min(...ranks) === 0 && Math.max(...ranks) === 1, `the ${root} arm runs from core to tip`);
}
{
  const arm = live.filter((s) => s.area !== null && s.kind !== "brain");
  for (const s of arm) assert.ok(flat(s) > 2 * galaxy.core, "the deep core stays clear of arm stars");
  const radii = arm.map(flat).sort((x, y) => x - y);
  const [lo, hi] = [radii[0], radii[radii.length - 1]];
  const third = (hi - lo) / 3;
  const density = (from: number, to: number) => radii.filter((r) => r >= from && r <= to).length / (to * to - from * from);
  const crowding = density(lo, lo + third) / density(hi - third, hi);
  assert.ok(crowding < 1.8, `notes spread evenly by area, not crowded at the core (inner ${crowding.toFixed(2)}× outer)`);
}

assert.equal(star("garden0.md").area, "Garden");
const life = cluster("Life");
for (const kid of ["Home", "Food", "Garden"]) {
  assert.equal(cluster(kid).root, "Life");
  assert.ok(Math.abs(turn(cluster(kid).angle - life.angle)) < Math.abs(turn(cluster("Work").angle - life.angle)), `${kid} is a strand of the Life arm`);
}

assert.equal(star("bridge.md").area, "Work", "a multi-area note sits in its first area's arm");
const bridges = galaxy.bridges.filter((b) => galaxy.stars[b.star].id === "bridge.md");
assert.equal(bridges.length, 1, "and bridges to its other area");
assert.equal(bridges[0].area, "Fun", "the bridge knows which area it reaches");
const end = bridges[0].points.at(-1) as { x: number; y: number; z: number };
assert.ok(Math.abs(flat(end) - flat(star("bridge.md"))) < 1e-6, "a bridge runs around the disc at the note's distance");
const angleOf = (a: { x: number; z: number }) => Math.atan2(a.x, a.z);
const nearestFun = Math.min(
  ...galaxy.stars.filter((s) => s.id.startsWith("fun")).map((s) => Math.abs(turn(angleOf(s) - angleOf(end)))),
);
assert.ok(nearestFun < Math.abs(turn(angleOf(end) - angleOf(star("bridge.md")))), "the bridge ends in the other area's arm");
assert.ok(!galaxy.bridges.some((b) => galaxy.stars[b.star].id === "nested.md"), "no bridge to a note's own parent area");
assert.ok(!galaxy.bridges.some((b) => galaxy.stars[b.star].id === "siblings.md"), "no bridge between areas on the same branch");

{
  const ids = (name: string) =>
    (galaxy.collisions.find((c) => collisionName(c) === name)?.stars ?? []).map((i) => galaxy.stars[i].id).sort();
  assert.deepEqual(ids("Fun × Work"), ["bridge.md", "venture.md"], "notes on two branches collide, roots sorted");
  assert.deepEqual(ids("Fun × Personal"), ["venture.md"], "a three-branch note joins every pair");
  assert.deepEqual(ids("Personal × Work"), ["venture.md"]);
  assert.equal(galaxy.collisions.length, 3, "same-branch, archived and single-area notes don't collide");
  assert.equal(galaxy.collisions[0].stars.length, 2, "the busiest pair comes first");
  assert.equal(galaxy.collisions.find((c) => collisionName(c) === "Fun × Work")?.projects, 1, "projects are counted");
  for (const c of galaxy.collisions) {
    assert.deepEqual(collisionPoint(c, 0), c.from);
    assert.deepEqual(collisionPoint(c, 1), c.to);
    assert.ok(collisionPoint(c, 0.5).y > Math.max(c.from.y, c.to.y), "the arc rises over the disc");
  }
  console.log("collisions: ok");
}

const mixed = star("mixed.md");
assert.ok(!mixed.archived && mixed.area === "Work", "a live area outranks an archived one");
assert.ok(cluster("Retired").archived && star("retired0.md").archived, "archived children stay in their arm, dimmed");
assert.equal(cluster("Retired").root, "Life");
assert.ok(star("old0.md").archived && flat(star("old0.md")) > flat(star("work0.md")), "archived roots drift in the halo");

const loose = star("loose.md");
assert.ok(loose.area === null && loose.archived, "area-less notes are muted");
assert.ok(flat(loose) > Math.max(...live.map(flat)) && dist(loose, origin) <= galaxy.radius + 1e-9, "area-less notes ring the disc");

const areaNote = star("Areas/Work.md");
assert.deepEqual([areaNote.x, areaNote.y, areaNote.z], [cluster("Work").x, cluster("Work").y, cluster("Work").z]);

assert.equal(cluster(DAYS).parent, null, "days is its own arm");
{
  const arms = roots.map((r) => r.angle);
  const wedges = arms.map((a, i) => turn((arms[(i + 1) % arms.length] ?? a) - (arms[(i - 1 + arms.length) % arms.length] ?? a)));
  const daysWedge = Math.abs(wedges[arms.length - 1]);
  const others = wedges.slice(0, -1).map(Math.abs);
  assert.ok(daysWedge <= Math.max(...others) * 1.25, "the days arm is no wider than a typical area arm");
}
assert.equal(star("Days/2024-03-01.md").area, "2024-03", "a day joins its month");
assert.equal(cluster("2024-03").parent, "2024", "a month sits inside its year");
assert.equal(star("Days/notes.md").area, UNDATED, "an undated day stays in Undated");
assert.equal(star("Days/filed.md").area, "Work", "a day with an area joins that area");
assert.ok(flat(cluster("2025-05")) < flat(cluster("2024-03")), "on the days arm, recent months sit nearer the core");
assert.ok(flat(star("Days/2025-05-10.md")) < flat(star("Days/2024-03-01.md")), "days are ranked by the date in their name");
assert.ok(cluster("2024").angle === cluster(DAYS).angle && cluster("2024-03").angle === cluster(DAYS).angle, "years and months are knots along the days arm");
assert.equal(galaxy.starFor(note("Days/2024-07-04.md", [], { kind: "day" })).area, "2024", "a day in a new month joins its year");
assert.equal(clusterLabel("2024-03"), "March", "months are labelled by name");
assert.equal(clusterLabel("2024"), "2024");

const late = galaxy.starFor(note("late.md", ["Garden"], { backlinks: 1000 }));
assert.equal(late.area, "Garden", "a late note joins its area");
assert.ok(flat(late) < flat(cluster("Garden")), "a heavily linked late note lands nearer the core than its area's middle");
assert.equal(galaxy.starFor(note("new.md", [])).area, null, "a late area-less note lands in the halo");

{
  const ranks = ["Zeta", "Alpha", "Unranked"];
  const g = layoutGalaxy(
    ranks.map((name, i) => ({ name, parent: null, priority: name === "Unranked" ? null : i + 1 })).reverse(),
    ranks.flatMap((name) => many(name, [name], 5)),
  );
  const at = (name: string) => g.clusters.find((c) => c.name === name)?.angle ?? Number.NaN;
  assert.ok(at("Zeta") > at("Alpha") && at("Alpha") > at("Unranked"), "priority beats name; unranked come last");
}

{
  const lightness = ([r, g, b]: number[]) => {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  };
  const white: [number, number, number] = [1, 1, 1];
  liftLightness(white, 0.78).forEach((v) => assert.ok(Math.abs(v - 1) < 1e-6, "light colours are left alone"));
  const navy: [number, number, number] = [0.01, 0.02, 0.2];
  const lifted = liftLightness(navy, 0.78);
  assert.ok(lightness(lifted) > 0.7, "a dark colour is lifted to readable lightness");
  assert.ok(lifted[2] > lifted[0] && lifted[2] > lifted[1], "and keeps its hue");
}

assert.ok(starSize(100, 5) > starSize(100, 0), "backlinks grow stars");
assert.ok(starSize(5000, 0) > starSize(100, 0), "words grow stars");
assert.ok(starSize(0, 0) >= 1);
assert.ok(starSize(20_000, 2_000) > starSize(20_000, 500), "heavier notes still grow");
assert.ok(starSize(1_000_000, 100_000) * 2 < north.size, "even the heaviest ringed star stays under half the north star");

const p = { x: 10, y: 3, z: -4 };
assert.deepEqual(swirl(p, origin, 0), p, "no swirl at t=0");
const moved = swirl(p, origin, 50);
assert.ok(Math.abs(flat(moved) - flat(p)) < 1e-9 && moved.y === p.y, "the disc turns about its axis");
assert.ok(dist(moved, p) > 0.1, "swirl moves stars");
const turned = (a: { x: number; y: number; z: number }) => turn(Math.atan2(swirl(a, origin, 50).z, swirl(a, origin, 50).x) - Math.atan2(a.z, a.x));
assert.ok(Math.abs(turned({ x: 500, y: 0, z: 0 }) - turned(p)) < 1e-9, "the disc turns as one, so arms don't wind up");

assert.equal(star("Brain/North Star.md").rank, 0);
assert.ok(star("work39.md").rank < star("work0.md").rank, "rank runs from 0 at the heaviest");
assert.equal(loose.rank, 1, "halo stars rank last");
{
  const work = galaxy.stars.filter((s) => s.area === "Work" && !s.id.startsWith("Areas/"));
  assert.ok(flat(cluster("Work").label) > Math.max(...work.map(flat)) * 0.95, "top-level labels sit at their arm's tip");
  assert.deepEqual(cluster("Garden").label, { x: cluster("Garden").x, y: cluster("Garden").y, z: cluster("Garden").z }, "sub-area labels stay on their strand");
}
assert.equal(galaxy.dust.length, 12 * galaxy.clusters.filter((c) => c.depth === 0 && !c.archived).length, "dust lanes fill every gap between arms");
for (const d of galaxy.dust) assert.ok(flat(d) <= galaxy.radius && d.size > 0);

assert.equal(parseMet(2015), Date.UTC(2015, 0, 1), "a bare year works (YAML reads it as a number)");
assert.equal(parseMet("2015-06"), Date.UTC(2015, 5, 1), "year and month work");
assert.equal(parseMet(" 2015-06-12 "), Date.UTC(2015, 5, 12), "a full date works");
assert.equal(parseMet("sometime"), undefined, "anything else is ignored");
assert.equal(parseMet(undefined), undefined);
{
  const people = Array.from({ length: 30 }, (_, i) =>
    note(`Relationships/p${i}.md`, ["Pals"], { person: true, backlinks: 500 + i, ...(i < 10 ? { met: Date.UTC(2000 + i, 0, 1) } : {}) }),
  );
  const g = layoutGalaxy([{ name: "Pals", parent: null }], [...people, ...many("pal", ["Pals"], 30)]);
  const at = (id: string) => g.stars.find((x) => x.id === id) as (typeof g.stars)[number];
  const unknown = people.slice(10).map((p) => at(p.id).rank).sort((a, b) => a - b);
  assert.ok(unknown[0] < 0.2 && unknown.at(-1)! > 0.8, "people with no met date spread along the whole arm, not at the core");
  assert.ok(at("Relationships/p9.md").rank < at("Relationships/p0.md").rank, "people met more recently sit nearer the core");
  assert.ok(at("pal29.md").rank === 0, "ordinary notes still sink by links, unaffected by heavier people");
}

console.log("area-galaxy disc: ok");

{
  const box = (x: number, y: number, width = 100) => ({ x, y, width, height: 14 });
  assert.deepEqual(spreadLabels([box(0, 0), box(500, 0)], 4), [0, 0], "apart labels stay put");
  const slots = spreadLabels([box(0, 0), box(10, 2), box(5, -1), null], 4);
  assert.equal(slots[0], 0, "first label keeps its spot");
  assert.equal(new Set(slots.slice(0, 3)).size, 3, "stacked labels get distinct rows");
  assert.equal(slots[3], 0);
  const placed = [box(0, 0), box(10, 2), box(5, -1)].map((b, i) => ({ ...b, y: b.y + slots[i] * 18 }));
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      assert.ok(Math.abs(placed[i].y - placed[j].y) >= 14, "no two labels overlap");
    }
  }
  assert.deepEqual(spreadLabels([box(0, 0), box(10, 2)], 4, [0, -1]), [0, -1], "a free preferred row is kept");
  console.log("label spreading: ok");
}

{
  const trail = createTrail();
  assert.equal(trail.current().kind, "home");
  assert.ok(!trail.canBack() && !trail.canForward());
  trail.visit({ kind: "focus", area: "Tech" });
  trail.visit({ kind: "focus", area: "Tech" });
  trail.visit({ kind: "isolate", area: "Tech" });
  trail.visit({ kind: "inside" });
  assert.deepEqual(trail.back(), { kind: "isolate", area: "Tech" }, "back steps one stop");
  assert.deepEqual(trail.back(), { kind: "focus", area: "Tech" }, "repeat visits don't stack");
  assert.deepEqual(trail.forward(), { kind: "isolate", area: "Tech" }, "forward undoes back");
  trail.visit({ kind: "focus", area: "Life" });
  assert.ok(!trail.canForward(), "a new visit drops the forward stops");
  assert.equal(trail.back()?.kind, "isolate");
  assert.equal(trail.back()?.kind, "focus");
  assert.equal(trail.back()?.kind, "home");
  assert.equal(trail.back(), null, "nothing before home");
  trail.visit({ kind: "collision", pair: "A × B" });
  trail.visit({ kind: "collision", pair: "A × C" });
  assert.deepEqual(trail.back(), { kind: "collision", pair: "A × B" }, "collision stops differ by pair");
  assert.ok(CONTROLS.every((c) => c.verb && c.desktop && c.vision), "every control has both inputs");
  console.log("galaxy nav: ok");
}
