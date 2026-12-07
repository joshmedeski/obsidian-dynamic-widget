import assert from "node:assert/strict";
import { dueLabel, dueOnDay, isOverdue, notePathFromUrl, parseReminders } from "../src/reminder-list.ts";

assert.equal(
  notePathFromUrl("obsidian://open?vault=second-brain&file=Events%2FDev%20Review%20(Dec%204%202026)"),
  "Events/Dev Review (Dec 4 2026)",
);
assert.equal(notePathFromUrl("https://example.com"), null);
assert.equal(notePathFromUrl(undefined), null);

const reminders = parseReminders(
  JSON.stringify([
    { id: "c", name: "Tomato", list_name: "Groceries", due_date: null },
    { id: "b", name: "Compost", list_name: "Chores", due_date: "2026-12-08T20:00:00" },
    { id: "a", name: "Stretch", list_name: "Chores", due_date: "2026-12-04T08:00:00", recurring: true,
      url: "obsidian://open?vault=second-brain&file=Hip%20Routine" },
  ]),
);
assert.deepEqual(reminders.map((r) => r.id), ["a", "b", "c"]);
assert.equal(reminders[0].notePath, "Hip Routine");
assert.equal(reminders[0].recurring, true);
assert.deepEqual(parseReminders("not json"), []);
assert.deepEqual(parseReminders(""), []);

const now = new Date(2026, 11, 7, 12);
const [stretch, compost, tomato] = reminders;
assert.equal(isOverdue(stretch, now), true);
assert.equal(isOverdue(compost, now), false);
assert.equal(isOverdue(tomato, now), false);
assert.equal(dueOnDay(stretch, now, true), true);
assert.equal(dueOnDay(stretch, now, false), false);
assert.equal(dueOnDay(compost, new Date(2026, 11, 8), false), true);
assert.equal(dueOnDay(tomato, now, true), false);

assert.equal(dueLabel(compost, now), "Tomorrow 8pm");
assert.equal(dueLabel(stretch, now), "Dec 4 8am");
assert.equal(dueLabel(tomato, now), "");
const midnight = { ...compost, due: new Date(2026, 11, 7) };
assert.equal(dueLabel(midnight, now), "Today");
assert.equal(isOverdue(midnight, now), false);
assert.equal(dueLabel({ ...compost, due: new Date(2027, 0, 12, 9, 30) }, now), "Jan 12, 2027 9:30am");

console.log("reminder-list ok");
