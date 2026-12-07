import assert from "node:assert/strict";
import {
  BAY_COLS,
  BAY_W,
  CASE,
  FRONT_ZONE,
  CATCH_ALL,
  MIN_SECTION,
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
import { TOP_RATED, collectionName, directed, filmKey, matchNote, inCollection, mediaOf, pageLimit, owners, parseSource, queue, shelvedOf, sourceQueries, toTitle, unsorted, writeLedger } from "../src/collections.ts";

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
    assert.equal(section, own, "each title in its own section's bay");
  });
  for (let i = 1; i < store.slots.length; i++) {
    const [a, b] = [store.slots[i - 1], store.slots[i]];
    if (a.bay === b.bay) continue;
    assert.ok(b.bay === a.bay + 1, "sections fill bays in sweep order");
  }
  assert.ok(store.walk.x > 0 && store.walk.zMax > store.walk.zMin, "room to walk");
}

const store = storeLayout(many);
assert.equal(store.stock.length, many.length, "every title shelved once, the newest in their own sections");
assert.deepEqual(store.signs.map((s) => s.label), [CATCH_ALL, TELEVISION], "one sign per section on each wall, no New Releases");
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
assert.ok(big.signs.some((s) => s.yaw !== 0 && Math.abs(Math.abs(s.x) - big.width / 2) > 1e-6), "the rows down the middle carry their section titles");

console.log("video store: ok");

const ghibli = (title: string, genre: string): Title => ({ title, kind: "movie", genres: [genre], collection: "Studio Ghibli", watch: "seen" });
assert.deepEqual(
  shelfOrder([movie("Alien", 0, ["Horror"]), ghibli("Totoro", "Family"), ghibli("Ponyo", "Animation")]).map((t) => t.title),
  ["Ponyo", "Totoro", "Alien"],
  "collection titles shelve under their first genre, not their collection",
);
assert.ok(!storeLayout([ghibli("Ponyo", "Animation"), ...many]).signs.some((s) => s.label === "Studio Ghibli"), "collections get no section of their own");

assert.deepEqual(parseSource("company/10342"), { kind: "company", id: 10342, tv: true });
assert.deepEqual(sourceQueries(parseSource("company/3", false)!).map((q) => q.media), ["movie"], "tv: false drops series");
assert.equal(parseSource("10342"), null);
assert.deepEqual(sourceQueries({ kind: "company", id: 1, tv: true }).map((q) => q.media), ["movie", "tv"]);
assert.match(sourceQueries({ kind: "company", id: 3, tv: true })[0].path, /with_runtime\.gte=40/, "feature films only, no shorts");
assert.deepEqual(sourceQueries({ kind: "collection", id: 9, tv: true }).map((q) => [q.path, q.media]), [["collection/9", "movie"]]);
{
  const notes = new Map([
    [filmKey("movie", "The Help", 2011), "help"],
    [filmKey("movie", "Casablanca", 1942), "casablanca"],
    [filmKey("movie", "West Side Story", 1961), "wss"],
    [filmKey("movie", "Fast and Furious"), "fast"],
  ]);
  assert.equal(matchNote(notes, "movie", "the help", Date.parse("2011-08-09")), "help", "a note matches its TMDB title by name and year");
  assert.equal(matchNote(notes, "movie", "Casablanca", Date.parse("1943-01-23")), "casablanca", "a year either way still matches");
  assert.equal(matchNote(notes, "movie", "West Side Story", Date.parse("2021-12-10")), undefined, "remakes stay apart");
  assert.equal(matchNote(notes, "movie", "Fast & Furious", Date.parse("2009-04-02")), "fast", "an undated note matches on title");
}
assert.deepEqual(parseSource("top_rated"), { kind: "top_rated", id: TOP_RATED, tv: true });
assert.deepEqual(parseSource("list/634"), { kind: "list", id: 634, tv: true });
assert.equal(parseSource("person"), null);
{
  const [top] = sourceQueries(parseSource("top_rated")!);
  assert.equal(pageLimit(top, 50), 10, "top 200 is ten pages of twenty");
  const [list] = sourceQueries(parseSource("list/1")!);
  assert.deepEqual([{ id: 1, media_type: "tv" }, { id: 2, media_type: "person" }].map((i) => mediaOf(i, list)), ["tv", null], "lists take each item's own media and skip people");
  assert.equal(sourceQueries(parseSource("person/488")!)[0].directedBy, 488);
  assert.deepEqual([...directed({ crew: [{ id: 1, job: "Director" }, { id: 2, job: "Producer" }] })], [1], "a person source keeps only films they directed");
}
const t = (id: number, date: string) => toTitle({ id, title: `T${id}`, release_date: date, poster_path: null }, "movie");
const titles = inCollection([t(2, "2001-07-20"), t(1, "1988-04-16"), t(3, ""), t(1, "1988-04-16")]);
assert.deepEqual(titles.map((x) => x.key), ["movie/1", "movie/2", "movie/3"], "deduped, by release, undated last");
assert.equal(toTitle({ id: 5, name: "Show", first_air_date: "2014-01-01" }, "tv").kind, "tv show");
assert.deepEqual(toTitle({ id: 6, title: "X", genre_ids: [16, 10751, 1] }, "movie").genres, ["Animation", "Family"]);
const ledger = { "movie/1": "seen", "movie/2": "unseen", "movie/3": "skip" };
assert.deepEqual(unsorted(titles, ledger).map((x) => x.key), ["movie/2"], "the old unseen value goes back in the queue");
assert.equal(shelvedOf(ledger, "movie/1"), "seen");
assert.equal(shelvedOf(ledger, "movie/2"), undefined);
assert.equal(shelvedOf(ledger, "movie/3"), undefined, "skipped titles never reach the shelves");
assert.equal(shelvedOf({ "movie/4": "want" }, "movie/4"), "want");
assert.equal(writeLedger({ b: "seen", a: "unseen" }), '{\n  "a": "unseen",\n  "b": "seen"\n}\n');

{
  const pixar = { name: "Pixar", titles: [t(1, "1995-11-22"), t(2, "1999-11-24"), t(5, "2003-05-30")] };
  const toyStory = { name: "Toy Story", titles: [t(1, "1995-11-22"), t(2, "1999-11-24")] };
  const owner = owners([pixar, toyStory]);
  assert.equal(owner.get("movie/1"), "Toy Story", "the smaller, more specific collection owns a shared title");
  assert.equal(owner.get("movie/5"), "Pixar");
  assert.deepEqual(
    queue([toyStory, pixar]).map((i) => `${i.collection}:${i.title.key}`),
    ["Pixar:movie/5", "Toy Story:movie/1", "Toy Story:movie/2"],
    "sort-all walks collections A–Z, each title once, under its owner",
  );
  assert.equal(collectionName("Dune Collection"), "Dune");
  assert.equal(collectionName("Pixar"), "Pixar");
}
