import { Color, PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import {
  BACKGROUND,
  CAMERA_FAR,
  EYE,
  LOOK,
  type RecordRoomData,
  createRecordRoom,
  walker,
} from "./record-room-scene";
import { connect } from "./web-shell";

const DRAG_THRESHOLD_M = 0.015;
const DRAG_THRESHOLD_PX = 4;
const WALK_GAIN = 4;
const TURN_GAIN = 2;
const HOLD_DISTANCE_M = 0.45;
const HOLD_DROP_M = 0.15;
const FLIP_M = 0.03;

async function main(): Promise<void> {
  const connection = await connect<RecordRoomData>();
  if (!connection) return;
  const { data, auth, base, openNote } = connection;

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local-floor");
  document.body.appendChild(renderer.domElement);
  document.body.appendChild(VRButton.createButton(renderer));

  const room = createRecordRoom(data, async (path) => {
    const response = await fetch(`${base}/cover?path=${encodeURIComponent(path)}`, { headers: auth });
    if (!response.ok) throw new Error(`Cover ${response.status}`);
    return response.arrayBuffer();
  });
  const { root } = room;
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(root);

  const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, CAMERA_FAR);
  camera.position.set(EYE.x, EYE.y, EYE.z);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(LOOK.x, LOOK.y, LOOK.z);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.rotateSpeed = -0.4;
  const walkKeys = walker(camera, controls.target);
  window.addEventListener("keydown", (e) => walkKeys.keydown(e));
  window.addEventListener("keyup", (e) => walkKeys.keyup(e));
  window.addEventListener("blur", () => walkKeys.release());
  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  const head = new Vector3();
  const forward = new Vector3(0, 0, -1);
  const up = new Vector3(0, 1, 0);
  const xrCamera = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  const standAtEye = () => {
    const cam = xrCamera();
    cam.getWorldPosition(head);
    forward.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new Quaternion()));
    forward.y = 0;
    forward.normalize();
    root.quaternion.setFromAxisAngle(up, Math.atan2(-forward.x, -forward.z));
    const spot = new Vector3(EYE.x, 0, EYE.z).applyQuaternion(root.quaternion);
    root.position.set(head.x - spot.x, 0, head.z - spot.z);
  };
  let needsHome = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsHome = true;
  });
  renderer.xr.addEventListener("sessionend", () => {
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    browse(null);
  });

  const holdInFront = () => {
    const b = room.browsing;
    if (!b || !renderer.xr.isPresenting) return room.hold(null);
    const eye = root.worldToLocal(xrCamera().getWorldPosition(new Vector3()));
    const toward = b.mesh.position.clone().sub(eye).setY(0).normalize();
    const point = eye.clone().addScaledVector(toward, HOLD_DISTANCE_M);
    point.y -= HOLD_DROP_M;
    room.hold({ point, eye });
  };
  const browse = (bin: number | null, depth = 0) => {
    const wasOpen = room.browsing?.bin;
    room.browse(bin, depth);
    if (room.browsing?.bin !== wasOpen) holdInFront();
  };
  const flip = (delta: number) => {
    const bin = room.browsing?.bin;
    room.step(delta);
    if (room.browsing?.bin !== bin) holdInFront();
  };

  const raycaster = new Raycaster();
  const tap = () => {
    const hit = room.pick(raycaster);
    const b = room.browsing;
    if (b && hit?.album === b.album) return openNote(hit.album.id);
    browse(hit ? hit.bin : null, hit?.depth);
  };

  const pointer = new Vector2();
  let down: { x: number; y: number } | null = null;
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

  const hands = [0, 1].map((index) => {
    const ray = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    scene.add(ray, grip);
    const hand = {
      ray,
      grip,
      pinching: false,
      gestured: false,
    };
    const aim = () => {
      const origin = ray.getWorldPosition(new Vector3());
      const direction = new Vector3(0, 0, -1).applyQuaternion(ray.getWorldQuaternion(new Quaternion()));
      raycaster.set(origin, direction);
    };
    ray.addEventListener("selectstart", () => {
      hand.pinching = true;
      hand.gestured = false;
    });
    ray.addEventListener("selectend", () => {
      hand.pinching = false;
      if (hand.gestured) return;
      aim();
      tap();
    });
    return hand;
  });
  const gesture = { count: 0, flipped: 0, start: new Vector3(), head: new Vector3(), position: new Vector3(), quaternion: new Quaternion() };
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
      gesture.start.copy(midpoint(active));
      gesture.flipped = 0;
      xrCamera().getWorldPosition(gesture.head);
      gesture.position.copy(root.position);
      gesture.quaternion.copy(root.quaternion);
      if (active.length > 1) for (const h of active) h.gestured = true;
    }
    if (!active.length) return;
    const now = midpoint(active);
    const delta = now.clone().sub(gesture.start).setY(0);
    if (active.length === 1 && room.browsing) {
      const [hand] = active;
      const steps = Math.trunc((gesture.start.y - now.y) / FLIP_M);
      if (!hand.gestured && Math.abs(gesture.start.y - now.y) < DRAG_THRESHOLD_M) return;
      hand.gestured = true;
      if (steps !== gesture.flipped) {
        flip(steps - gesture.flipped);
        gesture.flipped = steps;
      }
      return;
    }
    if (active.length === 1) {
      const [hand] = active;
      if (!hand.gestured && delta.length() < DRAG_THRESHOLD_M) return;
      hand.gestured = true;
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
    room.update(Math.min(0.1, (now - last) / 1000));
    last = now;
    if (needsHome && renderer.xr.isPresenting) {
      needsHome = false;
      standAtEye();
    }
    if (!renderer.xr.isPresenting) {
      walkKeys.step();
      controls.update();
    }
    move();
    renderer.render(scene, camera);
  });
}

void main();
