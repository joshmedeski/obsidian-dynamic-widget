import assert from "node:assert/strict";
import { formatShare, vaultBreakdown } from "../src/vault-breakdown.ts";

const notes = (folder: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${folder}${folder && "/"}${i}.md`);

const vault = vaultBreakdown([
  ...notes("Areas", 106),
  ...notes("Projects/Active/Deep", 950),
  ...notes("Resources", 1603),
  ...notes("Relationships", 429),
  ...notes("Days", 872),
  ...notes("Archives", 1107),
  ...notes("Events", 357),
  ...notes("Assets", 67),
  ...notes("Inbox", 25),
  ...notes("Brain", 7),
  ...notes("", 2),
]);

assert.equal(vault.total, 5525);
assert.deepEqual(
  vault.rows.map((row) => [row.label, row.count, row.share]),
  [
    ["Resources/", 1603, "29.0%"],
    ["Archives/", 1107, "20.0%"],
    ["Projects/", 950, "17.2%"],
    ["Days/", 872, "15.8%"],
    ["Relationships/", 429, "7.8%"],
    ["Events/", 357, "6.5%"],
    ["Areas/", 106, "1.9%"],
    ["Assets/", 67, "1.2%"],
    ["Inbox/", 25, "0.5%"],
    ["Brain/", 7, "0.1%"],
    ["Vault root", 2, "<0.1%"],
  ],
);
assert.deepEqual(
  vault.slices.map((slice) => [slice.name, slice.count]),
  [
    ["Projects", 950],
    ["Resources", 1603],
    ["Relationships", 429],
    ["Days", 872],
    ["Archives", 1107],
    ["Events", 357],
    ["Other", 207],
  ],
);
assert.equal(vault.slices[0].start, 0);
assert.equal(vault.slices[6].end, 1);
vault.slices.slice(1).forEach((slice, i) => assert.equal(slice.start, vault.slices[i].end));

const unknown = vaultBreakdown([...notes("Recipes", 3), ...notes("Days", 1)]);
assert.deepEqual(unknown.rows.map((row) => [row.folder, row.slice]), [["Recipes", "Other"], ["Days", "Days"]]);
assert.deepEqual(unknown.slices.map((slice) => [slice.name, slice.start, slice.end]), [["Days", 0, 0.25], ["Other", 0.25, 1]]);

assert.deepEqual(vaultBreakdown([]), { total: 0, rows: [], slices: [] });
assert.equal(formatShare(0, 0), "0.0%");

console.log("vault breakdown ok");
