import {
  CanvasTexture,
  type Group,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import type { Cluster } from "./area-galaxy";
import {
  BACKGROUND,
  FLY_SECONDS,
  type GalaxyData,
  NORTH_STAR_COLOR,
  SKY_DISTANCE,
  WORLD_PER_SIZE,
  createGalaxyScene,
  ease,
} from "./area-galaxy-scene";

const KEY_STORAGE = "area-galaxy-api-key";
const HOME_DISTANCE_M = 1.1;
const HOME_DROP_M = 0.15;
const HOME_RADIUS_M = 0.5;
const INSIDE_CORE_M = 1.5;
const FOCUS_EXTENT_M = 0.35;
const MIN_RADIUS_M = 0.1;
const MAX_RADIUS_M = 30;
const SKY_M = 60;
const LABEL_ANGLE = 0.022;
const LABEL_ANGLE_TOP = 0.03;
const LABEL_FADE_NEAR = -0.2;
const LABEL_FADE_FAR = 0.6;
const LABEL_MIN_M = 0.08;
const LABEL_EASE = 0.2;
const LABEL_PX = 64;
const PICK_ANGLE = 0.02;
const SPIN = 0.03;
const DRAG_RADIANS_PER_M = 5;
const DRAG_THRESHOLD_M = 0.015;

function apiKey(): string | null {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("key");
  if (fromHash) {
    localStorage.setItem(KEY_STORAGE, fromHash);
    history.replaceState(null, "", location.pathname);
  }
  return localStorage.getItem(KEY_STORAGE);
}

function askForKey(message: string): void {
  const form = document.createElement("form");
  form.innerHTML = `<p></p><input type="password" placeholder="Local REST API key" autocomplete="off"><button>Open</button>`;
  (form.querySelector("p") as HTMLElement).textContent = message;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    localStorage.setItem(KEY_STORAGE, (form.querySelector("input") as HTMLInputElement).value.trim());
    location.reload();
  });
  document.body.appendChild(form);
}

function textSprite(lines: { text: string; color: string; weight: number }[]): Sprite {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const font = (weight: number) => `${weight} ${LABEL_PX * 0.75}px system-ui, sans-serif`;
  const width = Math.max(
    ...lines.map((l) => {
      ctx.font = font(l.weight);
      return ctx.measureText(l.text).width;
    }),
  );
  canvas.width = Math.ceil(width + LABEL_PX * 0.5);
  canvas.height = LABEL_PX * lines.length;
  lines.forEach((l, i) => {
    ctx.font = font(l.weight);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = 8;
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, canvas.width / 2, LABEL_PX * (i + 0.5));
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(
    new SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }),
  );
  sprite.userData.aspect = canvas.width / canvas.height;
  sprite.userData.lines = lines.length;
  sprite.renderOrder = 10;
  return sprite;
}

async function main(): Promise<void> {
  const key = apiKey();
  if (!key) return askForKey("Paste the Local REST API key from Obsidian's settings.");
  const auth = { Authorization: `Bearer ${key}` };
  const response = await fetch(`${location.pathname.replace(/\/$/, "")}/data`, { headers: auth });
  if (response.status === 401 || response.status === 403) {
    localStorage.removeItem(KEY_STORAGE);
    return askForKey("That key was rejected. Paste the current one.");
  }
  const data = (await response.json()) as GalaxyData;
  const openNote = (path: string) =>
    void fetch(`/open/${encodeURI(path)}?newLeaf=true`, { method: "POST", headers: auth });

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(BACKGROUND);
  renderer.xr.enabled = true;
  document.body.appendChild(renderer.domElement);
  document.body.appendChild(VRButton.createButton(renderer));

  const galaxyScene = createGalaxyScene(data, renderer.getPixelRatio());
  const { galaxy, uniforms, sky, root, north } = galaxyScene;
  const homeScale = HOME_RADIUS_M / galaxy.radius;

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, SKY_M * 2);
  scene.add(sky, root);
  sky.scale.setScalar(SKY_M / (galaxy.radius * SKY_DISTANCE));

  const home = { position: new Vector3(0, 0, -HOME_DISTANCE_M * 1.6), quaternion: new Quaternion() };
  const placeHome = (g: Group) => {
    g.position.copy(home.position);
    g.quaternion.copy(home.quaternion);
    g.scale.setScalar(homeScale);
  };
  placeHome(root);

  const head = new Vector3();
  const xrCamera = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  let needsHome = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsHome = true;
  });
  const homeInFrontOfHead = () => {
    const cam = xrCamera();
    cam.getWorldPosition(head);
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new Quaternion()));
    forward.y = 0;
    forward.normalize();
    home.position.copy(head).addScaledVector(forward, HOME_DISTANCE_M);
    home.position.y -= HOME_DROP_M;
    home.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-forward.x, -forward.z));
    placeHome(root);
    pivot.copy(home.position);
  };

  interface Pose {
    position: Vector3;
    quaternion: Quaternion;
    scale: number;
  }
  let flight: { start: number; from: Pose; to: Pose } | null = null;
  const pose = (): Pose => ({ position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.x });
  const flyToPose = (to: Pose) => {
    flight = { start: performance.now(), from: pose(), to };
  };
  const pivot = home.position.clone();
  let inside = false;
  const leaveInside = () => {
    inside = false;
    galaxyScene.hideNorth(false);
  };
  const enterInside = () => {
    galaxyScene.focus(null);
    select(null);
    inside = true;
    galaxyScene.hideNorth(true);
    pivot.copy(head);
    const scale = INSIDE_CORE_M / (galaxy.core || galaxy.radius * 0.1);
    flyToPose({ position: head.clone(), quaternion: root.quaternion.clone(), scale });
  };
  const goHome = () => {
    leaveInside();
    pivot.copy(home.position);
    galaxyScene.focus(null);
    flyToPose({ position: home.position.clone(), quaternion: home.quaternion.clone(), scale: homeScale });
  };
  const flyTo = (cluster: Cluster) => {
    leaveInside();
    pivot.copy(home.position);
    galaxyScene.focus(cluster);
    const scale = FOCUS_EXTENT_M / cluster.extent;
    const offset = new Vector3(cluster.x, cluster.y, cluster.z).applyQuaternion(root.quaternion).multiplyScalar(scale);
    flyToPose({ position: home.position.clone().sub(offset), quaternion: root.quaternion.clone(), scale });
  };
  const back = () => {
    if (inside) return goHome();
    if (galaxyScene.leaveIsolation()) return;
    const parent = galaxyScene.backTarget();
    if (galaxyScene.focused && parent) flyTo(parent);
    else goHome();
  };

  const labelEntries = [
    ...(north
      ? [
          {
            sprite: textSprite([{ text: "North Star", color: NORTH_STAR_COLOR, weight: 600 }]),
            anchor: () => ({ x: 0, y: 0, z: 0 }),
            show: galaxyScene.northShown,
            angle: LABEL_ANGLE,
            drop: 1,
            cluster: null as Cluster | null,
          },
        ]
      : []),
    ...galaxyScene.labelClusters.map((cluster) => ({
      sprite: textSprite([
        {
          text: cluster.depth === 0 ? cluster.name.toUpperCase() : cluster.name,
          color: galaxyScene.colorOf(cluster.name),
          weight: cluster.depth === 0 ? 600 : 400,
        },
      ]),
      anchor: () => galaxyScene.anchor(cluster),
      show: () => galaxyScene.labelShown(cluster),
      angle: cluster.depth === 0 ? LABEL_ANGLE_TOP : LABEL_ANGLE,
      drop: 0,
      cluster: cluster as Cluster | null,
    })),
  ];
  for (const e of labelEntries) scene.add(e.sprite);

  let selected: number | null = null;
  let card: Sprite | null = null;
  const select = (i: number | null) => {
    selected = i;
    galaxyScene.highlight(i);
    if (card) {
      scene.remove(card);
      card.material.map?.dispose();
      card.material.dispose();
      card = null;
    }
    if (i === null) return;
    const { title, meta } = galaxyScene.describe(i);
    card = textSprite([
      { text: title, color: "#e6e8ef", weight: 600 },
      ...(meta ? [{ text: meta, color: "#9aa0b0", weight: 400 }] : []),
    ]);
    card.material.opacity = 1;
    scene.add(card);
  };

  const world = new Vector3();
  const sizeSprite = (sprite: Sprite, at: Vector3, angle: number, lines = 1) => {
    const h = angle * at.distanceTo(head) * lines;
    sprite.scale.set(h * (sprite.userData.aspect as number), h, 1);
  };
  const placeLabels = () => {
    root.getWorldPosition(world);
    const centre = world.distanceTo(head);
    const radius = galaxy.radius * root.scale.x;
    for (const e of labelEntries) {
      const a = e.anchor();
      e.sprite.position.copy(root.localToWorld(world.set(a.x, a.y, a.z)));
      const d = e.sprite.position.distanceTo(head);
      sizeSprite(e.sprite, e.sprite.position, e.angle);
      e.sprite.position.y -= e.drop * e.sprite.scale.y;
      const depth = (d - centre) / radius;
      const fade = Math.min(1, Math.max(0, (LABEL_FADE_FAR - depth) / (LABEL_FADE_FAR - LABEL_FADE_NEAR)));
      const target = e.show() && d > LABEL_MIN_M ? fade : 0;
      e.sprite.material.opacity += (target - e.sprite.material.opacity) * LABEL_EASE;
      e.sprite.visible = e.sprite.material.opacity > 0.02;
    }
    if (card && selected !== null) {
      const p = galaxyScene.placed(galaxy.stars[selected]);
      card.position.copy(root.localToWorld(world.set(p.x, p.y, p.z)));
      sizeSprite(card, card.position, LABEL_ANGLE, card.userData.lines as number);
      card.position.y += card.scale.y * 0.75;
    }
  };

  const raycaster = new Raycaster();
  const toLocal = new Matrix4();
  const pickStar = (origin: Vector3, direction: Vector3): number | null => {
    toLocal.copy(root.matrixWorld).invert();
    const o = origin.clone().applyMatrix4(toLocal);
    const d = direction.clone().transformDirection(toLocal);
    let best: number | null = null;
    let bestAngle = Number.POSITIVE_INFINITY;
    const p = new Vector3();
    galaxy.stars.forEach((star, i) => {
      if (!galaxyScene.visible(star)) return;
      const s = galaxyScene.placed(star);
      p.set(s.x, s.y, s.z).sub(o);
      const along = p.dot(d);
      if (along <= 0) return;
      const off = p.addScaledVector(d, -along).length();
      const angle = off / along;
      const reach = Math.max(PICK_ANGLE, (star.size * WORLD_PER_SIZE) / 2 / along);
      if (angle <= reach && angle < bestAngle) {
        best = i;
        bestAngle = angle;
      }
    });
    return best;
  };
  const tap = (origin: Vector3, direction: Vector3) => {
    raycaster.set(origin, direction);
    raycaster.camera = xrCamera();
    const hit = raycaster.intersectObjects(
      labelEntries.filter((e) => e.sprite.visible).map((e) => e.sprite),
      false,
    )[0];
    const entry = hit && labelEntries.find((e) => e.sprite === hit.object);
    if (entry) {
      if (entry.cluster) {
        if (!galaxyScene.toggleIsolation(entry.cluster)) flyTo(entry.cluster);
      }
      else enterInside();
      return;
    }
    const i = pickStar(origin, direction);
    if (i !== null && i === selected) openNote(galaxyScene.pathOf(i));
    else if (i !== null) select(i);
    else if (selected !== null) select(null);
    else back();
  };

  const hands = [0, 1].map((index) => {
    const ray = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    scene.add(ray, grip);
    const hand = {
      grip,
      pinching: false,
      gestured: false,
      origin: new Vector3(),
      direction: new Vector3(),
      drag: null as { start: Vector3; from: Pose } | null,
    };
    ray.addEventListener("selectstart", () => {
      hand.pinching = true;
      hand.gestured = false;
      hand.drag = { start: grip.getWorldPosition(new Vector3()), from: pose() };
      ray.getWorldPosition(hand.origin);
      hand.direction.set(0, 0, -1).applyQuaternion(ray.getWorldQuaternion(new Quaternion()));
      if (hands.every((h) => h.pinching)) startTwoHand();
    });
    ray.addEventListener("selectend", () => {
      hand.pinching = false;
      hand.drag = null;
      if (twoHand) {
        twoHand = null;
        for (const h of hands) if (h.pinching) h.drag = { start: h.grip.getWorldPosition(new Vector3()), from: pose() };
      }
      if (!hand.gestured) tap(hand.origin, hand.direction);
    });
    return hand;
  });

  let twoHand: { a: Vector3; b: Vector3; from: Pose } | null = null;
  const gripAt = (i: number) => hands[i].grip.getWorldPosition(new Vector3());
  const startTwoHand = () => {
    for (const h of hands) h.gestured = true;
    flight = null;
    twoHand = { a: gripAt(0), b: gripAt(1), from: pose() };
  };
  const up = new Vector3(0, 1, 0);
  const rotateAbout = (from: Pose, turn: Quaternion, k = 1) => {
    root.quaternion.copy(turn).multiply(from.quaternion);
    root.position
      .copy(pivot)
      .add(from.position.clone().sub(pivot).applyQuaternion(turn).multiplyScalar(k));
  };
  const applyDrag = () => {
    if (twoHand) return;
    const hand = hands.find((h) => h.pinching && h.drag);
    if (!hand?.drag) return;
    const delta = hand.grip.getWorldPosition(new Vector3()).sub(hand.drag.start);
    if (!hand.gestured && delta.length() < DRAG_THRESHOLD_M) return;
    hand.gestured = true;
    flight = null;
    const right = new Vector3(1, 0, 0).applyQuaternion(xrCamera().getWorldQuaternion(new Quaternion()));
    right.y = 0;
    right.normalize();
    const yaw = new Quaternion().setFromAxisAngle(up, delta.dot(right) * DRAG_RADIANS_PER_M);
    const pitch = new Quaternion().setFromAxisAngle(right, -delta.y * DRAG_RADIANS_PER_M);
    rotateAbout(hand.drag.from, yaw.multiply(pitch));
  };
  const spin = (dt: number) => {
    if (flight || hands.some((h) => h.pinching)) return;
    rotateAbout(pose(), new Quaternion().setFromAxisAngle(up, SPIN * dt));
  };

  const applyTwoHand = () => {
    if (!twoHand) return;
    const { a: a0, b: b0, from } = twoHand;
    const span0 = b0.clone().sub(a0);
    const span = gripAt(1).sub(gripAt(0));
    if (span0.lengthSq() < 1e-6 || span.lengthSq() < 1e-6) return;
    const scale = Math.min(
      MAX_RADIUS_M / galaxy.radius,
      Math.max(MIN_RADIUS_M / galaxy.radius, (from.scale * span.length()) / span0.length()),
    );
    const k = scale / from.scale;
    const turn = new Quaternion().setFromUnitVectors(span0.normalize(), span.normalize());
    root.scale.setScalar(scale);
    rotateAbout(from, turn, k);
  };

  const pxScale = () => {
    const cam = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras[0] : camera;
    const height = renderer.xr.isPresenting
      ? (cam as PerspectiveCamera & { viewport: { w: number } }).viewport.w
      : renderer.domElement.height;
    return (height * cam.projectionMatrix.elements[5]) / 2;
  };

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    galaxyScene.tick();
    spin(dt);

    if (flight) {
      const t = ease((now - flight.start) / 1000 / FLY_SECONDS);
      root.position.lerpVectors(flight.from.position, flight.to.position, t);
      root.quaternion.slerpQuaternions(flight.from.quaternion, flight.to.quaternion, t);
      root.scale.setScalar(flight.from.scale + (flight.to.scale - flight.from.scale) * t);
      if (t >= 1) flight = null;
    }
    applyDrag();
    applyTwoHand();
    root.updateMatrixWorld();

    xrCamera().getWorldPosition(head);
    sky.position.copy(head);
    uniforms.uScale.value = pxScale() * root.scale.x;
    placeLabels();

    renderer.render(scene, camera);
    if (needsHome && renderer.xr.isPresenting) {
      needsHome = false;
      homeInFrontOfHead();
    }
  });
}

void main();
