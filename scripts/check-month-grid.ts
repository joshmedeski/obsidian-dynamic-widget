import assert from "node:assert/strict";
import { eventsOnDay, monthGrid } from "../src/month-grid.ts";

const nov = monthGrid(2026, 10);
assert.equal(nov.length, 35);
assert.equal(nov[0].getDay(), 0);
assert.equal(nov[0].getDate(), 1);
assert.equal(nov[34].getDate(), 5);

const feb2026 = monthGrid(2026, 1);
assert.equal(feb2026.length, 28);

const aug2026 = monthGrid(2026, 7);
assert.equal(aug2026.length, 42);
assert.equal(aug2026[0].getMonth(), 6);

const d = (day: number, h = 0) => new Date(2026, 10, day, h);
const meeting = { startDate: d(17, 9), endDate: d(17, 10) };
const trip = { startDate: d(18), endDate: d(21) };
const allDayEndingAtMidnight = { startDate: d(22), endDate: d(23) };
const events = [meeting, trip, allDayEndingAtMidnight];

assert.deepEqual(eventsOnDay(events, d(17)), [meeting]);
assert.deepEqual(eventsOnDay(events, d(18)), [trip]);
assert.deepEqual(eventsOnDay(events, d(20)), [trip]);
assert.deepEqual(eventsOnDay(events, d(21)), []);
assert.deepEqual(eventsOnDay(events, d(22)), [allDayEndingAtMidnight]);
assert.deepEqual(eventsOnDay(events, d(23)), []);

console.log("month grid ok");
