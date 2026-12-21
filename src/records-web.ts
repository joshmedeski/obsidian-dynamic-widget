import { Color, Object3D, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import {
  BACKGROUND,
  CAMERA_FAR,
  EYE,
  LOOK,
  type RecordRoomData,
  createRecordRoom,
} from "./record-room-scene";
import { gamepad, headset, walker } from "./first-person";
import { parseNote } from "./note-markdown";
import { type NotePanel, notePanel } from "./note-panel";
import { SLEEVE, WALK_BOUNDS, albumHeader } from "./record-room";
import { connect } from "./web-shell";

const DRAG_THRESHOLD_PX = 4;
const HOLD_DISTANCE_M = 0.45;
const HOLD_DROP_M = 0.15;
const FLIP_M = 0.03;
const FLIP_WHEEL = 60;
const FLY_EASE = 8;
const ARRIVED_M = 0.005;
const MAX_FRAME_S = 0.1;
const PANEL_W = 0.34;
const PANEL_H = SLEEVE * 1.3;
const PANEL_GAP = 0.015;
const PANEL_TURN = 0.35;
const VIEW_DISTANCE = 0.72;
const WHEEL_SCROLL_M = 0.0005;
const SCROLL_GAIN = 1.5;
const FLIP_KEYS: Record<string, number> = { KeyJ: -1, ArrowDown: -1, KeyK: 1, ArrowUp: 1 };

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

  const room = createRecordRoom(data, async (path, full) => {
    const response = await fetch(`${base}/cover?path=${encodeURIComponent(path)}${full ? "&full=1" : ""}`, { headers: auth });
    if (!response.ok) throw new Error(`Cover ${response.status}`);
    return response.arrayBuffer();
  }, undefined, { captions: false });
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
  controls.minPolarAngle = 0.5;
  controls.maxPolarAngle = 2.3;
  const walk = walker(camera, controls.target, WALK_BOUNDS);
  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  const raycaster = new Raycaster();
  const xrCamera = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  renderer.xr.addEventListener("sessionend", () => {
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
  let flight: { eye: Vector3; look: Vector3 } | null = null;
  let home: { eye: Vector3; look: Vector3 } | null = null;
  const fly = () => {
    if (!renderer.xr.isPresenting) flight = room.viewpoint((PANEL_GAP + PANEL_W * Math.cos(PANEL_TURN)) / 2, VIEW_DISTANCE);
  };
  interface Info {
    id: string;
    panel?: NotePanel;
    pivot: Object3D;
  }
  let info: Info | null = null;
  const showInfo = () => {
    const b = room.browsing;
    if (b?.album.id === info?.id) return;
    info?.pivot.removeFromParent();
    info?.panel?.dispose();
    info = null;
    if (!b) return;
    const pivot = new Object3D();
    pivot.position.set(SLEEVE / 2 + PANEL_GAP, 0, 0.002);
    pivot.rotation.y = -PANEL_TURN;
    b.mesh.add(pivot);
    const current: Info = { id: b.album.id, pivot };
    info = current;
    void fetch(`${base}/note?path=${encodeURIComponent(b.album.id)}`, { headers: auth })
      .then((response) => (response.ok ? response.text() : ""))
      .then((body) => {
        if (info !== current) return;
        const { title, meta } = albumHeader(b.album);
        current.panel = notePanel(title, meta, parseNote(body), PANEL_W, PANEL_H);
        current.panel.mesh.position.x = PANEL_W / 2;
        pivot.add(current.panel.mesh);
      });
  };
  const onPanel = () => !!info?.panel && raycaster.intersectObject(info.panel.mesh, false).length > 0;
  const browse = (bin: number | null, depth = 0) => {
    const wasOpen = room.browsing?.bin;
    if (bin === null) {
      if (!room.browsing) return;
      room.browse(null);
      flight = renderer.xr.isPresenting ? null : home;
      controls.enabled = !flight;
    } else {
      if (!room.browsing) home = flight ?? { eye: camera.position.clone(), look: controls.target.clone() };
      walk.release();
      room.browse(bin, depth);
      controls.enabled = false;
      fly();
    }
    if (room.browsing?.bin !== wasOpen) holdInFront();
    showInfo();
  };
  const flip = (delta: number) => {
    const bin = room.browsing?.bin;
    room.step(delta);
    fly();
    if (room.browsing?.bin !== bin) holdInFront();
    showInfo();
  };

  window.addEventListener("keydown", (e) => {
    const b = room.browsing;
    if (!b) return walk.keydown(e);
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code in FLIP_KEYS) flip(FLIP_KEYS[e.code]);
    else if (e.key === "Escape") browse(null);
    else if (e.key === "Enter") openNote(b.album.id);
    else return;
    e.preventDefault();
  });
  window.addEventListener("keyup", (e) => walk.keyup(e));
  window.addEventListener("blur", () => walk.release());

  const tap = () => {
    if (onPanel()) return;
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
  let wheel = 0;
  renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      if (!room.browsing) return;
      e.preventDefault();
      pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      if (onPanel()) return info?.panel?.scroll(e.deltaY * WHEEL_SCROLL_M);
      wheel += e.deltaY;
      while (Math.abs(wheel) >= FLIP_WHEEL) {
        flip(Math.sign(wheel));
        wheel -= Math.sign(wheel) * FLIP_WHEEL;
      }
    },
    { passive: false },
  );

  const xr = headset({
    renderer,
    scene,
    root,
    raycaster,
    start: { eye: EYE, look: LOOK },
    walk,
    browsing: () => !!room.browsing,
    tap,
    step: flip,
    back: () => browse(null),
    open: () => room.browsing && openNote(room.browsing.album.id),
    flip: { axis: "y", m: FLIP_M },
    scroll: { hit: onPanel, by: (dy) => info?.panel?.scroll(dy * SCROLL_GAIN) },
  });
  const pad = gamepad();
  const centre = new Vector2();
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(MAX_FRAME_S, (now - last) / 1000);
    last = now;
    room.update(dt);
    if (!renderer.xr.isPresenting) {
      const p = pad();
      if (p.back) browse(null);
      if (room.browsing) {
        if (p.flick) flip(p.flick);
        if (p.select) openNote(room.browsing.album.id);
      } else if (p.select) {
        raycaster.setFromCamera(centre, camera);
        tap();
      }
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (!room.browsing && camera.position.distanceTo(flight.eye) < ARRIVED_M) {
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
