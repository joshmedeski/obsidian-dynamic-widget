import { type Camera, type Object3D, Quaternion, type Raycaster, type Scene, Vector3, type WebGLRenderer, type XRTargetRaySpace } from "three";

const WALK_SPEED = 1.4;
const MAX_STEP_S = 0.1;
const LOOK_SPEED = 2;
const TURN_SPEED = 2;
const MAX_PITCH = 0.7;
const DEADZONE = 0.15;
const FLICK = 0.6;
const FLICK_RESET = 0.3;
const DRAG_THRESHOLD_M = 0.015;
const WALK_GAIN = 4;
const TURN_GAIN = 2;
const WALK_KEYS: Record<string, [number, number]> = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
};
const UP = new Vector3(0, 1, 0);

export interface Obstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface Bounds {
  x: number;
  zMin: number;
  zMax: number;
  solid?: Obstacle[];
  inside?: (x: number, z: number) => boolean;
}

type Point = { x: number; y: number; z: number };
type Stick = { x: number; y: number };

export interface Pad {
  move: Stick;
  look: Stick;
  select: boolean;
  back: boolean;
  flick: number;
}

export const startYaw = (eye: { x: number; z: number }, look: { x: number; z: number }) => Math.atan2(eye.x - look.x, eye.z - look.z);

export function lookAround(eye: Vector3, target: Vector3, stick: Stick, dt: number): void {
  if (!stick.x && !stick.y) return;
  const dir = target.clone().sub(eye);
  const r = dir.length();
  const yaw = Math.atan2(dir.x, dir.z) - stick.x * LOOK_SPEED * dt;
  const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.asin(dir.y / r) - stick.y * LOOK_SPEED * dt));
  target.set(eye.x + r * Math.cos(pitch) * Math.sin(yaw), eye.y + r * Math.sin(pitch), eye.z + r * Math.cos(pitch) * Math.cos(yaw));
}

export function walker(camera: Camera, target: Vector3, bounds: Bounds) {
  const blocked = (x: number, z: number) =>
    (bounds.solid?.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) ?? false) || (bounds.inside ? !bounds.inside(x, z) : false);
  const held = new Set<string>();
  const forward = new Vector3();
  const right = new Vector3();
  const move = new Vector3();
  let last = performance.now();
  const walk = {
    keydown(e: KeyboardEvent): void {
      if (e.metaKey || e.ctrlKey || e.altKey || !(e.code in WALK_KEYS)) return;
      e.preventDefault();
      held.add(e.code);
    },
    keyup(e: KeyboardEvent): void {
      held.delete(e.code);
    },
    release(): void {
      held.clear();
    },
    step(eye = camera.position, look = target, stick: Stick = { x: 0, y: 0 }): void {
      const now = performance.now();
      const dt = Math.min(MAX_STEP_S, (now - last) / 1000);
      last = now;
      let [ahead, side] = [-stick.y, stick.x];
      for (const code of held) {
        ahead += WALK_KEYS[code][0];
        side += WALK_KEYS[code][1];
      }
      forward.copy(look).sub(eye).setY(0).normalize();
      right.crossVectors(forward, UP);
      move.copy(forward).multiplyScalar(ahead).addScaledVector(right, side);
      const pace = Math.min(1, move.length());
      if (!pace) return;
      move.normalize().multiplyScalar(WALK_SPEED * pace * dt);
      const before = eye.clone();
      const x = Math.max(-bounds.x, Math.min(bounds.x, before.x + move.x));
      const z = Math.max(bounds.zMin, Math.min(bounds.zMax, before.z + move.z));
      if (!blocked(x, before.z)) eye.x = x;
      if (!blocked(eye.x, z)) eye.z = z;
      look.add(eye.clone().sub(before));
    },
    drive(pad: Pad, dt: number): void {
      walk.step(camera.position, target, pad.move);
      lookAround(camera.position, target, pad.look, dt);
    },
    stepRoot(root: Object3D, head: Camera, stick?: Stick): void {
      const world = head.getWorldPosition(new Vector3());
      const eye = root.worldToLocal(world.clone());
      const look = root.worldToLocal(world.add(head.getWorldDirection(new Vector3())));
      const before = eye.clone();
      walk.step(eye, look, stick);
      root.position.sub(eye.sub(before).applyQuaternion(root.quaternion));
    },
  };
  return walk;
}

export function gamepad() {
  const deadzone = (v = 0) => (Math.abs(v) < DEADZONE ? 0 : (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE));
  const stick = (g: Gamepad, i: number): Stick => ({ x: deadzone(g.axes[i]), y: deadzone(g.axes[i + 1]) });
  let was = new Set<string>();
  let armed = true;
  return (session?: XRSession | null): Pad => {
    const held = new Set<string>();
    let move: Stick = { x: 0, y: 0 };
    let look: Stick = { x: 0, y: 0 };
    const press = (name: string, g: Gamepad, ...buttons: number[]) => {
      if (buttons.some((b) => g.buttons[b]?.pressed)) held.add(name);
    };
    if (session) {
      for (const { handedness, gamepad: g } of session.inputSources) {
        if (!g) continue;
        const s = stick(g, g.axes.length >= 4 ? 2 : 0);
        if (handedness === "left") move = s;
        else look = s;
        if (handedness === "right") press("select", g, 4);
        press("back", g, 5);
      }
    } else {
      for (const g of navigator.getGamepads()) {
        if (g?.mapping !== "standard") continue;
        move = stick(g, 0);
        look = stick(g, 2);
        press("select", g, 0);
        press("back", g, 1);
        press("prev", g, 4, 14);
        press("next", g, 5, 15);
      }
    }
    const pressed = (name: string) => held.has(name) && !was.has(name);
    was = held;
    const lean = Math.abs(move.x) > Math.abs(move.y) ? move.x : move.y;
    let flick = pressed("next") ? 1 : pressed("prev") ? -1 : 0;
    if (armed && Math.abs(lean) > FLICK) {
      flick = Math.sign(lean);
      armed = false;
    } else if (Math.abs(lean) < FLICK_RESET) armed = true;
    return { move, look, select: pressed("select"), back: pressed("back"), flick };
  };
}

export interface Headset {
  renderer: WebGLRenderer;
  scene: Scene;
  root: Object3D;
  raycaster: Raycaster;
  start: { eye: Point; look: Point };
  walk: ReturnType<typeof walker>;
  browsing: () => boolean;
  tap: () => void;
  step: (delta: number) => void;
  back: () => void;
  open: () => void;
  flip: { axis: "x" | "y"; m: number };
  scroll?: { hit: () => boolean; by: (dy: number) => void };
}

export function headset(o: Headset): { update: (dt: number) => void } {
  const { renderer, root, raycaster } = o;
  const pad = gamepad();
  const head = () => renderer.xr.getCamera();
  let needsHome = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsHome = true;
  });
  renderer.xr.addEventListener("sessionend", () => {
    root.position.set(0, 0, 0);
    root.quaternion.identity();
  });
  const standAtEye = () => {
    const cam = head();
    const at = cam.getWorldPosition(new Vector3());
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new Quaternion())).setY(0).normalize();
    root.quaternion.setFromAxisAngle(UP, Math.atan2(-forward.x, -forward.z) - startYaw(o.start.eye, o.start.look));
    const spot = new Vector3(o.start.eye.x, 0, o.start.eye.z).applyQuaternion(root.quaternion);
    root.position.set(at.x - spot.x, 0, at.z - spot.z);
  };
  const aim = (ray: XRTargetRaySpace) => {
    const origin = ray.getWorldPosition(new Vector3());
    raycaster.set(origin, new Vector3(0, 0, -1).applyQuaternion(ray.getWorldQuaternion(new Quaternion())));
  };

  const hands = [0, 1].map((index) => {
    const ray = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    o.scene.add(ray, grip);
    const hand = { ray, grip, side: "none" as XRHandedness, pinching: false, gestured: false, scrolling: false };
    ray.addEventListener("connected", (e) => {
      hand.side = e.data?.handedness ?? "none";
    });
    ray.addEventListener("selectstart", () => {
      hand.pinching = true;
      hand.gestured = false;
      aim(ray);
      hand.scrolling = o.scroll?.hit() ?? false;
    });
    ray.addEventListener("selectend", () => {
      hand.pinching = false;
      hand.scrolling = false;
      if (hand.gestured) return;
      aim(ray);
      o.tap();
    });
    return hand;
  });

  const gesture = { count: 0, flipped: 0, lastY: 0, start: new Vector3(), head: new Vector3(), right: new Vector3(), position: new Vector3(), quaternion: new Quaternion() };
  const yawAround = (point: Vector3, center: Vector3) => Math.atan2(point.x - center.x, point.z - center.z);
  const midpoint = (active: typeof hands) => {
    const sum = new Vector3();
    for (const h of active) sum.add(h.grip.getWorldPosition(new Vector3()));
    return sum.divideScalar(active.length);
  };
  const turn = new Quaternion();
  const spin = (angle: number, center: Vector3) => {
    turn.setFromAxisAngle(UP, angle);
    root.quaternion.premultiply(turn);
    root.position.sub(center).applyQuaternion(turn).add(center);
  };
  const gestures = () => {
    const active = hands.filter((h) => h.pinching);
    if (active.length !== gesture.count) {
      gesture.count = active.length;
      if (!active.length) return;
      const cam = head();
      gesture.start.copy(midpoint(active));
      gesture.flipped = 0;
      gesture.lastY = gesture.start.y;
      cam.getWorldPosition(gesture.head);
      gesture.right.set(1, 0, 0).applyQuaternion(cam.getWorldQuaternion(new Quaternion())).setY(0).normalize();
      gesture.position.copy(root.position);
      gesture.quaternion.copy(root.quaternion);
      if (active.length > 1) for (const h of active) h.gestured = true;
    }
    if (!active.length) return;
    const now = midpoint(active);
    const delta = now.clone().sub(gesture.start).setY(0);
    if (active.length > 1) {
      root.position.copy(gesture.position).addScaledVector(delta, WALK_GAIN);
      return;
    }
    const [hand] = active;
    if (hand.scrolling) {
      if (!hand.gestured && Math.abs(gesture.start.y - now.y) < DRAG_THRESHOLD_M) return;
      hand.gestured = true;
      o.scroll?.by(now.y - gesture.lastY);
      gesture.lastY = now.y;
      return;
    }
    if (o.browsing()) {
      const along = o.flip.axis === "y" ? gesture.start.y - now.y : delta.dot(gesture.right);
      if (!hand.gestured && Math.abs(along) < DRAG_THRESHOLD_M) return;
      hand.gestured = true;
      const steps = Math.trunc(along / o.flip.m);
      if (steps !== gesture.flipped) {
        o.step(steps - gesture.flipped);
        gesture.flipped = steps;
      }
      return;
    }
    if (!hand.gestured && delta.length() < DRAG_THRESHOLD_M) return;
    hand.gestured = true;
    const yaw = (yawAround(now, gesture.head) - yawAround(gesture.start, gesture.head)) * TURN_GAIN;
    turn.setFromAxisAngle(UP, yaw);
    root.quaternion.copy(turn).multiply(gesture.quaternion);
    root.position.copy(gesture.position).sub(gesture.head).applyQuaternion(turn).add(gesture.head);
  };

  return {
    update(dt: number): void {
      if (!renderer.xr.isPresenting) return;
      if (needsHome) {
        needsHome = false;
        standAtEye();
      }
      const p = pad(renderer.xr.getSession());
      if (p.back) o.back();
      if (o.browsing()) {
        if (p.flick) o.step(p.flick);
        if (p.select) o.open();
      } else {
        const right = hands.find((h) => h.side === "right");
        if (p.select && right) {
          aim(right.ray);
          o.tap();
        }
        o.walk.stepRoot(root, head(), p.move);
        if (p.look.x) spin(p.look.x * TURN_SPEED * dt, head().getWorldPosition(new Vector3()));
      }
      gestures();
    },
  };
}
