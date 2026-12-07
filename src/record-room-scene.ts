import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  type Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  SpotLight,
  type Texture,
  Vector3,
  type Camera,
} from "three";
import {
  BIN_BASE,
  BIN_DEPTH,
  BIN_PITCH,
  BINS_PER_CABINET,
  CABINETS,
  CABINET_LENGTH,
  DISPLAYS_PER_CABINET,
  SHELF_DEPTH,
  SHELF_LIP,
  SHELF_THICKNESS,
  SHELF_TOPS,
  FRONT_EDGE,
  LIP_HEIGHT,
  ROOM_DEPTH,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  type RecordInfo,
  SLEEVE,
  type Slot,
  WALL_Z,
  WALK_BOUNDS,
  dividers,
  shelfOrder,
  curate,
  displaySlots,
  runs,
  shelves,
  wallLayout,
} from "./record-room";
import { GUITAR_HANG_DEPTH, SPEAKER, TURNTABLE, fig, guitar, mug, plant, saltLamp, speaker, succulent, turntable } from "./record-room-decor";

export interface RoomAlbum extends RecordInfo {
  id: string;
  purchased: number;
  cover: string | null;
  coverIssue?: string;
}

export interface RecordRoomData {
  albums: RoomAlbum[];
}

export const BACKGROUND = "#1a1a1f";
const WALK_SPEED = 1.4;
const MAX_STEP_S = 0.1;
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

export interface Obstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export function walker(camera: Camera, target: Vector3, bounds: typeof WALK_BOUNDS & { solid?: Obstacle[] } = WALK_BOUNDS) {
  const blocked = (x: number, z: number) => bounds.solid?.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) ?? false;
  const held = new Set<string>();
  const forward = new Vector3();
  const right = new Vector3();
  const move = new Vector3();
  const up = new Vector3(0, 1, 0);
  let last = performance.now();
  return {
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
    step(eye = camera.position, look = target): void {
      const now = performance.now();
      const dt = Math.min(MAX_STEP_S, (now - last) / 1000);
      last = now;
      if (!held.size) return;
      let [ahead, side] = [0, 0];
      for (const code of held) {
        ahead += WALK_KEYS[code][0];
        side += WALK_KEYS[code][1];
      }
      forward.copy(look).sub(eye).setY(0).normalize();
      right.crossVectors(forward, up);
      move.copy(forward).multiplyScalar(ahead).addScaledVector(right, side);
      if (!move.lengthSq()) return;
      move.normalize().multiplyScalar(WALK_SPEED * dt);
      const before = eye.clone();
      const x = Math.max(-bounds.x, Math.min(bounds.x, before.x + move.x));
      const z = Math.max(bounds.zMin, Math.min(bounds.zMax, before.z + move.z));
      if (!blocked(x, before.z)) eye.x = x;
      if (!blocked(eye.x, z)) eye.z = z;
      look.add(eye.clone().sub(before));
    },
    stepRoot(root: Object3D, head: Camera): void {
      const world = head.getWorldPosition(new Vector3());
      const eye = root.worldToLocal(world.clone());
      const look = root.worldToLocal(world.add(head.getWorldDirection(new Vector3())));
      const before = eye.clone();
      this.step(eye, look);
      root.position.sub(eye.sub(before).applyQuaternion(root.quaternion));
    },
  };
}

const STEREO_X = -0.9;
const DOOR = { x: 1.0, w: 0.86, h: 2.03, d: 0.04, casing: 0.07, color: "#2b2622" };
export const EYE = { x: DOOR.x, y: 1.2, z: WALK_BOUNDS.zMax };
export function startLook(eye: { x: number; y: number; z: number }, drop = 0.0015) {
  const step = 0.01 * Math.SQRT1_2;
  return { x: eye.x - Math.sign(eye.x) * step, y: eye.y - drop, z: eye.z - step };
}
export const startYaw = (eye: { x: number; z: number }, look: { x: number; z: number }) => Math.atan2(eye.x - look.x, eye.z - look.z);
export const LOOK = startLook(EYE);
export const CAMERA_FAR = ROOM_DEPTH * 3;
export const COVER_PX = 256;
const COVER_CONCURRENCY = 6;
const FLIP_LEAN = 0.7;
const LIFT = SLEEVE * 0.8;
const VIEW_DISTANCE = 0.62;
const FLIP_EASE = 14;
const TAB_W = 0.09;
const TAB_WORD_W = 0.17;
const TAB_H = 0.07;
const TAB_PX_PER_M = 2134;
const TAB_PAD_PX = 16;
const TAB_PROTRUDE = 0.05;
const TAB_LANES = 3;
const TAB_INSET = 0.02;
const TAB_FRONT = 0.003;
export const LABEL_H = 0.055;
const LABEL_MAX_W = SLEEVE * 1.2;
const LABEL_PX_PER_M = 2400;
const LABEL_GAP = 0.012;
const LABEL_PAD_PX = 18;
const OAK_LIGHT = [214, 182, 138];
const OAK_DARK = [168, 128, 82];
const GRAIN_PX = { u: 1024, v: 256 };
const GRAIN_M = { u: 1.2, v: 0.3 };
const GRAIN_BUMP = 0.4;
const WALNUT_TINT = "#8a6446";
const TOE_KICK = 0.08;
const TOE_RECESS = 0.05;
const TOE_COLOR = "#2a2420";
const TOP_OVERHANG = 0.015;
const TOP_THICKNESS = 0.025;
const DIVIDER_PROUD = 0.01;
const TILE_M = 0.3;
const TILE_PX = 64;
const GROUT_PX = 2;
const TILE_LIGHT = "#e8e4da";
const TILE_DARK = "#1f1f22";
const GROUT_COLOR = "#8a867e";
const FLOOR_ROUGHNESS = 0.35;
const FLOOR_BUMP = 0.5;
const FLOOR_ANISOTROPY = 8;
const BASEBOARD_H = 0.09;
const BASEBOARD_D = 0.015;
const BASEBOARD_COLOR = "#2b2622";
const GUITAR_Y = 0.9;
const BACK_CORNER_DEPTH = 0.5;
const CONSOLE = { w: 1.3, h: 0.55, d: 0.42 };
const SPEAKER_GAP = 0.08;
const CONSOLE_PROP_X = TURNTABLE.w / 2 + 0.2;
const BACK_CLEARANCE = 0.03;
const KNOB = { r: 0.028, y: 0.95, inset: 0.07, color: "#b08d57" };
const AMBIENT = 0.55;
const DRYWALL_PX = 128;
const DRYWALL_TILE_M = 0.5;
const DRYWALL_BUMP = 0.6;
const CEILING_COLOR = "#e9e5dc";
const CEILING_GLOW = "#1e1c19";
const SCONCE_Y = 2.24;
const SHADE_TOP_R = 0.05;
const SHADE_BOTTOM_R = 0.1;
const SHADE_H = 0.18;
const SCONCE_REACH = 0.22;
const ARM_Y = SHADE_H / 2 + 0.04;
const ARM_R = 0.006;
const PLATE = { w: 0.12, h: 0.24, d: 0.015, bottom: -0.08 };
const HANGER = { w: 0.022, h: 0.06 };
const SCONCE_COLOR = "#1c1b1a";
const ARM_COLOR = "#b87355";
const SCONCE_LIGHT = "#ffcf8a";
const SCONCE_INTENSITY = 2.5;
const SCONCE_ANGLE = 1.1;
const SCONCE_PENUMBRA = 0.85;
const SCONCES_PER_CABINET = 2;

export function drywall(): { tone: CanvasTexture; bump: CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = DRYWALL_PX;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const pixels = ctx.createImageData(DRYWALL_PX, DRYWALL_PX);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = 232 + Math.random() * 23;
    pixels.data.set([v, v, v, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  const tone = new CanvasTexture(canvas);
  tone.colorSpace = SRGBColorSpace;
  const bump = new CanvasTexture(canvas);
  for (const t of [tone, bump]) t.wrapS = t.wrapT = RepeatWrapping;
  return { tone, bump };
}

export function oakGrain(): CanvasTexture {
  const { u: w, v: h } = GRAIN_PX;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const pixels = ctx.createImageData(w, h);
  const tau = Math.PI * 2;
  const [p1, p2, p3] = [Math.random() * tau, Math.random() * tau, Math.random() * tau];
  for (let x = 0; x < w; x++) {
    const along = x / w;
    const wobble = 9 * Math.sin(tau * along + p1) + 4 * Math.sin(tau * 3 * along + p2);
    for (let y = 0; y < h; y++) {
      const t = (y + wobble) / h;
      const streaks = 0.5 + 0.5 * Math.sin(tau * 7 * t + 2 * Math.sin(tau * 2 * t + p3));
      const fine = 0.5 + 0.5 * Math.sin(tau * 31 * t + p2);
      const k = Math.min(1, 0.65 * streaks ** 3 + 0.25 * fine ** 4 + Math.random() * 0.08);
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) pixels.data[i + c] = OAK_LIGHT[c] + (OAK_DARK[c] - OAK_LIGHT[c]) * k;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.fillStyle = "rgba(120, 84, 48, 0.35)";
  for (let n = 0; n < 60; n++) {
    const len = 6 + Math.random() * 24;
    ctx.fillRect(Math.random() * (w - len), Math.random() * h, len, 1 + Math.random());
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

function checker(): { tone: CanvasTexture; bump: CanvasTexture } {
  const size = TILE_PX * 2;
  const paint = (light: string, dark: string, grout: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.fillStyle = grout;
    ctx.fillRect(0, 0, size, size);
    for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      ctx.fillStyle = (col + row) % 2 ? dark : light;
      ctx.fillRect(col * TILE_PX + GROUT_PX / 2, row * TILE_PX + GROUT_PX / 2, TILE_PX - GROUT_PX, TILE_PX - GROUT_PX);
    }
    const texture = new CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = FLOOR_ANISOTROPY;
    return texture;
  };
  const tone = paint(TILE_LIGHT, TILE_DARK, GROUT_COLOR);
  tone.colorSpace = SRGBColorSpace;
  return { tone, bump: paint("#fff", "#fff", "#000") };
}

export function metricUVs(geometry: BoxGeometry, uM: number, vM: number): BoxGeometry {
  const pos = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  const [du, dv] = [Math.random(), Math.random()];
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const [a, b] = nx > 0.5 ? [z, y] : ny > 0.5 ? [x, z] : [x, y];
    uv.setXY(i, a / uM + du, b / vM + dv);
  }
  uv.needsUpdate = true;
  return geometry;
}

export const describe = (album: RoomAlbum) => (album.artist ? `${album.title} · ${album.artist}` : album.title);

export function hue(value: string): number {
  let h = 0;
  for (const c of value) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function wrap(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of value.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last && ctx.measureText(`${last} ${word}`).width <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.slice(0, 5);
}

function drawPlaceholder(ctx: CanvasRenderingContext2D, album: RoomAlbum): void {
  const h = hue(album.title);
  ctx.fillStyle = `hsl(${h} 45% 32%)`;
  ctx.fillRect(0, 0, COVER_PX, COVER_PX);
  ctx.fillStyle = `hsl(${h} 50% 22%)`;
  ctx.beginPath();
  ctx.arc(COVER_PX / 2, COVER_PX / 2, COVER_PX * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f2efe8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${COVER_PX * 0.09}px system-ui, sans-serif`;
  const lines = wrap(ctx, album.title, COVER_PX * 0.8);
  const lineH = COVER_PX * 0.11;
  lines.forEach((line, i) => ctx.fillText(line, COVER_PX / 2, COVER_PX / 2 + (i - (lines.length - 1) / 2) * lineH));
  if (album.artist) {
    ctx.font = `500 ${COVER_PX * 0.065}px system-ui, sans-serif`;
    ctx.fillText(album.artist, COVER_PX / 2, COVER_PX * 0.88);
  }
}

export function canvasTexture(width: number, height: number): { ctx: CanvasRenderingContext2D; texture: CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { ctx: canvas.getContext("2d") as CanvasRenderingContext2D, texture };
}

export function caption(title: string, subtitle: string, maxWidth = LABEL_MAX_W): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const lines = [
    { text: title, font: "700 46px system-ui, sans-serif" },
    { text: subtitle, font: "400 36px system-ui, sans-serif" },
  ].filter((l) => l.text);
  const h = Math.round(LABEL_H * LABEL_PX_PER_M);
  const probe = canvasTexture(1, 1).ctx;
  const widest = Math.max(...lines.map((l) => ((probe.font = l.font), probe.measureText(l.text).width)));
  const w = Math.min(Math.round(maxWidth * LABEL_PX_PER_M), Math.ceil(widest + 2 * LABEL_PAD_PX));
  const { ctx, texture } = canvasTexture(w, h);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 14);
  ctx.fill();
  ctx.fillStyle = "#1d1d22";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => {
    ctx.font = l.font;
    ctx.fillText(l.text, w / 2, (h * (i + 0.5)) / lines.length, w - 2 * LABEL_PAD_PX);
  });
  const material = new MeshBasicMaterial({ map: texture, transparent: true, depthTest: false });
  const mesh = new Mesh(new PlaneGeometry(w / LABEL_PX_PER_M, LABEL_H), material);
  mesh.renderOrder = 2;
  return mesh;
}

export const DETAIL_DELAY_MS = 3000;
export const DETAIL_PX = 1024;

export function closeUp(loadFull: (path: string) => Promise<ArrayBuffer>) {
  let current: { material: MeshStandardMaterial; map: Texture | null; color: Color; timer: number; detail?: CanvasTexture } | null = null;
  const light = (material: MeshStandardMaterial, map: Texture | null) => {
    material.emissiveMap = map;
    material.needsUpdate = true;
  };
  const clear = () => {
    if (!current) return;
    const { material, map, color, timer, detail } = current;
    window.clearTimeout(timer);
    material.map = map;
    material.color.copy(color);
    material.emissive.set(0x000000);
    light(material, null);
    detail?.dispose();
    current = null;
  };
  return {
    show(material: MeshStandardMaterial | null, path: string | null, width: number, height: number): void {
      if (material === (current?.material ?? null)) return;
      clear();
      if (!material) return;
      const entry = { material, map: material.map, color: material.color.clone(), timer: 0, detail: undefined as CanvasTexture | undefined };
      current = entry;
      material.color.set(0x000000);
      material.emissive.set(0xffffff);
      light(material, material.map);
      if (!path) return;
      entry.timer = window.setTimeout(() => {
        void loadFull(path)
          .then((bytes) => decodeImage(bytes, path, width, height))
          .then((image) => {
            if (current === entry) {
              const { ctx, texture } = canvasTexture(width, height);
              ctx.drawImage(image, 0, 0, width, height);
              entry.detail = texture;
              material.map = texture;
              light(material, texture);
            }
            if (image instanceof ImageBitmap) image.close();
          })
          .catch((error: unknown) => console.warn(`Couldn't load full cover ${path}`, error));
      }, DETAIL_DELAY_MS);
    },
    dispose: clear,
  };
}

export async function decodeImage(bytes: ArrayBuffer, path: string, width = COVER_PX, height = width): Promise<CanvasImageSource> {
  const blob = new Blob([bytes], { type: path.toLowerCase().endsWith(".svg") ? "image/svg+xml" : "" });
  try {
    return await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
  } catch {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export function limiter(concurrency: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    while (active >= concurrency) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

type Disposable = { dispose(): void };
type RecordMesh = Mesh<PlaneGeometry, MeshStandardMaterial>;

export function createRecordRoom(
  data: RecordRoomData,
  loadCover: (path: string, full?: boolean) => Promise<ArrayBuffer>,
  onCoverIssue: (album: RoomAlbum, issue: string) => void = (album, issue) =>
    console.warn(`Record Room: no cover for ${describe(album)}: ${issue}`),
  { captions = true } = {},
) {
  for (const album of data.albums) if (album.coverIssue) onCoverIssue(album, album.coverIssue);
  const root = new Group();
  root.add(new HemisphereLight("#fff1dc", "#8c8475", AMBIENT));

  const disposables: Disposable[] = [];
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: MeshStandardMaterial,
    parent: Group,
    owner: Disposable[],
  ) => {
    const geometry = metricUVs(new BoxGeometry(w, h, d), GRAIN_M.u, GRAIN_M.v);
    owner.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const [halfW, halfD] = [ROOM_WIDTH / 2, ROOM_DEPTH / 2];
  const grain = oakGrain();
  const tiles = checker();
  const wood = (color: string) => new MeshStandardMaterial({ color, map: grain, bumpMap: grain, bumpScale: GRAIN_BUMP, roughness: 0.6 });
  const oak = wood("#ffffff");
  const walnut = wood(WALNUT_TINT);
  const toeKick = new MeshStandardMaterial({ color: TOE_COLOR, roughness: 0.9 });
  const baseboard = new MeshStandardMaterial({ color: BASEBOARD_COLOR, roughness: 0.7 });
  const floorGeometry = metricUVs(new BoxGeometry(ROOM_WIDTH, 0.02, ROOM_DEPTH), TILE_M * 2, TILE_M * 2);
  const floorMaterial = new MeshStandardMaterial({
    map: tiles.tone,
    bumpMap: tiles.bump,
    bumpScale: FLOOR_BUMP,
    roughness: FLOOR_ROUGHNESS,
  });
  disposables.push(grain, tiles.tone, tiles.bump, oak, walnut, toeKick, baseboard, floorGeometry, floorMaterial);
  const floor = new Mesh(floorGeometry, floorMaterial);
  floor.position.y = -0.01;
  root.add(floor);
  const { tone, bump } = drywall();
  disposables.push(tone, bump);
  const tiled = (t: Texture, u: number, v: number) => {
    const copy = t.clone();
    copy.repeat.set(u / DRYWALL_TILE_M, v / DRYWALL_TILE_M);
    disposables.push(copy);
    return copy;
  };
  const surface = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, u: number, v: number, emissive = "#000000") => {
    const geometry = new BoxGeometry(w, h, d);
    const material = new MeshStandardMaterial({
      color,
      emissive,
      roughness: 0.95,
      map: tiled(tone, u, v),
      bumpMap: tiled(bump, u, v),
      bumpScale: DRYWALL_BUMP,
    });
    disposables.push(geometry, material);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
  };
  surface(ROOM_WIDTH, 0.02, ROOM_DEPTH, 0, ROOM_HEIGHT + 0.01, 0, CEILING_COLOR, ROOM_WIDTH, ROOM_DEPTH, CEILING_GLOW);
  surface(ROOM_WIDTH, ROOM_HEIGHT, 0.02, 0, ROOM_HEIGHT / 2, WALL_Z - 0.01, "#d9d4c8", ROOM_WIDTH, ROOM_HEIGHT);
  surface(ROOM_WIDTH, ROOM_HEIGHT, 0.02, 0, ROOM_HEIGHT / 2, halfD + 0.01, "#e6e1d6", ROOM_WIDTH, ROOM_HEIGHT);
  surface(0.02, ROOM_HEIGHT, ROOM_DEPTH, -halfW - 0.01, ROOM_HEIGHT / 2, 0, "#e6e1d6", ROOM_DEPTH, ROOM_HEIGHT);
  surface(0.02, ROOM_HEIGHT, ROOM_DEPTH, halfW + 0.01, ROOM_HEIGHT / 2, 0, "#e6e1d6", ROOM_DEPTH, ROOM_HEIGHT);

  const cornerX = (ROOM_WIDTH / 2 + CABINET_LENGTH) / 2;
  const potted = plant(disposables);
  potted.position.set(-cornerX, 0, WALL_Z + BIN_DEPTH / 2);
  const hung = guitar(disposables);
  hung.position.set(cornerX, GUITAR_Y, WALL_Z + GUITAR_HANG_DEPTH);
  const tree = fig(disposables);
  tree.position.set(cornerX, 0, ROOM_DEPTH / 2 - BACK_CORNER_DEPTH / 2);
  root.add(potted, hung, tree);
  const [boardY, boardIn] = [BASEBOARD_H / 2, BASEBOARD_D / 2];
  box(ROOM_WIDTH, BASEBOARD_H, BASEBOARD_D, 0, boardY, WALL_Z + boardIn, baseboard, root, disposables);
  box(ROOM_WIDTH, BASEBOARD_H, BASEBOARD_D, 0, boardY, halfD - boardIn, baseboard, root, disposables);
  box(BASEBOARD_D, BASEBOARD_H, ROOM_DEPTH, -halfW + boardIn, boardY, 0, baseboard, root, disposables);
  box(BASEBOARD_D, BASEBOARD_H, ROOM_DEPTH, halfW - boardIn, boardY, 0, baseboard, root, disposables);

  const shadeMaterial = new MeshStandardMaterial({ color: SCONCE_COLOR, metalness: 0.3, roughness: 0.5, side: DoubleSide });
  const armMaterial = new MeshStandardMaterial({ color: ARM_COLOR, metalness: 0.9, roughness: 0.3 });
  const glowMaterial = new MeshBasicMaterial({ color: SCONCE_LIGHT });
  const armZ = PLATE.d + ARM_R + 0.008;
  const riseH = ARM_Y - PLATE.bottom - 0.03;
  const reachL = SCONCE_REACH - armZ;
  const plateGeometry = new BoxGeometry(PLATE.w, PLATE.h, PLATE.d);
  const hangerGeometry = new BoxGeometry(HANGER.w, HANGER.h, HANGER.w);
  const riseGeometry = new CylinderGeometry(ARM_R, ARM_R, riseH, 8);
  const reachGeometry = new CylinderGeometry(ARM_R, ARM_R, reachL, 8).rotateX(Math.PI / 2);
  const shadeGeometry = new CylinderGeometry(SHADE_TOP_R, SHADE_BOTTOM_R, SHADE_H, 32, 1, true);
  const capGeometry = new CircleGeometry(SHADE_TOP_R, 32).rotateX(-Math.PI / 2);
  const glowGeometry = new CircleGeometry(SHADE_BOTTOM_R * 0.75, 32).rotateX(Math.PI / 2);
  disposables.push(
    shadeMaterial,
    armMaterial,
    glowMaterial,
    plateGeometry,
    hangerGeometry,
    riseGeometry,
    reachGeometry,
    shadeGeometry,
    capGeometry,
    glowGeometry,
  );
  const sconce = (parent: Group, x: number) => {
    const at = (mesh: Mesh, px: number, py: number, pz: number) => {
      mesh.position.set(px, py, pz);
      return mesh;
    };
    const light = new SpotLight(SCONCE_LIGHT, SCONCE_INTENSITY, 0, SCONCE_ANGLE, SCONCE_PENUMBRA, 2);
    light.position.set(0, -SHADE_H / 4, SCONCE_REACH);
    light.target.position.set(0, BIN_BASE + 0.2 - SCONCE_Y, BIN_DEPTH * 0.6);
    const fixture = new Group();
    fixture.position.set(x, SCONCE_Y, 0);
    fixture.add(
      at(new Mesh(plateGeometry, shadeMaterial), 0, PLATE.bottom + PLATE.h / 2, PLATE.d / 2),
      at(new Mesh(riseGeometry, armMaterial), 0, ARM_Y - riseH / 2, armZ),
      at(new Mesh(reachGeometry, armMaterial), 0, ARM_Y, armZ + reachL / 2),
      at(new Mesh(hangerGeometry, shadeMaterial), 0, ARM_Y - HANGER.h / 2 + 0.015, SCONCE_REACH),
      at(new Mesh(shadeGeometry, shadeMaterial), 0, 0, SCONCE_REACH),
      at(new Mesh(capGeometry, shadeMaterial), 0, SHADE_H / 2, SCONCE_REACH),
      at(new Mesh(glowGeometry, glowMaterial), 0, -SHADE_H / 4, SCONCE_REACH),
      light,
      light.target,
    );
    parent.add(fixture);
    return light;
  };

  const sleeve = new PlaneGeometry(SLEEVE, SLEEVE);
  const tabGeometry = new PlaneGeometry(TAB_W, TAB_H);
  disposables.push(sleeve, tabGeometry);

  const covers = new Map<string, CanvasTexture>();
  const loading: Promise<unknown>[] = [];
  const coverQueue = limiter(COVER_CONCURRENCY);
  const coverFor = (album: RoomAlbum): CanvasTexture => {
    const cached = covers.get(album.id);
    if (cached) return cached;
    const { ctx, texture } = canvasTexture(COVER_PX, COVER_PX);
    drawPlaceholder(ctx, album);
    covers.set(album.id, texture);
    if (album.cover) {
      const path = album.cover;
      loading.push(coverQueue(async () => decodeImage(await loadCover(path), path))
        .then((image) => {
          ctx.drawImage(image, 0, 0, COVER_PX, COVER_PX);
          if (image instanceof ImageBitmap) image.close();
          texture.needsUpdate = true;
        })
        .catch((error: unknown) => onCoverIssue(album, `${path} couldn't be loaded (${String(error)})`)));
    }
    return texture;
  };

  const albums = shelfOrder(data.albums);
  const backZ = ROOM_DEPTH / 2;
  const stereo = new Group();
  stereo.position.set(STEREO_X, 0, backZ);
  stereo.rotation.y = Math.PI;
  const consoleZ = CONSOLE.d / 2 + BACK_CLEARANCE;
  const consoleBody = CONSOLE.h - TOE_KICK - TOP_THICKNESS;
  box(CONSOLE.w, TOE_KICK, CONSOLE.d - TOE_RECESS, 0, TOE_KICK / 2, consoleZ - TOE_RECESS / 2, toeKick, stereo, disposables);
  box(CONSOLE.w, consoleBody, CONSOLE.d, 0, TOE_KICK + consoleBody / 2, consoleZ, oak, stereo, disposables);
  box(CONSOLE.w + 2 * TOP_OVERHANG, TOP_THICKNESS, CONSOLE.d + TOP_OVERHANG, 0, CONSOLE.h - TOP_THICKNESS / 2, consoleZ + TOP_OVERHANG / 2, oak, stereo, disposables);
  const newest = data.albums.reduce<RoomAlbum | null>((a, b) => (!a || b.purchased > a.purchased ? b : a), null);
  const deck = turntable(disposables, newest ? coverFor(newest) : null);
  deck.position.set(0, CONSOLE.h, consoleZ);
  stereo.add(deck);
  const lamp = saltLamp(disposables);
  lamp.position.set(-CONSOLE_PROP_X, CONSOLE.h, consoleZ);
  lamp.getObjectByName("wall-glow")?.position.setZ(0.005 - consoleZ);
  const cup = mug(disposables);
  cup.position.set(CONSOLE_PROP_X - 0.06, CONSOLE.h, consoleZ + 0.08);
  cup.rotation.y = -2.2;
  const pot = succulent(disposables);
  pot.position.set(CONSOLE_PROP_X + 0.07, CONSOLE.h, consoleZ - 0.07);
  stereo.add(lamp, cup, pot);
  for (const side of [-1, 1]) {
    const tower = speaker(disposables);
    tower.position.set(side * (CONSOLE.w / 2 + SPEAKER_GAP + SPEAKER.w / 2), 0, SPEAKER.d / 2 + BACK_CLEARANCE);
    stereo.add(tower);
  }
  root.add(stereo);
  const door = new Group();
  door.position.set(DOOR.x, 0, backZ);
  door.rotation.y = Math.PI;
  const slab = new MeshStandardMaterial({ color: DOOR.color, roughness: 0.6 });
  const brass = new MeshStandardMaterial({ color: KNOB.color, metalness: 0.9, roughness: 0.3 });
  disposables.push(slab, brass);
  box(DOOR.w, DOOR.h, DOOR.d, 0, DOOR.h / 2, DOOR.d / 2, slab, door, disposables);
  for (const y of [DOOR.h * 0.28, DOOR.h * 0.72]) box(DOOR.w - 0.2, DOOR.h * 0.36, 0.012, 0, y, DOOR.d + 0.006, slab, door, disposables);
  box(DOOR.w + 2 * DOOR.casing, DOOR.casing, 0.02, 0, DOOR.h + DOOR.casing / 2, 0.01, oak, door, disposables);
  for (const side of [-1, 1]) box(DOOR.casing, DOOR.h, 0.02, side * (DOOR.w + DOOR.casing) / 2, DOOR.h / 2, 0.01, oak, door, disposables);
  const knobGeometry = new SphereGeometry(KNOB.r, 16, 12);
  disposables.push(knobGeometry);
  const knob = new Mesh(knobGeometry, brass);
  knob.position.set(DOOR.w / 2 - KNOB.inset, KNOB.y, DOOR.d + KNOB.r);
  door.add(knob);
  root.add(door);
  const wall = new Group();
  const wallDisposables: Disposable[] = [];
  let records: RecordMesh[] = [];
  let shown: RoomAlbum[] = [];
  let placed: Slot[] = [];
  let bins: number[][] = [];
  let lean: number[] = [];
  let lift: number[] = [];
  let browsing: { bin: number; cursor: number } | null = null;
  let hold: number[] = [];
  let held: { point: Vector3; eye: Vector3 } | null = null;

  const tab = (label: string, width: number) => {
    const [w, h] = [Math.round(width * TAB_PX_PER_M), Math.round(TAB_H * TAB_PX_PER_M)];
    const visible = Math.round(TAB_PROTRUDE * TAB_PX_PER_M);
    const { ctx, texture } = canvasTexture(w, h);
    ctx.fillStyle = "#f4f2ec";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#1d1d22";
    const max = visible * 0.8;
    ctx.font = `800 ${max}px system-ui, sans-serif`;
    const size = Math.min(max, (max * (w - 2 * TAB_PAD_PX)) / Math.max(1, ctx.measureText(label).width));
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w / 2, visible / 2);
    const m = new MeshStandardMaterial({ map: texture, roughness: 0.9 });
    wallDisposables.push(m, texture);
    const mesh = new Mesh(tabGeometry, m);
    mesh.scale.x = width / TAB_W;
    return mesh;
  };

  const arrange = () => {
    const layout = wallLayout(albums.length);
    const { cabinets, binsPerCabinet, width } = layout;
    const binned = albums;
    const slots = [...layout.slots];
    shown = [...binned];
    const now = Date.now();
    cabinets.forEach((cabinet, k) => {
      const section = binned.filter((_, i) => Math.floor(layout.slots[i].bin / binsPerCabinet) === k);
      const picks = curate(section, DISPLAYS_PER_CABINET, now);
      slots.push(...displaySlots(cabinet).slice(0, picks.length));
      shown.push(...picks);
    });

    for (const shelf of shelves(cabinets)) {
      const ledge = new Group();
      ledge.position.set(shelf.x, 0, shelf.z);
      ledge.rotation.y = shelf.yaw;
      for (const top of SHELF_TOPS) {
        box(shelf.length, SHELF_THICKNESS, SHELF_DEPTH, 0, top - SHELF_THICKNESS / 2, SHELF_DEPTH / 2, walnut, ledge, wallDisposables);
        box(shelf.length, SHELF_LIP, 0.012, 0, top + SHELF_LIP / 2, SHELF_DEPTH - 0.006, walnut, ledge, wallDisposables);
      }
      wall.add(ledge);
    }
    for (const run of runs(cabinets, width)) {
      const body = new Group();
      body.position.set(run.x, 0, run.z);
      body.rotation.y = run.yaw;
      const length = run.length;
      const part = (w: number, h: number, d: number, x: number, y: number, z: number, material = oak) =>
        box(w, h, d, x, y, z, material, body, wallDisposables);
      const carcass = BIN_BASE - TOE_KICK - TOP_THICKNESS;
      part(length, TOE_KICK, BIN_DEPTH - TOE_RECESS, 0, TOE_KICK / 2, (BIN_DEPTH - TOE_RECESS) / 2, toeKick);
      part(length, carcass, BIN_DEPTH, 0, TOE_KICK + carcass / 2, BIN_DEPTH / 2);
      part(length + 2 * TOP_OVERHANG, TOP_THICKNESS, BIN_DEPTH + TOP_OVERHANG, 0, BIN_BASE - TOP_THICKNESS / 2, (BIN_DEPTH + TOP_OVERHANG) / 2);
      part(length, LIP_HEIGHT, 0.04, 0, BIN_BASE + LIP_HEIGHT / 2, BIN_DEPTH - 0.02);
      const bins = Math.round(length / BIN_PITCH);
      for (let c = 0; c <= bins; c++) {
        part(
          0.02,
          LIP_HEIGHT + DIVIDER_PROUD,
          BIN_DEPTH + DIVIDER_PROUD,
          (c - bins / 2) * BIN_PITCH,
          BIN_BASE + (LIP_HEIGHT + DIVIDER_PROUD) / 2,
          (BIN_DEPTH + DIVIDER_PROUD) / 2,
        );
      }
      const sconces = Math.round((length / width) * SCONCES_PER_CABINET);
      for (let i = 0; i < sconces; i++) {
        wallDisposables.push(sconce(body, ((i + 0.5) / sconces - 0.5) * length));
      }
      wall.add(body);
    }

    records = slots.map((slot, i) => {
      const m = new MeshStandardMaterial({ roughness: 0.55, map: coverFor(shown[i]) });
      wallDisposables.push(m);
      const mesh = new Mesh(sleeve, m);
      mesh.position.set(slot.x, slot.y, slot.z);
      mesh.rotation.set(-slot.tilt, slot.yaw, 0, "YXZ");
      wall.add(mesh);
      return mesh;
    });

    placed = slots;
    lean = slots.map((s) => s.tilt);
    lift = slots.map(() => 0);
    hold = slots.map(() => 0);
    bins = [];
    slots.forEach((s, i) => {
      if (s.kind === "bin") (bins[s.bin] ??= [])[s.depth] = i;
    });

    dividers(binned).forEach(({ index, label }, n) => {
      const slot = slots[index];
      const width = label.length > 1 ? TAB_WORD_W : TAB_W;
      const room = SLEEVE - width - 2 * TAB_INSET;
      const mesh = tab(label, width);
      mesh.rotation.set(-slot.tilt, slot.yaw, 0, "YXZ");
      mesh.position.set(slot.x, slot.y, slot.z);
      mesh.translateX(-SLEEVE / 2 + TAB_INSET + width / 2 + (room * (n % TAB_LANES)) / (TAB_LANES - 1));
      mesh.translateY(SLEEVE / 2 + TAB_PROTRUDE - TAB_H / 2);
      mesh.translateZ(TAB_FRONT);
      wall.add(mesh);
    });
    root.add(wall);
  };
  arrange();

  const up = new Vector3();
  const pose = (i: number, tilt: number, raise: number, mesh: { position: Vector3; rotation: Euler }) => {
    const s = placed[i];
    up.set(0, 1, 0).applyEuler(new Euler(-s.tilt, s.yaw, 0, "YXZ"));
    mesh.position.set(s.x, s.y, s.z).addScaledVector(up, -SLEEVE / 2);
    mesh.rotation.set(-tilt, s.yaw, 0, "YXZ");
    up.set(0, 1, 0).applyEuler(mesh.rotation);
    mesh.position.addScaledVector(up, SLEEVE / 2 + raise);
  };
  const target = (i: number): [number, number] => {
    const s = placed[i];
    if (!browsing || s.kind !== "bin" || s.bin !== browsing.bin) return [s.tilt, 0];
    if (s.depth < browsing.cursor) return [-FLIP_LEAN, 0];
    return [s.tilt, s.depth === browsing.cursor ? LIFT : 0];
  };

  const facing = new Object3D();
  const present = (i: number, h: number) => {
    if (!held) return;
    const mesh = records[i];
    facing.position.copy(held.point);
    facing.lookAt(held.eye);
    mesh.position.lerp(held.point, h);
    mesh.quaternion.slerp(facing.quaternion, h);
  };
  const lit = closeUp((path) => loadCover(path, true));
  let label: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  const dropLabel = () => {
    if (!label) return;
    label.removeFromParent();
    label.geometry.dispose();
    label.material.map?.dispose();
    label.material.dispose();
    label = null;
  };
  const labelFor = (album: RoomAlbum) => {
    const year = album.released ? String(new Date(album.released).getUTCFullYear()) : "";
    const mesh = caption(album.title, [album.artist, year].filter(Boolean).join(" · "));
    mesh.position.set(0, SLEEVE / 2 + LABEL_GAP + LABEL_H / 2, 0.001);
    return mesh;
  };
  const browse = (bin: number | null, cursor = 0): void => {
    const before = browsing && bins[browsing.bin][browsing.cursor];
    browsing = bin === null || !bins[bin] ? null : { bin, cursor: Math.max(0, Math.min(bins[bin].length - 1, cursor)) };
    const now = browsing && bins[browsing.bin][browsing.cursor];
    lit.show(now === null ? null : records[now].material, now === null ? null : shown[now].cover, DETAIL_PX, DETAIL_PX);
    if (now === before && label) return;
    dropLabel();
    if (now === null || !captions) return;
    label = labelFor(shown[now]);
    records[now].add(label);
  };

  return {
    root,
    settled: () => Promise.allSettled(loading),
    pick(raycaster: Raycaster): { album: RoomAlbum; mesh: RecordMesh; bin: number; depth: number } | null {
      const mesh = raycaster.intersectObjects(records, false)[0]?.object as RecordMesh | undefined;
      const i = mesh ? records.indexOf(mesh) : -1;
      const album = shown[i];
      if (!mesh || !album) return null;
      const copy = placed[i].kind === "bin" ? i : shown.findIndex((a, j) => a === album && placed[j].kind === "bin");
      const slot = placed[copy] ?? placed[i];
      return { album, mesh, bin: slot.bin, depth: slot.depth };
    },
    browse,
    step(delta: number): void {
      if (!browsing) return;
      let { bin, cursor } = browsing;
      for (let n = Math.abs(delta); n > 0; n--) {
        cursor += Math.sign(delta);
        if (cursor >= bins[bin].length) [bin, cursor] = bin + 1 < bins.length ? [bin + 1, 0] : [bin, cursor - 1];
        else if (cursor < 0) [bin, cursor] = bin > 0 ? [bin - 1, bins[bin - 1].length - 1] : [bin, 0];
      }
      browse(bin, cursor);
    },
    get browsing(): { bin: number; cursor: number; size: number; album: RoomAlbum; mesh: RecordMesh } | null {
      if (!browsing) return null;
      const list = bins[browsing.bin];
      return { ...browsing, size: list.length, album: shown[list[browsing.cursor]], mesh: records[list[browsing.cursor]] };
    },
    viewpoint(side = 0, distance = VIEW_DISTANCE): { eye: Vector3; look: Vector3 } | null {
      if (!browsing) return null;
      const i = bins[browsing.bin][browsing.cursor];
      const ghost = { position: new Vector3(), rotation: new Euler() };
      pose(i, placed[i].tilt, LIFT, ghost);
      const normal = new Vector3(0, 0, 1).applyEuler(ghost.rotation);
      const look = ghost.position.clone().addScaledVector(new Vector3(1, 0, 0).applyEuler(ghost.rotation), side);
      return { eye: look.clone().addScaledVector(normal, distance), look };
    },
    hold(at: { point: Vector3; eye: Vector3 } | null): void {
      held = at;
    },
    update(dt: number): void {
      const k = 1 - Math.exp(-FLIP_EASE * dt);
      for (let i = 0; i < records.length; i++) {
        if (placed[i].kind !== "bin") continue;
        const [t, l] = target(i);
        const onTop = l > 0;
        records[i].material.depthTest = !onTop;
        records[i].renderOrder = onTop ? 1 : 0;
        const h = held && l > 0 ? 1 : 0;
        if (Math.abs(t - lean[i]) < 1e-4 && Math.abs(l - lift[i]) < 1e-4 && Math.abs(h - hold[i]) < 1e-4) continue;
        lean[i] += (t - lean[i]) * k;
        lift[i] += (l - lift[i]) * k;
        hold[i] += (h - hold[i]) * k;
        pose(i, lean[i], lift[i], records[i]);
        present(i, hold[i]);
      }
    },
    dispose() {
      dropLabel();
      lit.dispose();
      for (const d of [...disposables, ...wallDisposables, ...covers.values()]) d.dispose();
    },
  };
}
