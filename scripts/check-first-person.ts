import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { lookAround, walker } from "../src/first-person.ts";

const eye = new Vector3(0, 1.6, 0);
const target = new Vector3(0, 1.6, -0.01);
lookAround(eye, target, { x: 1, y: 0 }, 0.1);
assert.ok(target.x > 0, "right stick right turns right");
lookAround(eye, target, { x: 0, y: -1 }, 0.1);
assert.ok(target.y > eye.y, "right stick up looks up");
for (let i = 0; i < 100; i++) lookAround(eye, target, { x: 0, y: -1 }, 0.1);
assert.ok(Math.asin((target.y - eye.y) / target.distanceTo(eye)) <= 0.7 + 1e-9, "looking up is clamped");
assert.ok(Math.abs(target.distanceTo(eye) - 0.01) < 1e-9, "the target stays the same distance away");

const camera = new PerspectiveCamera();
camera.position.set(0, 1.6, 0);
const look = new Vector3(0, 1.6, -0.01);
const walk = walker(camera, look, { x: 5, zMin: -5, zMax: 5, solid: [{ x0: -1, x1: 1, z0: -0.3, z1: -0.2 }] });
const wait = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};
wait(30);
walk.step(camera.position, look, { x: 0, y: -1 });
assert.ok(camera.position.z < 0, "left stick up walks forward");
assert.ok(Math.abs(look.z - camera.position.z + 0.01) < 1e-9, "the view moves with you");
for (let i = 0; i < 40; i++) {
  wait(10);
  walk.step(camera.position, look, { x: 0, y: -1 });
}
assert.ok(camera.position.z > -0.2 && camera.position.z < -0.15, "walking stops at obstacles");
console.log("first-person ok");
