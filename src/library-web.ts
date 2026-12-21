import { Color, PCFSoftShadowMap, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { gamepad, headset, walker } from "./first-person";
import { BACKGROUND, type LibraryData, createLibrary } from "./library-scene";
import { connect } from "./web-shell";

const DRAG_THRESHOLD_PX = 4;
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

  renderer.xr.addEventListener("sessionstart", () => {
    store.browse(null);
    flight = null;
  });
  renderer.xr.addEventListener("sessionend", () => {
    store.browse(null);
    camera.position.copy(store.eye);
    controls.target.copy(store.look);
    controls.enabled = true;
  });

  const xr = headset({
    renderer,
    scene,
    root,
    raycaster,
    start: { eye: store.eye, look: store.look },
    walk,
    browsing: () => !!store.browsing,
    tap,
    step,
    back: leave,
    open: () => store.browsing && openNote(store.browsing.book.id),
    flip: { axis: "x", m: FLIP_M },
  });
  const pad = gamepad();
  const centre = new Vector2();

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(MAX_FRAME_S, (now - last) / 1000);
    last = now;
    store.update(dt);
    if (!renderer.xr.isPresenting) {
      const p = pad();
      if (p.back) leave();
      if (store.browsing) {
        if (p.flick) step(p.flick);
        if (p.select) openNote(store.browsing.book.id);
      } else if (p.select) {
        raycaster.setFromCamera(centre, camera);
        tap();
      }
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
      } else walk.drive(p, dt);
      controls.update();
    }
    xr.update(dt);
    renderer.render(scene, camera);
  });
}

void main();
