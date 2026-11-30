import assert from "node:assert/strict";
import {
  BAY_COLS,
  BAY_W,
  CASE,
  FRONT_ZONE,
  CATCH_ALL,
  MIN_SECTION,
  NEW_RELEASES,
  ROW_UNIT,
  SHELF_D,
  SIGN_Y,
  STORE_H,
  TELEVISION,
  type Title,
  shelfOrder,
  storeLayout,
  unitOf,
} from "../src/video-store.ts";

const year = (y: number) => Date.UTC(y, 0, 1);
const movie = (title: string, released = 0, genres?: string[]): Title => ({ title, kind: "movie", released, genres });
const show = (title: string): Title => ({ title, kind: "tv show" });

assert.deepEqual(
  shelfOrder([show("Silo"), movie("The Matrix"), movie("Elf"), movie("9-1-1"), movie("A Bug's Life"), movie("Alien", 0, ["Horror"])]).map((t) => t.title),
  ["Alien", "9-1-1", "A Bug's Life", "Elf", "The Matrix", "Silo"],
  "genre sections first, then the catch-all, then TV; leading articles and digits ignored",
);

const many = [
  ...Array.from({ length: 56 }, (_, i) => movie(`Movie ${String(i).padStart(2, "0")}`, year(1990 + i))),
  ...Array.from({ length: 9 }, (_, i) => show(`Show ${i}`)),
];
for (const titles of [[], many.slice(0, 3), many, [...many, ...many.map((t) => ({ ...t, title: `${t.title} II` }))]]) {
  const store = storeLayout(titles);
  assert.equal(store.slots.length, store.stock.length);
  assert.equal(store.stock.length, titles.length, "every title on the shelves exactly once");
  assert.equal(new Set(store.stock).size, titles.length);

  for (const s of store.slots) {
    for (const side of [-1, 1]) {
      const along = (side * CASE.w) / 2;
      const x = s.x + along * Math.cos(s.yaw);
      const z = s.z - along * Math.sin(s.yaw);
      assert.ok(Math.abs(x) <= store.width / 2 - 1e-9 && z >= -store.depth / 2 && z <= store.depth / 2, "cases inside the store");
    }
    const unit = unitOf(store.bays[s.bay]);
    assert.ok(s.y + CASE.h / 2 < unit.height, "cases below the top of the shelving");
    const lowest = s.y - (CASE.h / 2) * Math.cos(s.tilt) - (CASE.d / 2) * Math.sin(s.tilt);
    const ledge = unit.base + Math.round((lowest - unit.base) / unit.pitch) * unit.pitch;
    assert.ok(lowest >= ledge - 1e-9 && lowest - ledge < 0.005, "cases rest on their ledge, not through it");
  }
  assert.ok(SIGN_Y + 0.2 < STORE_H, "signs under the ceiling");

  const footprint = (b: (typeof store.bays)[number]) => {
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const xs = [-BAY_W / 2, BAY_W / 2].flatMap((u) => [0, SHELF_D].map((v) => b.x + u * c + v * s));
    const zs = [-BAY_W / 2, BAY_W / 2].flatMap((u) => [0, SHELF_D].map((v) => b.z - u * s + v * c));
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  const boxes = store.bays.map(footprint);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]];
      const apart = a.x1 <= b.x0 + 1e-9 || b.x1 <= a.x0 + 1e-9 || a.z1 <= b.z0 + 1e-9 || b.z1 <= a.z0 + 1e-9;
      assert.ok(apart, "bays don't overlap");
    }
  }
  for (const box of boxes) {
    assert.ok(box.x0 >= -store.width / 2 - 1e-9 && box.x1 <= store.width / 2 + 1e-9, "bays inside the walls");
    assert.ok(box.z1 <= store.depth / 2 - FRONT_ZONE + 1e-9, "front zone clear for the counter and door");
  }
  const left = store.bays.filter((b) => b.wall === "left");
  for (const b of left) assert.ok(b.z - BAY_W / 2 >= -store.depth / 2 + SHELF_D - 1e-9, "side bays start past the back shelving");

  store.slots.forEach((s, i) => {
    const section = store.bays[s.bay].section;
    const own = store.stock[i].kind === "tv show" ? TELEVISION : CATCH_ALL;
    assert.ok(section === own || section === NEW_RELEASES, "each title in its own section's bay");
  });
  for (let i = 1; i < store.slots.length; i++) {
    const [a, b] = [store.slots[i - 1], store.slots[i]];
    if (a.bay === b.bay) continue;
    assert.ok(b.bay === a.bay + 1, "sections fill bays in sweep order");
  }
  assert.ok(store.walk.x > 0 && store.walk.zMax > store.walk.zMin, "room to walk");
}

const store = storeLayout(many);
assert.deepEqual(
  store.stock.slice(0, BAY_COLS).map((t) => t.title),
  ["Movie 55", "Movie 54", "Movie 53", "Movie 52", "Movie 51"],
  "New Releases: the newest movies, newest first",
);
assert.deepEqual(store.signs.map((s) => s.label), [NEW_RELEASES, CATCH_ALL, TELEVISION], "one sign per section on each wall");
const big = storeLayout(Array.from({ length: 520 }, (_, i) => movie(`Film ${i}`, year(1950 + (i % 70)), [["Action", "Comedy", "Drama", "Horror"][i % 4]])));
assert.ok(big.gondolas.length >= 2, "a big catalogue gets rows down the middle");
assert.ok(big.bays.some((b) => b.wall.startsWith("row") && b.section), "the rows hold titles");
assert.ok(ROW_UNIT.height < 1.3, "rows down the middle are low enough to see over");
const lonely = storeLayout([...many, movie("Shane", year(1953), ["Western"]), ...Array.from({ length: MIN_SECTION }, (_, i) => movie(`Scream ${i}`, year(1960), ["Horror"]))]);
assert.ok(!lonely.bays.some((b) => b.section === "Western"), "a genre too small for its own bay joins the catch-all");
assert.ok(lonely.stock.some((t) => t.title === "Shane"), "and its titles are still shelved");
assert.ok(lonely.bays.some((b) => b.section === "Horror"), "a big enough genre keeps its own section");
const tiny = storeLayout(many.slice(0, 3));
assert.equal(tiny.gondolas.length, 0, "a small catalogue stays on the walls");
console.log("video store: ok");
