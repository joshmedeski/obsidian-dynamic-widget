import { Color, PCFSoftShadowMap, PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { BACKGROUND, type CityData, createCityScene } from "./area-city-scene";
import { connect } from "./web-shell";

const FOV = 50;
const DRAG_THRESHOLD_PX = 4;
const DRAG_THRESHOLD_M = 0.015;
const FLY_EASE = 5;
const ARRIVED = 0.01;
const MAX_FRAME_S = 0.1;
const GROUND_CLEARANCE = 0.08;
const TABLE_M = 1.4;
const TABLE_DISTANCE_M = 0.9;
const TABLE_DROP_M = 0.5;
const TURN_GAIN = 2;

async function main(): Promise<void> {
  const connection = await connect<CityData>();
  if (!connection) return;
  const { data, openNote } = connection;

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local-floor");
  document.body.appendChild(renderer.domElement);
  document.body.appendChild(VRButton.createButton(renderer));

  const city = createCityScene(data);
  const { root } = city;
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.fog = city.fog;
  scene.add(root);

  const camera = new PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.05, city.far);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI / 2 - GROUND_CLEARANCE;
  controls.minDistance = 2;
  controls.maxDistance = city.city.radius * 6;
  let flight: { eye: Vector3; look: Vector3 } | null = null;
  const fly = (pose: ReturnType<typeof city.focus>) => {
    flight = { eye: city.poseCamera(pose), look: pose.target };
  };
  const goHome = () => {
    const pose = city.home(FOV, camera.aspect);
    camera.position.copy(city.poseCamera(pose));
    controls.target.copy(pose.target);
  };
  goHome();
  controls.addEventListener("start", () => {
    flight = null;
  });
  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "h" || e.key === "H") {
      select(null);
      fly(city.home(FOV, camera.aspect));
    }
  });

  let selected: number | null = null;
  const select = (lot: number | null) => {
    selected = lot;
    city.highlight(lot);
    city.showCaption(lot);
  };
  const raycaster = new Raycaster();
  const tap = () => {
    const hit = city.pick(raycaster);
    if (!hit) return select(null);
    if ("label" in hit) {
      select(null);
      if (!renderer.xr.isPresenting) fly(city.focus(hit.label));
      return;
    }
    if (selected === hit.lot) return openNote(city.pathOf(hit.lot));
    select(hit.lot);
  };

  const pointer = new Vector2();
  let down: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener("pointerup", (e) => {
    const moved = !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_THRESHOLD_PX;
    down = null;
    if (moved) return;
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    tap();
  });

  const up = new Vector3(0, 1, 0);
  const xrCamera = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  const tableScale = TABLE_M / (city.city.radius * 2);
  const setTable = () => {
    const cam = xrCamera();
    const head = cam.getWorldPosition(new Vector3());
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new Quaternion())).setY(0).normalize();
    root.position.copy(head).addScaledVector(forward, TABLE_DISTANCE_M + TABLE_M / 2);
    root.position.y = head.y - TABLE_DROP_M;
    root.quaternion.setFromAxisAngle(up, Math.atan2(forward.x, forward.z));
    root.scale.setScalar(tableScale);
  };
  let needsTable = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsTable = true;
    select(null);
    flight = null;
  });
  renderer.xr.addEventListener("sessionend", () => {
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.scale.setScalar(1);
    select(null);
    goHome();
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

  const gesture = { count: 0, start: new Vector3(), spread: 1, position: new Vector3(), quaternion: new Quaternion(), scale: 1 };
  const yawAround = (p: Vector3) => Math.atan2(p.x - gesture.position.x, p.z - gesture.position.z);
  const at = (h: (typeof hands)[number]) => h.grip.getWorldPosition(new Vector3());
  const turn = new Quaternion();
  const move = () => {
    const active = hands.filter((h) => h.pinching);
    if (active.length !== gesture.count) {
      gesture.count = active.length;
      if (!active.length) return;
      gesture.start.copy(active.length > 1 ? at(active[0]).add(at(active[1])).multiplyScalar(0.5) : at(active[0]));
      gesture.spread = active.length > 1 ? at(active[0]).distanceTo(at(active[1])) : 1;
      gesture.position.copy(root.position);
      gesture.quaternion.copy(root.quaternion);
      gesture.scale = root.scale.x;
      if (active.length > 1) for (const h of active) h.gestured = true;
    }
    if (!active.length) return;
    if (active.length === 1) {
      const [hand] = active;
      const now = at(hand);
      if (!hand.gestured && now.distanceTo(gesture.start) < DRAG_THRESHOLD_M) return;
      hand.gestured = true;
      turn.setFromAxisAngle(up, (yawAround(now) - yawAround(gesture.start)) * TURN_GAIN);
      root.quaternion.copy(turn).multiply(gesture.quaternion);
      return;
    }
    const mid = at(active[0]).add(at(active[1])).multiplyScalar(0.5);
    root.scale.setScalar(gesture.scale * (at(active[0]).distanceTo(at(active[1])) / gesture.spread));
    root.position.copy(gesture.position).add(mid.sub(gesture.start));
  };

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(MAX_FRAME_S, (now - last) / 1000);
    last = now;
    if (needsTable && renderer.xr.isPresenting) {
      needsTable = false;
      setTable();
    }
    if (!renderer.xr.isPresenting) {
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (camera.position.distanceTo(flight.eye) < ARRIVED) flight = null;
      }
      controls.update();
    }
    move();
    city.update(xrCamera());
    renderer.render(scene, camera);
  });
}

void main();
