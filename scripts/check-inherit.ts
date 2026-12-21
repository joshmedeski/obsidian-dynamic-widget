import assert from "node:assert/strict";
import { inherited } from "../src/inherit.ts";

const icons: Record<string, string> = { Relationships: "🫶", Life: "🏠", Coffee: "☕" };
const parents: Record<string, string[]> = {
  Person: ["Friends"],
  Friends: ["Relationships"],
  Relationships: ["Life"],
  Coffee: ["Life"],
  Mixed: ["Orphan", "Coffee"],
  LoopA: ["LoopB"],
  LoopB: ["LoopA"],
};
const iconFor = (name: string) =>
  inherited(name, (n) => icons[n], (n) => parents[n] ?? []);

assert.equal(iconFor("Coffee"), "☕");
assert.equal(iconFor("Friends"), "🫶");
assert.equal(iconFor("Person"), "🫶");
assert.equal(iconFor("Mixed"), "☕");
assert.equal(iconFor("Orphan"), undefined);
assert.equal(iconFor("LoopA"), undefined);

console.log("inherit: ok");
