import {
  CanvasTexture,
  type Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import type { Cluster } from "./area-galaxy";
import {
  BACKGROUND,
  FLY_SECONDS,
  ISO_AZIMUTH,
  ISO_ELEVATION,
  type GalaxyData,
  type GalaxyDataNote,
  NORTH_STAR_COLOR,
  SKY_DISTANCE,
  WORLD_PER_SIZE,
  createGalaxyScene,
  ease,
  readableOnSky,
} from "./area-galaxy-scene";
import { CONTROLS, HOME, type Stop, createTrail } from "./galaxy-nav";

const KEY_STORAGE = "area-galaxy-api-key";
const HOME_DISTANCE_M = 1.1;
const HOME_DROP_M = 0.15;
const HOME_RADIUS_M = 0.5;
const INSIDE_CORE_M = 1.5;
const FOCUS_EXTENT_M = 0.35;
const MIN_RADIUS_M = 0.1;
const MAX_RADIUS_M = 30;
const SKY_M = 60;
const LABEL_ANGLE = 0.018;
const LABEL_ANGLE_TOP = 0.024;
const LABEL_FADE_NEAR = -0.2;
const LABEL_FADE_FAR = 1;
const LABEL_FAR_OPACITY = 0.6;
const LABEL_MIN_M = 0.08;
const LABEL_FADE_SECONDS = 0.7;
const LABEL_PX = 64;
const PICK_ANGLE = 0.02;
const RELOAD_POLL_MS = 1500;
const FOLLOW_POLL_MS = 1000;
const DRAG_RADIANS_PER_M = 5;
const DRAG_THRESHOLD_M = 0.015;
const PUSH_DEADZONE_M = 0.02;
const PUSH_GAIN = 3;
const DOCK_DISTANCE_M = 0.6;
const DOCK_DROP_M = 0.55;
const DOCK_HEIGHT_M = 0.018;
const DOCK_GAP_M = 0.012;
const DOCK_DISABLED = 0.3;
const HELP_LINE_M = 0.018;
const LIT_SCALE = 1.35;
const LIT_TEXT = "#05060a";

function isoTilt(): Quaternion {
  const lookDown = Math.atan2(HOME_DROP_M, HOME_DISTANCE_M);
  return new Quaternion()
    .setFromAxisAngle(new Vector3(1, 0, 0), ISO_ELEVATION - lookDown)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -ISO_AZIMUTH));
}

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

type Panel = Mesh<PlaneGeometry, MeshBasicMaterial>;
const PANEL = new PlaneGeometry(1, 1);

function textPanel(lines: { text: string; color: string; weight: number }[], pill?: string): Panel {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const font = (weight: number) => `${weight} ${LABEL_PX * 0.75}px system-ui, sans-serif`;
  const width = Math.max(
    ...lines.map((l) => {
      ctx.font = font(l.weight);
      return ctx.measureText(l.text).width;
    }),
  );
  canvas.width = Math.ceil(width + LABEL_PX * (pill ? 1 : 0.5));
  canvas.height = LABEL_PX * lines.length;
  if (pill) {
    ctx.fillStyle = pill;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
    ctx.fill();
  }
  lines.forEach((l, i) => {
    ctx.font = font(l.weight);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = pill ? 0 : 8;
    ctx.fillStyle = pill ? LIT_TEXT : l.color;
    ctx.fillText(l.text, canvas.width / 2, LABEL_PX * (i + 0.5));
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Mesh(
    PANEL,
    new MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }),
  );
  sprite.userData.aspect = canvas.width / canvas.height;
  sprite.userData.lines = lines.length;
  sprite.renderOrder = 10;
  return sprite;
}

function showPageHelp(): void {
  const details = document.createElement("details");
  details.className = "help";
  const summary = document.createElement("summary");
  summary.textContent = "Help";
  const table = document.createElement("table");
  for (const c of CONTROLS) {
    const row = table.insertRow();
    row.insertCell().textContent = c.verb;
    row.insertCell().textContent = c.vision;
    row.insertCell().textContent = c.meaning;
  }
  details.append(summary, table);
  document.body.appendChild(details);
}

function watchForRebuilds(base: string): void {
  const version = () =>
    fetch(`${base}/version`, { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null);
  void version().then((loaded) => {
    setInterval(async () => {
      const current = await version();
      if (loaded && current && current !== loaded) location.reload();
    }, RELOAD_POLL_MS);
  });
}

async function main(): Promise<void> {
  const key = apiKey();
  if (!key) return askForKey("Paste the Local REST API key from Obsidian's settings.");
  const auth = { Authorization: `Bearer ${key}` };
  const base = location.pathname.replace(/\/$/, "");
  watchForRebuilds(base);
  const response = await fetch(`${base}/data`, { headers: auth });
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
  showPageHelp();

  const galaxyScene = createGalaxyScene(data, renderer);
  const { galaxy, uniforms, sky, root, north } = galaxyScene;
  let homeScale = HOME_RADIUS_M / galaxy.radius;

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, SKY_M * 2);
  scene.add(sky, root);
  sky.scale.setScalar(SKY_M / (galaxy.radius * SKY_DISTANCE));

  const home = {
    position: new Vector3(0, 0, -HOME_DISTANCE_M * 1.6),
    quaternion: isoTilt(),
  };
  const placeHome = (g: Group) => {
    g.position.copy(home.position);
    g.quaternion.copy(home.quaternion);
    g.scale.setScalar(homeScale);
  };
  placeHome(root);

  const head = new Vector3();
  const eye = new Vector3();
  const xrCamera = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  let needsHome = false;
  renderer.xr.addEventListener("sessionstart", () => {
    needsHome = true;
    galaxyScene.replayIntro();
  });
  const homeInFrontOfHead = () => {
    const cam = xrCamera();
    cam.getWorldPosition(head);
    eye.copy(head);
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new Quaternion()));
    forward.y = 0;
    forward.normalize();
    home.position.copy(head).addScaledVector(forward, HOME_DISTANCE_M);
    home.position.y -= HOME_DROP_M;
    home.quaternion
      .setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-forward.x, -forward.z))
      .multiply(isoTilt());
    placeHome(root);
    pivot.copy(home.position);
    placeDock(head, forward);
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
    const at = galaxyScene.anchor(cluster);
    const offset = new Vector3(at.x, at.y, at.z).applyQuaternion(root.quaternion).multiplyScalar(scale);
    flyToPose({ position: home.position.clone().sub(offset), quaternion: root.quaternion.clone(), scale });
  };
  const show = (stop: Stop) => {
    if (stop.kind === "home") return goHome();
    if (stop.kind === "inside") return enterInside();
    const cluster = galaxyScene.clusterByName.get(stop.area);
    if (!cluster) return goHome();
    flyTo(cluster);
    galaxyScene.isolate(stop.kind === "isolate" ? cluster : null);
  };
  const trail = createTrail();
  const visit = (stop: Stop) => {
    trail.visit(stop);
    show(stop);
  };
  let paused = false;

  const labelEntry = (
    text: string,
    color: string,
    weight: number,
    anchor: () => { x: number; y: number; z: number },
    show: () => boolean,
    angle: number,
    drop: number,
    cluster: Cluster,
  ) => {
    const lit = textPanel([{ text, color, weight: 700 }], color);
    lit.renderOrder = 11;
    return { sprite: textPanel([{ text, color, weight }]), lit, anchor, show, angle, drop, cluster };
  };
  const labelEntries = [
    ...galaxyScene.labelClusters.map((cluster) =>
      labelEntry(
        galaxyScene.areaLabel(cluster.name),
        readableOnSky(galaxyScene.colorOf(cluster.name)),
        cluster.depth === 0 ? 600 : 400,
        () => galaxyScene.labelAnchor(cluster),
        () => galaxyScene.labelShown(cluster),
        cluster.depth === 0 ? LABEL_ANGLE_TOP : LABEL_ANGLE,
        0,
        cluster,
      ),
    ),
  ];
  type LabelEntry = (typeof labelEntries)[number];
  for (const e of labelEntries) scene.add(e.sprite, e.lit);

  const dockButton = (text: string, action: () => void) => {
    const sprite = textPanel([{ text, color: "#e6e8ef", weight: 600 }]);
    sprite.material.opacity = 1;
    scene.add(sprite);
    return { sprite, action };
  };
  const helpCard = textPanel(
    CONTROLS.map((c) => ({ text: `${c.verb} · ${c.vision}`, color: "#c9cedb", weight: 400 })),
  );
  helpCard.material.opacity = 1;
  helpCard.visible = false;
  scene.add(helpCard);
  const dockBack = dockButton("‹ Back", () => {
    const stop = trail.back();
    if (stop) show(stop);
  });
  const dockForward = dockButton("Forward ›", () => {
    const stop = trail.forward();
    if (stop) show(stop);
  });
  const dockPause = dockButton("❚❚ Pause", () => {
    paused = true;
  });
  const dockPlay = dockButton("▶ Play", () => {
    paused = false;
  });
  let following = false;
  let followed: string | null | undefined;
  const follow = (path: string | null, note: GalaxyDataNote | null) => {
    const i = path === null ? null : (galaxyScene.indexOf(path) ?? (note ? galaxyScene.addNote(note) : null));
    galaxyScene.spotlight(i);
    select(i);
    if (i === null) visit(HOME);
  };
  setInterval(async () => {
    if (!following) return;
    const active = await fetch(`${base}/active`, { headers: auth, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ path: string | null; note: GalaxyDataNote | null }>) : null))
      .catch(() => null);
    if (following && active && active.path !== followed) {
      followed = active.path;
      follow(active.path, active.note);
    }
  }, FOLLOW_POLL_MS);
  const dockFollow = dockButton("○ Follow", () => {
    following = true;
    followed = undefined;
  });
  const dockFollowing = dockButton("● Following", () => {
    following = false;
    galaxyScene.spotlight(null);
    select(null);
  });
  let dockOpen = true;
  const dockToggle = dockButton("☰", () => {
    dockOpen = !dockOpen;
    if (!dockOpen) helpCard.visible = false;
  });
  const dockSlots = [
    [dockToggle],
    [dockBack],
    [dockButton("⌂ Home", () => visit(HOME))],
    [dockForward],
    [dockPause, dockPlay],
    [dockFollow, dockFollowing],
    [
      dockButton("? Help", () => {
        helpCard.visible = !helpCard.visible;
      }),
    ],
  ];
  const dockButtons = dockSlots.flat();
  const placeDock = (eye: Vector3, forward: Vector3) => {
    const right = new Vector3(-forward.z, 0, forward.x);
    const anchor = eye.clone().addScaledVector(forward, DOCK_DISTANCE_M);
    anchor.y -= DOCK_DROP_M;
    const widths = dockSlots.map((slot) => Math.max(...slot.map((b) => DOCK_HEIGHT_M * (b.sprite.userData.aspect as number))));
    const total = widths.reduce((a, b) => a + b, 0) + DOCK_GAP_M * (widths.length - 1);
    let x = -total / 2;
    dockSlots.forEach((slot, i) => {
      for (const b of slot) {
        b.sprite.position.copy(anchor).addScaledVector(right, x + widths[i] / 2);
        b.sprite.scale.set(DOCK_HEIGHT_M * (b.sprite.userData.aspect as number), DOCK_HEIGHT_M, 1);
        b.sprite.userData.base = b.sprite.scale.clone();
        b.sprite.lookAt(eye);
      }
      x += widths[i] + DOCK_GAP_M;
    });
    const lines = helpCard.userData.lines as number;
    helpCard.scale.set(HELP_LINE_M * lines * (helpCard.userData.aspect as number), HELP_LINE_M * lines, 1);
    helpCard.position.copy(anchor);
    helpCard.position.y += DOCK_HEIGHT_M + (HELP_LINE_M * lines) / 2;
    helpCard.lookAt(eye);
  };
  placeDock(new Vector3(), new Vector3(0, 0, -1));
  const refreshDock = () => {
    dockBack.sprite.material.opacity = trail.canBack() ? 1 : DOCK_DISABLED;
    dockForward.sprite.material.opacity = trail.canForward() ? 1 : DOCK_DISABLED;
    for (const b of dockButtons) b.sprite.visible = dockOpen || b === dockToggle;
    dockPause.sprite.visible &&= !paused;
    dockPlay.sprite.visible &&= paused;
    dockFollow.sprite.visible &&= !following;
    dockFollowing.sprite.visible &&= following;
    const pressed = pressedTargets();
    for (const b of dockButtons) {
      const k = pressed.some((t) => t.kind === "dock" && t.button === b) ? LIT_SCALE : 1;
      b.sprite.scale.copy(b.sprite.userData.base as Vector3).multiplyScalar(k);
    }
  };

  let selected: number | null = null;
  let card: Panel | null = null;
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
    card = textPanel([{ text: galaxyScene.describe(i), color: "#e6e8ef", weight: 600 }]);
    card.material.opacity = 1;
    scene.add(card);
  };

  const world = new Vector3();
  const sizeSprite = (sprite: Panel, at: Vector3, angle: number, lines = 1) => {
    const h = angle * at.distanceTo(eye) * lines;
    sprite.scale.set(h * (sprite.userData.aspect as number), h, 1);
    sprite.lookAt(eye);
  };
  let lastLabelFrame = performance.now();
  const placeLabels = () => {
    const now = performance.now();
    const ease = 1 - Math.exp((-3 * (now - lastLabelFrame)) / 1000 / LABEL_FADE_SECONDS);
    lastLabelFrame = now;
    root.getWorldPosition(world);
    const centre = world.distanceTo(eye);
    const radius = galaxy.radius * root.scale.x;
    for (const e of labelEntries) {
      const a = e.anchor();
      e.sprite.position.copy(root.localToWorld(world.set(a.x, a.y, a.z)));
      const d = e.sprite.position.distanceTo(eye);
      sizeSprite(e.sprite, e.sprite.position, e.angle);
      e.sprite.position.y -= e.drop * e.sprite.scale.y;
      const depth = (d - centre) / radius;
      const nearness = Math.min(1, Math.max(0, (LABEL_FADE_FAR - depth) / (LABEL_FADE_FAR - LABEL_FADE_NEAR)));
      const fade = LABEL_FAR_OPACITY + (1 - LABEL_FAR_OPACITY) * nearness;
      const target = e.show() && d > LABEL_MIN_M ? fade : 0;
      e.sprite.material.opacity += (target - e.sprite.material.opacity) * ease;
      e.sprite.visible = e.sprite.material.opacity > 0.02;
      const lit = e.show() && (pressedTargets().some((t) => t.kind === "label" && t.entry === e) || isCurrent(e));
      e.lit.position.copy(e.sprite.position);
      sizeSprite(e.lit, e.lit.position, e.angle * LIT_SCALE);
      e.lit.material.opacity += ((lit ? 1 : 0) - e.lit.material.opacity) * Math.min(1, ease * 3);
      e.lit.visible = e.lit.material.opacity > 0.02;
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
  type Target = { kind: "dock"; button: (typeof dockButtons)[number] } | { kind: "help" } | { kind: "label"; entry: LabelEntry };
  const targetAt = (origin: Vector3, direction: Vector3): Target | null => {
    raycaster.set(origin, direction);
    const objects = [
      ...dockButtons.map((b) => b.sprite),
      helpCard,
      ...labelEntries.flatMap((e) => [e.sprite, e.lit]),
    ].filter((o) => o.visible);
    const hit = raycaster.intersectObjects(objects, false)[0]?.object;
    if (!hit) return null;
    if (hit === helpCard) return { kind: "help" };
    const button = dockButtons.find((b) => b.sprite === hit);
    if (button) return { kind: "dock", button };
    const entry = labelEntries.find((e) => e.sprite === hit || e.lit === hit);
    return entry ? { kind: "label", entry } : null;
  };
  const isCurrent = (e: LabelEntry) => galaxyScene.focused === e.cluster;
  const pressedTargets = () => hands.flatMap((h) => (h.pinching && !h.gestured && h.target ? [h.target] : []));
  const tap = (origin: Vector3, direction: Vector3) => {
    const target = targetAt(origin, direction);
    if (target?.kind === "help") {
      helpCard.visible = false;
      return;
    }
    if (target?.kind === "dock") return target.button.action();
    if (target?.kind === "label") {
      const { cluster } = target.entry;
      const isolating = galaxyScene.focused === cluster && galaxyScene.isolated !== cluster;
      visit({ kind: isolating ? "isolate" : "focus", area: cluster.name });
      return;
    }
    const i = pickStar(origin, direction);
    if (i !== null && galaxy.stars[i].kind === "north") return visit({ kind: "inside" });
    if (i !== null && i === selected) openNote(galaxyScene.pathOf(i));
    else if (i !== null) select(i);
    else select(null);
  };

  interface Drag {
    start: Vector3;
    from: Pose;
    pivot: Vector3;
    home: Vector3;
    homeScale: number;
  }
  const startDrag = (grip: Group): Drag => ({
    start: grip.getWorldPosition(new Vector3()),
    from: pose(),
    pivot: pivot.clone(),
    home: home.position.clone(),
    homeScale,
  });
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
      drag: null as Drag | null,
      target: null as Target | null,
    };
    ray.addEventListener("selectstart", () => {
      hand.pinching = true;
      hand.gestured = false;
      hand.drag = startDrag(grip);
      ray.getWorldPosition(hand.origin);
      hand.direction.set(0, 0, -1).applyQuaternion(ray.getWorldQuaternion(new Quaternion()));
      hand.target = targetAt(hand.origin, hand.direction);
      if (hands.every((h) => h.pinching)) startTwoHand();
    });
    ray.addEventListener("selectend", () => {
      hand.pinching = false;
      hand.drag = null;
      if (twoHand) {
        twoHand = null;
        for (const h of hands) if (h.pinching) h.drag = startDrag(h.grip);
      }
      if (!hand.gestured) tap(hand.origin, hand.direction);
    });
    return hand;
  });

  let twoHand: { a: Vector3; b: Vector3; from: Pose; pivot: Vector3; home: Vector3 } | null = null;
  const gripAt = (i: number) => hands[i].grip.getWorldPosition(new Vector3());
  const startTwoHand = () => {
    for (const h of hands) h.gestured = true;
    flight = null;
    twoHand = { a: gripAt(0), b: gripAt(1), from: pose(), pivot: pivot.clone(), home: home.position.clone() };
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
    const facing = xrCamera().getWorldQuaternion(new Quaternion());
    const right = new Vector3(1, 0, 0).applyQuaternion(facing);
    right.y = 0;
    right.normalize();
    const forward = new Vector3(0, 0, -1).applyQuaternion(facing);
    const yaw = new Quaternion().setFromAxisAngle(up, delta.dot(right) * DRAG_RADIANS_PER_M);
    const pitch = new Quaternion().setFromAxisAngle(right, -delta.y * DRAG_RADIANS_PER_M);
    pivot.copy(hand.drag.pivot);
    rotateAbout(hand.drag.from, yaw.multiply(pitch));
    const push = delta.dot(forward);
    const reach = Math.sign(push) * Math.max(0, Math.abs(push) - PUSH_DEADZONE_M);
    const from = hand.drag.from.scale;
    const k =
      Math.min(MAX_RADIUS_M / galaxy.radius, Math.max(MIN_RADIUS_M / galaxy.radius, from * Math.exp(reach * PUSH_GAIN))) / from;
    const away = (p: Vector3) => p.sub(head).multiplyScalar(k).add(head);
    away(root.position);
    root.scale.setScalar(from * k);
    away(pivot.copy(hand.drag.pivot));
    away(home.position.copy(hand.drag.home));
    homeScale = hand.drag.homeScale * k;
  };

  const applyTwoHand = () => {
    if (!twoHand) return;
    const { a: a0, b: b0, from } = twoHand;
    const a = gripAt(0);
    const b = gripAt(1);
    const span0 = b0.clone().sub(a0);
    const span = b.clone().sub(a);
    if (span0.lengthSq() < 1e-6 || span.lengthSq() < 1e-6) return;
    const scale = Math.min(
      MAX_RADIUS_M / galaxy.radius,
      Math.max(MIN_RADIUS_M / galaxy.radius, (from.scale * span.length()) / span0.length()),
    );
    const k = scale / from.scale;
    const turn = new Quaternion().setFromUnitVectors(span0.normalize(), span.normalize());
    const moved = a.add(b).sub(a0).sub(b0).multiplyScalar(0.5);
    root.scale.setScalar(scale);
    pivot.copy(twoHand.pivot);
    rotateAbout(from, turn, k);
    root.position.add(moved);
    pivot.add(moved);
    home.position.copy(twoHand.home).add(moved);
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

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    galaxyScene.tick(!inside && !paused);
    refreshDock();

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
