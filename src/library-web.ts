import { Color, PCFSoftShadowMap, PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { walker, startYaw } from "./record-room-scene";
import { BACKGROUND, type LibraryData, createLibrary } from "./library-scene";
import { connect } from "./web-shell";

const DRAG_THRESHOLD_M = 0.015;
const DRAG_THRESHOLD_PX = 4;
const WALK_GAIN = 4;
const TURN_GAIN = 2;
const FLIP_M = 0.04;
const STEP_WHEEL = 60;
const FLY_EASE = 8;
const ARRIVED_M = 0.005;
const MAX_FRAME_S = 0.1;
const STEP_KEYS: Record<string, number> = { KeyL: 1, ArrowRight: 1, KeyJ: 1, KeyH: -1, ArrowLeft: -1, KeyK: -1 };

async function main(): Promise<void> {
  const connection = await connect<LibraryData>();
  if (!connection) return;
  const { data, auth, base, openNote } = connection;

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local-floor");
  document.body.appendChild(renderer.domElement);
  document.body.appendChild(VRButton.createButton(renderer));

  const store = createLibrary(data, async (path, full) => {
    const response = await fetch(`${base}/cover?path=${encodeURIComponent(path)}${full ? "&full=1" : ""}`, { headers: auth });
    if (!response.ok) throw new Error(`Cover ${response.status}`);
    return response.arrayBuffer();
  });
  const { root } = store;
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(root);

  const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, store.far);
  camera.position.copy(store.eye);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(store.look);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.rotateSpeed = -0.4;
  controls.minPolarAngle = 0.5;
  controls.maxPolarAngle = 2.3;
  const walk = walker(camera, controls.target, store.walk);
  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  let flight: { eye: Vector3; look: Vector3 } | null = null;
  let home: { eye: Vector3; look: Vector3 } | null = null;
  const fly = () => {
    if (!renderer.xr.isPresenting) flight = store.viewpoint();
  };
  const enter = (index: number) => {
    if (!store.browsing) home = flight ?? { eye: camera.position.clone(), look: controls.target.clone() };
    walk.release();
    store.browse(index);
    controls.enabled = false;
    fly();
  };
  const step = (delta: number) => {
    store.step(delta);
    fly();
  };
  const leave = () => {
    if (!store.browsing) return;
    store.browse(null);
    flight = renderer.xr.isPresenting ? null : home;
    controls.enabled = !flight;
  };

  window.addEventListener("keydown", (e) => {
    const b = store.browsing;
    if (!b) return walk.keydown(e);
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code in STEP_KEYS) step(STEP_KEYS[e.code]);
    else if (e.key === "Escape") leave();
    else if (e.key === "Enter") openNote(b.book.id);
    else return;
    e.preventDefault();
  });
  window.addEventListener("keyup", (e) => walk.keyup(e));
  window.addEventListener("blur", () => walk.release());

  const raycaster = new Raycaster();
  const tap = () => {
    const hit = store.pick(raycaster);
    if (!hit) return leave();
    if (store.browsing?.index === hit.index) return openNote(hit.book.id);
    enter(hit.index);
  };

  const pointer = new Vector2();
  let down: { x: number; y: number } | null = null;
  let wheel = 0;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_THRESHOLD_PX) return;
    down = null;
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    tap();
  });
  renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      if (!store.browsing) return;
      e.preventDefault();
      wheel += e.deltaY + e.deltaX;
      while (Math.abs(wheel) >= STEP_WHEEL) {
        step(Math.sign(wheel));
        wheel -= Math.sign(wheel) * STEP_WHEEL;
      }
    },
    { passive: false },
  );

  const head = new Vector3();
  const up = new Vector3(0, 1, 0);
  const xrCamera = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  const standAtEye = () => {
    const cam = xrCamera();
    cam.getWorldPosition(head);
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new Quaternion())).setY(0).normalize();
    root.quaternion.setFromAxisAngle(up, Math.atan2(-forward.x, -forward.z) - startYaw(store.eye, store.look));
    const spot = new Vector3(store.eye.x, 0, store.eye.z).applyQuaternion(root.quaternion);
    root.position.set(head.x - spot.x, 0, head.z - spot.z);
  };
  let needsHome = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsHome = true;
    store.browse(null);
    flight = null;
  });
  renderer.xr.addEventListener("sessionend", () => {
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    store.browse(null);
    camera.position.copy(store.eye);
    controls.target.copy(store.look);
    controls.enabled = true;
  });

  const hands = [0, 1].map((index) => {
    const ray = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    scene.add(ray, grip);
    const hand = { ray, grip, pinching: false, gestured: false };
    ray.addEventListener("selectstart", () => {
      hand.pinching = true;
      hand.gestured = false;
    });
    ray.addEventListener("selectend", () => {
      hand.pinching = false;
      if (hand.gestured) return;
      const origin = ray.getWorldPosition(new Vector3());
      const direction = new Vector3(0, 0, -1).applyQuaternion(ray.getWorldQuaternion(new Quaternion()));
      raycaster.set(origin, direction);
      tap();
    });
    return hand;
  });
  const gesture = {
    count: 0,
    flipped: 0,
    start: new Vector3(),
    head: new Vector3(),
    right: new Vector3(),
    position: new Vector3(),
    quaternion: new Quaternion(),
  };
  const yawAround = (point: Vector3, center: Vector3) => Math.atan2(point.x - center.x, point.z - center.z);
  const midpoint = (active: typeof hands) => {
    const sum = new Vector3();
    for (const h of active) sum.add(h.grip.getWorldPosition(new Vector3()));
    return sum.divideScalar(active.length);
  };
  const turn = new Quaternion();
  const move = () => {
    const active = hands.filter((h) => h.pinching);
    if (active.length !== gesture.count) {
      gesture.count = active.length;
      if (!active.length) return;
      const cam = xrCamera();
      gesture.start.copy(midpoint(active));
      gesture.flipped = 0;
      cam.getWorldPosition(gesture.head);
      gesture.right.set(1, 0, 0).applyQuaternion(cam.getWorldQuaternion(new Quaternion())).setY(0).normalize();
      gesture.position.copy(root.position);
      gesture.quaternion.copy(root.quaternion);
      if (active.length > 1) for (const h of active) h.gestured = true;
    }
    if (!active.length) return;
    const now = midpoint(active);
    const delta = now.clone().sub(gesture.start).setY(0);
    if (active.length === 1) {
      const [hand] = active;
      if (!hand.gestured && delta.length() < DRAG_THRESHOLD_M) return;
      hand.gestured = true;
      if (store.browsing) {
        const steps = Math.trunc(delta.dot(gesture.right) / FLIP_M);
        if (steps !== gesture.flipped) {
          step(steps - gesture.flipped);
          gesture.flipped = steps;
        }
        return;
      }
      const yaw = (yawAround(now, gesture.head) - yawAround(gesture.start, gesture.head)) * TURN_GAIN;
      turn.setFromAxisAngle(up, yaw);
      root.quaternion.copy(turn).multiply(gesture.quaternion);
      root.position.copy(gesture.position).sub(gesture.head).applyQuaternion(turn).add(gesture.head);
      return;
    }
    root.position.copy(gesture.position).addScaledVector(delta, WALK_GAIN);
  };

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(MAX_FRAME_S, (now - last) / 1000);
    last = now;
    store.update(dt);
    if (needsHome && renderer.xr.isPresenting) {
      needsHome = false;
      standAtEye();
    }
    if (!renderer.xr.isPresenting) {
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (!store.browsing && camera.position.distanceTo(flight.eye) < ARRIVED_M) {
          camera.position.copy(flight.eye);
          controls.target.copy(flight.look);
          flight = null;
          controls.enabled = true;
        }
      } else walk.step();
      controls.update();
    } else if (!store.browsing) walk.stepRoot(root, renderer.xr.getCamera());
    move();
    renderer.render(scene, camera);
  });
}

void main();
