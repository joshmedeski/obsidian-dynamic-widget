import assert from "node:assert/strict";
import { type Cluster, DAYS, type GalaxyNote, UNDATED, layoutGalaxy, spreadLabels, starSize, swirl } from "../src/area-galaxy.ts";
import { CONTROLS, createTrail } from "../src/galaxy-nav.ts";

const areas = [
  { name: "Life", parent: null },
  { name: "Work", parent: null },
  { name: "Home", parent: "Life" },
  { name: "Garden", parent: "Home" },
  { name: "A", parent: "B" },
  { name: "B", parent: "A" },
  { name: "Orphan", parent: "Missing" },
];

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

const notes: GalaxyNote[] = [
  note("Brain/North Star.md", [], { kind: "north" }),
  ...Array.from({ length: 12 }, (_, i) => note(`Brain/b${i}.md`, ["Work"], { kind: "brain" })),
  ...Array.from({ length: 40 }, (_, i) => note(`life${i}.md`, ["Life"])),
  ...Array.from({ length: 40 }, (_, i) => note(`work${i}.md`, ["Work"])),
  ...Array.from({ length: 10 }, (_, i) => note(`garden${i}.md`, ["Garden"])),
  note("bridge.md", ["Life", "Work"]),
  note("loose.md", []),
  note("Areas/Work.md", ["Nope"], { anchor: "Work" }),
];

const galaxy = layoutGalaxy(areas, notes);
assert.deepEqual(
  { ...layoutGalaxy(areas, notes), starFor: null },
  { ...galaxy, starFor: null },
  "layout is deterministic",
);
notes.forEach((n, i) => assert.deepEqual(galaxy.starFor(n), galaxy.stars[i], "starFor places a note as the layout did"));
{
  const late = galaxy.starFor(note("late.md", ["Garden"]));
  const garden = galaxy.clusters.find((c) => c.name === "Garden");
  assert.deepEqual(late.center, { x: garden?.x, y: garden?.y, z: garden?.z }, "a late note joins its area");
  assert.equal(galaxy.starFor(note("new.md", [])).area, null, "a late area-less note lands in the outer ring");
  assert.equal(galaxy.starFor(note("Days/2099-01-01.md", [], { kind: "day" })).area, null, "a day in an unknown year lands in the ring");
}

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
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const origin = { x: 0, y: 0, z: 0 };

assert.equal(galaxy.clusters.length, areas.length);
assert.equal(cluster("Home").parent, "Life");
assert.equal(cluster("Garden").root, "Life");
assert.equal(cluster("A").parent, null, "cycles become roots");
assert.equal(cluster("B").parent, null);
assert.equal(cluster("Orphan").parent, null, "missing parent becomes root");

for (const child of galaxy.clusters.filter((c) => c.parent !== null)) {
  const parent = cluster(child.parent as string);
  assert.ok(dist(child, parent) + child.extent <= parent.extent + 1e-9, `${child.name} stays inside ${parent.name}`);
}
const tops = galaxy.clusters.filter((c) => c.depth === 0);
for (const a of tops) {
  for (const b of tops) {
    if (a !== b) assert.ok(dist(a, b) >= 0.4 * (a.extent + b.extent), `${a.name} and ${b.name} families stay apart`);
  }
}

const topRoots = tops.filter((c) => !c.folder && !c.archived);
assert.ok(topRoots.some((c) => c.x < 0) && topRoots.some((c) => c.x > 0), "roots fill both hemispheres");
const span = (k: "x" | "y" | "z") => Math.max(...topRoots.map((c) => c[k])) - Math.min(...topRoots.map((c) => c[k]));
assert.ok(span("z") > span("y"), "the brain is longer than it is tall");

const north = star("Brain/North Star.md");
assert.deepEqual([north.x, north.y, north.z], [0, 0, 0], "north star sits at the centre");
assert.ok(north.size > star("work0.md").size, "north star outshines ordinary notes");

const brain = galaxy.stars.filter((s) => s.kind === "brain");
assert.equal(brain.length, 12);
for (const b of brain) {
  assert.ok(dist(b, origin) > 0 && dist(b, origin) <= galaxy.core, "brain notes ring the north star");
  assert.equal(b.area, null, "brain notes ignore their areas");
}
for (const c of galaxy.clusters.filter((c) => c.depth === 0 && c.name !== DAYS)) {
  assert.ok(dist(c, origin) - c.extent > galaxy.days, `${c.name} clears the brain core`);
}

const avgDist = (prefix: string, to: string) => {
  const s = galaxy.stars.filter((s) => s.id.startsWith(prefix));
  return s.reduce((sum, x) => sum + dist(x, cluster(to)), 0) / s.length;
};
assert.ok(avgDist("life", "Life") < avgDist("life", "Work"), "notes gather around their own area");
assert.ok(avgDist("work", "Work") < avgDist("work", "Life"));

const bridge = star("bridge.md");
assert.ok(dist(bridge, cluster("Life")) < dist(cluster("Work"), cluster("Life")), "bridge sits between");
assert.ok(dist(bridge, cluster("Work")) < dist(cluster("Work"), cluster("Life")));

const loose = star("loose.md");
assert.equal(loose.area, null, "area-less notes belong to no cluster");
assert.ok(loose.archived, "area-less notes are muted");
const sky = Math.max(...galaxy.clusters.map((c) => dist(c, origin) + c.extent));
assert.ok(dist(loose, origin) > sky && dist(loose, origin) <= galaxy.radius + 1e-9, "area-less notes ring the sky");

const areaNote = star("Areas/Work.md");
assert.deepEqual([areaNote.x, areaNote.y, areaNote.z], [cluster("Work").x, cluster("Work").y, cluster("Work").z]);

assert.ok(starSize(100, 5) > starSize(100, 0), "backlinks grow stars");
assert.ok(starSize(5000, 0) > starSize(100, 0), "words grow stars");
assert.ok(starSize(0, 0) >= 1);

const p = { x: 10, y: 3, z: -4 };
const c = { x: 1, y: 2, z: 3 };
assert.deepEqual(swirl(p, c, 0), p, "no swirl at t=0");
const moved = swirl(p, c, 50);
assert.ok(Math.abs(dist(moved, c) - dist(p, c)) < 1e-9, "swirl keeps distance to centre");
assert.ok(dist(moved, p) > 0.1, "swirl moves stars");

console.log("area-galaxy: ok");

{
  const withArchive = layoutGalaxy(
    [
      ...areas,
      { name: "Old", parent: null, archived: true },
      { name: "OldKid", parent: "Old", archived: false },
      { name: "Retired", parent: "Life", archived: true },
    ],
    [
      ...notes,
      ...Array.from({ length: 8 }, (_, i) => note(`old${i}.md`, ["Old"])),
      ...Array.from({ length: 8 }, (_, i) => note(`retired${i}.md`, ["Retired"])),
      note("mixed.md", ["Retired", "Work"]),
    ],
  );
  const get = (name: string) => {
    const c = withArchive.clusters.find((c) => c.name === name);
    assert.ok(c, name);
    return c;
  };
  const s = (id: string) => {
    const x = withArchive.stars.find((x) => x.id === id);
    assert.ok(x, id);
    return x;
  };
  const live = withArchive.clusters.filter((c) => !c.archived && c.depth === 0);
  const liveReach = Math.max(...live.map((c) => dist(c, origin) + c.extent));
  const old = get("Old");
  assert.ok(old.archived);
  assert.ok(dist(old, origin) - old.extent > liveReach, "archived roots ring the live sky");
  assert.ok(get("OldKid").archived, "children of archived areas are archived");

  const retired = get("Retired");
  assert.ok(retired.archived);
  assert.equal(retired.parent, "Life", "archived child stays in its live family");
  assert.ok(dist(retired, get("Life")) + retired.extent <= get("Life").extent + 1e-9);

  assert.ok(s("old0.md").archived && s("retired0.md").archived, "stars of archived areas are dimmed");
  const mixed = s("mixed.md");
  assert.ok(!mixed.archived, "a live area outranks an archived one");
  assert.equal(mixed.area, "Work");
  assert.ok(!s("work0.md").archived);
  const reach = Math.max(...withArchive.clusters.map((c) => dist(c, origin) + c.extent));
  assert.ok(dist(s("loose.md"), origin) > reach, "the unsorted ring sits outside the archive ring");
  console.log("area-galaxy archive: ok");
}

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
  const g = layoutGalaxy(
    areas,
    [
      ...notes,
      ...Array.from({ length: 30 }, (_, i) => note(`Days/d${i}.md`, [], { kind: "day", folder: "Days" })),
      ...Array.from({ length: 20 }, (_, i) =>
        note(`Days/2024-03-${String(i + 1).padStart(2, "0")}.md`, [], { kind: "day", folder: "Days" }),
      ),
      ...Array.from({ length: 20 }, (_, i) =>
        note(`Days/2025-05-${String(i + 1).padStart(2, "0")}.md`, [], { kind: "day", folder: "Days" }),
      ),
      note("Days/filed.md", ["Work"], { kind: "day", folder: "Days" }),
      ...Array.from({ length: 6 }, (_, i) => note(`Inbox/i${i}.md`, [], { folder: "Inbox" })),
      ...Array.from({ length: 6 }, (_, i) => note(`Events/e${i}.md`, ["Nope"], { folder: "Events" })),
      ...Array.from({ length: 6 }, (_, i) => note(`Archives/a${i}.md`, [], { folder: "Archives" })),
      note("Inbox/filed.md", ["Life"], { folder: "Inbox" }),
    ],
  );
  const at = (id: string) => {
    const x = g.stars.find((x) => x.id === id);
    assert.ok(x, id);
    return x;
  };
  const cl = (name: string) => {
    const c = g.clusters.find((c) => c.name === name);
    assert.ok(c, name);
    return c;
  };
  const daysCluster = cl(DAYS);
  assert.equal(daysCluster.parent, null, "days is its own top-level section");
  assert.ok(daysCluster.folder);
  assert.ok(dist(daysCluster, origin) - daysCluster.extent > g.core, "days stay out of the brain core");
  assert.deepEqual(
    g.clusters.filter((c) => c.parent === DAYS).map((c) => c.name).sort(),
    ["2024", "2025", UNDATED],
    "days split into year clusters",
  );
  for (const y of g.clusters.filter((c) => c.parent === DAYS)) {
    assert.ok(dist(y, daysCluster) + y.extent <= daysCluster.extent + 1e-9, `${y.name} sits inside days`);
  }
  for (const d of g.stars.filter((s) => s.kind === "day")) {
    assert.ok(dist(d, origin) > g.core, "no day sits in the brain core");
  }
  assert.equal(at("Days/2024-03-01.md").area, "2024", "a day joins its year");
  assert.ok(
    dist(at("Days/2024-03-01.md"), cl("2024")) < dist(at("Days/2024-03-01.md"), cl("2025")),
    "a day sits with its year",
  );
  assert.equal(at("Days/filed.md").area, "Work", "a day with an area joins that area");
  assert.equal(at("Days/filed.md").kind, "note");

  for (const id of ["Inbox/i0.md", "Events/e0.md", "Archives/a0.md", "loose.md"]) {
    assert.ok(at(id).area === null && at(id).archived, `${id} joins the muted outer ring`);
  }
  assert.equal(at("Inbox/filed.md").area, "Life", "filed notes ignore their folder");
  assert.ok(!g.clusters.some((c) => c.name.endsWith("/")), "no per-folder clusters");
  console.log("area-galaxy folders: ok");
}

{
  const tree = [
    { name: "Community", parent: null },
    { name: "Tech", parent: null },
    { name: "More To Life", parent: "Community" },
    { name: "Houston", parent: "Community" },
    { name: "USAF", parent: "More To Life", archived: true },
    { name: "ICS", parent: "More To Life", archived: true },
    { name: "Governance Team", parent: "ICS", archived: true },
    { name: "Hope City", parent: "Houston", archived: true },
    { name: "USA Communications", parent: null, archived: true },
  ];
  const many = (prefix: string, areas: string[], n: number) =>
    Array.from({ length: n }, (_, i) => note(`${prefix}${i}.md`, areas));
  const g = layoutGalaxy(tree, [
    ...many("tech", ["Tech"], 200),
    ...many("community", ["Community"], 20),
    ...many("mtl", ["More To Life"], 30),
    ...many("houston", ["Houston"], 10),
    ...many("usaf", ["USAF"], 15),
    ...many("ics", ["ICS"], 60),
    ...many("gov", ["Governance Team"], 8),
    ...many("hope", ["Hope City"], 5),
    ...many("usacomm", ["USA Communications"], 5),
  ]);
  const c = (name: string) => {
    const x = g.clusters.find((x) => x.name === name);
    assert.ok(x, name);
    return x;
  };
  const inside = (child: string, ancestor: string) =>
    assert.ok(
      dist(c(child), c(ancestor)) + c(child).extent <= c(ancestor).extent + 1e-9,
      `${child} sits inside ${ancestor}`,
    );
  for (const [child, ancestor] of [
    ["More To Life", "Community"],
    ["USAF", "More To Life"],
    ["ICS", "More To Life"],
    ["USAF", "Community"],
    ["ICS", "Community"],
    ["Governance Team", "ICS"],
    ["Governance Team", "More To Life"],
    ["Governance Team", "Community"],
    ["Hope City", "Houston"],
  ]) inside(child, ancestor);
  assert.equal(c("ICS").depth, 2);
  assert.equal(c("Governance Team").depth, 3);
  assert.equal(c("ICS").root, "Community");
  const tech = c("Tech");
  assert.ok(dist(c("ICS"), c("More To Life")) < dist(c("ICS"), tech), "ICS is nearer More To Life than Tech");
  const ring = c("USA Communications");
  assert.ok(dist(ring, { x: 0, y: 0, z: 0 }) > dist(c("Community"), { x: 0, y: 0, z: 0 }), "only parentless archives go to the ring");
  console.log("area-galaxy grandchildren: ok");

{
  const roots = ["A", "B", "C", "D", "E", "F", "G", "H"].map((name) => ({ name, parent: null }));
  const g = layoutGalaxy(roots, [
    ...roots.flatMap(({ name }) => Array.from({ length: 10 }, (_, i) => note(`${name}${i}.md`, [name]))),
    ...Array.from({ length: 8 }, (_, i) => note(`ah${i}.md`, ["A", "H"])),
  ]);
  const c = (name: string) => g.clusters.find((x) => x.name === name) as Cluster;
  const others = roots.map((r) => r.name).filter((n) => n !== "A" && n !== "H");
  assert.ok(
    others.every((n) => dist(c("A"), c("H")) < dist(c("A"), c(n))),
    "areas that share notes sit side by side",
  );
  console.log("area-galaxy affinity: ok");
}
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
  assert.ok(CONTROLS.every((c) => c.verb && c.desktop && c.vision), "every control has both inputs");
  console.log("galaxy nav: ok");
}
