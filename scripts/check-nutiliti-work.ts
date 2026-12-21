import assert from "node:assert/strict";
import { groupByStatus, parseWork } from "../src/nutiliti-work.ts";

const items = parseWork(
  JSON.stringify([
    {
      number: 11071,
      title: "Override next bill date",
      url: "https://github.com/Nutiliti/nutiliti/issues/11071",
      state: "OPEN",
      type: "issue",
      status: "Merged",
      priorityColor: "red",
      effortColor: "yellow",
      wtPath: "/w/11071",
      prUrl: "https://github.com/Nutiliti/nutiliti/pull/11299",
      prColor: "yellow",
    },
    {
      number: 10354,
      title: "Trim the session query",
      url: "https://github.com/Nutiliti/nutiliti/pull/10354",
      state: "OPEN",
      type: "pr",
      status: "Blocked",
      priorityColor: "",
      prUrl: "https://github.com/Nutiliti/nutiliti/pull/10354",
      prColor: "bogus",
    },
    { number: 9000, title: "Done", url: "https://x/9000", state: "CLOSED", type: "issue", status: "", priorityColor: "magenta" },
    { number: 9001, title: "Also merged", url: "https://x/9001", type: "issue", status: "Merged", effortColor: "green" },
    { title: "no number", url: "https://x" },
  ]),
);

assert.equal(items.length, 4);
assert.deepEqual(items[0], {
  number: 11071,
  title: "Override next bill date",
  url: "https://github.com/Nutiliti/nutiliti/issues/11071",
  type: "issue",
  open: true,
  status: "Merged",
  priority: "High",
  effort: "Medium",
  worktree: "/w/11071",
  prUrl: "https://github.com/Nutiliti/nutiliti/pull/11299",
  prHealth: "yellow",
});
assert.equal(items[1].type, "pr");
assert.equal(items[1].prHealth, "");
assert.equal(items[1].priority, "");
assert.equal(items[2].open, false);
assert.equal(items[2].status, "No Status");
assert.equal(items[2].priority, "Urgent");
assert.equal(items[3].effort, "Low");

assert.deepEqual(
  groupByStatus(items).map(([status, group]) => [status, group.map((i) => i.number)]),
  [
    ["Merged", [11071, 9001]],
    ["Blocked", [10354]],
    ["No Status", [9000]],
  ],
);

assert.deepEqual(parseWork("{}"), []);
