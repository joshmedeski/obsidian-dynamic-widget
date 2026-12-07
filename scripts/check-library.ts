import assert from "node:assert/strict";
import {
  BAY_INNER,
  CASE_D,
  PER_SHELF,
  READ,
  TABLE,
  ROW_PITCH,
  TO_READ,
  WALL_X,
  evenSplit,
  filedUnder,
  libraryLayout,
  shelfOrder,
  shelfY,
  surname,
} from "../src/library.ts";

const book = (title: string, authors: string[] = [], released = 0, read = false) => ({ id: `Books/${title}.md`, title, authors, released, read });

assert.equal(surname("Martin Luther King Jr."), "King");
assert.equal(surname("Cal Newport"), "Newport");
assert.equal(filedUnder(book("The Daily Stoic")), "Daily Stoic");
assert.deepEqual(evenSplit(10, 4), [3, 3, 2, 2]);

assert.deepEqual(
  shelfOrder([
    book("Deep Work", ["Cal Newport"], Date.UTC(2016, 0)),
    book("Ego Is the Enemy", ["Ryan Holiday"]),
    book("Digital Minimalism", ["Cal Newport"], Date.UTC(2019, 0)),
    book("The Bible"),
    book("Atomic Habits", ["James Clear"]),
  ]).map((b) => b.title),
  ["The Bible", "Atomic Habits", "Ego Is the Enemy", "Deep Work", "Digital Minimalism"],
  "by first author's surname, then release date; no author files under the title",
);

const books = Array.from({ length: 126 }, (_, i) => book(`Book ${i}`, [`Author ${String.fromCharCode(65 + (i % 26))}${i}`], 0, i % 5 < 3));
const a = libraryLayout(books);
assert.equal(JSON.stringify(a), JSON.stringify(libraryLayout(books)), "layout is deterministic");
assert.equal(a.slots.length, books.length, "every book is shelved");
assert.deepEqual(
  a.stock,
  [...shelfOrder(books.filter((b) => b.read)), ...shelfOrder(books.filter((b) => !b.read))],
  "read books first, then unread, A–Z in each",
);
assert.deepEqual(a.sections.map((s) => s.label), [READ, TO_READ]);
const bayOf = (read: boolean) => new Set(a.slots.filter((_, i) => a.stock[i].read === read).map((s) => s.bay));
assert.ok([...bayOf(true)].every((b) => !bayOf(false).has(b)), "read and unread books never share a bay");
assert.equal(a.bays, a.sections.reduce((n, s) => n + s.bays, 0), "the bookcase is only as long as the books need");
assert.ok(a.bays <= 7, "126 books fit a modest bookcase");

const perShelf = new Map<string, number>();
for (const s of a.slots) perShelf.set(`${s.bay}:${s.row}`, (perShelf.get(`${s.bay}:${s.row}`) ?? 0) + 1);
assert.ok([...perShelf.values()].every((n) => n >= 2 && n <= PER_SHELF), "books are spread out, never crammed");

for (const s of a.slots) {
  const bottom = s.y - (s.h / 2) * Math.cos(s.tilt) - (s.t / 2) * Math.sin(s.tilt);
  assert.ok(Math.abs(bottom - shelfY(s.row)) < 1e-9, "books rest on their shelf");
  const top = s.y + (s.h / 2) * Math.cos(s.tilt);
  assert.ok(top < shelfY(s.row) + ROW_PITCH - 0.03, "books clear the shelf above");
  assert.ok(s.x - (s.t / 2) * Math.cos(s.tilt) - (s.h / 2) * Math.sin(s.tilt) > WALL_X - CASE_D, "books sit inside the shelf depth");
  const z0 = a.bayZ(s.bay);
  assert.ok(s.z - s.w / 2 >= z0 && s.z + s.w / 2 <= z0 + BAY_INNER, "books stay inside their bay");
}
for (const [key] of perShelf) {
  const row = a.slots.filter((s) => `${s.bay}:${s.row}` === key).sort((p, q) => p.z - q.z);
  for (let i = 1; i < row.length; i++) assert.ok(row[i].z - row[i].w / 2 > row[i - 1].z + row[i - 1].w / 2, "covers don't overlap");
}

const small = libraryLayout([book("Only One", [], 0, true)]);
assert.equal(small.bays, 3, "a tiny library still gets a small bookcase");
assert.equal(small.slots[0].bay, 2, "and the books sit at the door end");

const nowReading = { ...book("Hope and Help", ["Claire Weekes"]), reading: true };
const withTable = libraryLayout([...books, nowReading]);
const onTable = withTable.slots[withTable.stock.lastIndexOf(nowReading)];
assert.equal(withTable.stock.at(-1), nowReading, "the table copies come after the shelves");
assert.ok(onTable.row < 0 && Math.hypot(onTable.x - TABLE.x, onTable.z - TABLE.z) < TABLE.top, "and lie on the coffee table");
assert.ok(Math.abs(onTable.y - onTable.t / 2 - (TABLE.h + TABLE.slab / 2)) < 1e-9, "resting on its top");
assert.equal(withTable.stock.filter((b) => b === nowReading).length, 2, "and stay on their shelf too");
const two = libraryLayout([...books, nowReading, { ...book("Grit", ["Angela Duckworth"]), reading: true }]).slots.filter((s) => s.row < 0);
assert.ok(Math.hypot(two[0].x - two[1].x, two[0].z - two[1].z) > 0.25 && two[0].yaw !== two[1].yaw, "two books I'm reading lie apart, at different angles");

console.log("library ok");
