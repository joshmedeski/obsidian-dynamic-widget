import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  type Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  SpotLight,
  type Texture,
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
  WALLS,
  FRONT_EDGE,
  LIP_HEIGHT,
  ROOM_DEPTH,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  type RecordInfo,
  SLEEVE,
  WALL_Z,
  binLabels,
  sortByArtist,
  curate,
  displaySlots,
  wallLayout,
} from "./record-room";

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
export const EYE = { x: 0, y: 1.2, z: FRONT_EDGE + CABINET_LENGTH };
export const LOOK = { x: 0, y: EYE.y - 0.0015, z: EYE.z - 0.01 };
export const CAMERA_FAR = ROOM_DEPTH * 3;
export const COVER_PX = 256;
const COVER_CONCURRENCY = 6;
const TAB_W = 0.09;
const TAB_H = 0.07;
const TAB_PROTRUDE = 0.05;
const FIXTURE_COLOR = "#8f98a3";
const SHELF_COLOR = "#6b4f36";
const AMBIENT = 0.55;
const DRYWALL_PX = 128;
const DRYWALL_TILE_M = 0.5;
const DRYWALL_BUMP = 0.6;
const CEILING_COLOR = "#e9e5dc";
const CEILING_GLOW = "#1e1c19";
const SCONCE_Y = 2.12;
const SCONCE_TOP_R = 0.13;
const SCONCE_BOTTOM_R = 0.17;
const SCONCE_H = 0.13;
const SCONCE_COLOR = "#3b2f24";
const SCONCE_LIGHT = "#ffcf8a";
const SCONCE_INTENSITY = 4;
const SCONCE_ANGLE = 0.9;
const SCONCE_PENUMBRA = 0.7;

function drywall(): { tone: CanvasTexture; bump: CanvasTexture } {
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

export const describe = (album: RoomAlbum) => (album.artist ? `${album.title} · ${album.artist}` : album.title);

function hue(value: string): number {
  let h = 0;
  for (const c of value) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function wrap(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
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

function canvasTexture(width: number, height: number): { ctx: CanvasRenderingContext2D; texture: CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { ctx: canvas.getContext("2d") as CanvasRenderingContext2D, texture };
}

export async function decodeImage(bytes: ArrayBuffer, path: string): Promise<CanvasImageSource> {
  const blob = new Blob([bytes], { type: path.toLowerCase().endsWith(".svg") ? "image/svg+xml" : "" });
  try {
    return await createImageBitmap(blob, { resizeWidth: COVER_PX, resizeHeight: COVER_PX, resizeQuality: "high" });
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

function limiter(concurrency: number) {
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
  loadCover: (path: string) => Promise<ArrayBuffer>,
  onCoverIssue: (album: RoomAlbum, issue: string) => void = (album, issue) =>
    console.warn(`Record Room: no cover for ${describe(album)}: ${issue}`),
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
    color: string,
    parent: Group,
    owner: Disposable[],
  ) => {
    const geometry = new BoxGeometry(w, h, d);
    const material = new MeshStandardMaterial({ color, roughness: 0.85 });
    owner.push(geometry, material);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const [halfW, halfD] = [ROOM_WIDTH / 2, ROOM_DEPTH / 2];
  box(ROOM_WIDTH, 0.02, ROOM_DEPTH, 0, -0.01, 0, "#3b3a40", root, disposables);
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

  for (const w of WALLS) {
    const ledge = new Group();
    ledge.position.set(w.x, 0, w.z);
    ledge.rotation.y = w.yaw;
    for (const top of SHELF_TOPS) {
      box(w.length, SHELF_THICKNESS, SHELF_DEPTH, 0, top - SHELF_THICKNESS / 2, SHELF_DEPTH / 2, SHELF_COLOR, ledge, disposables);
      box(w.length, SHELF_LIP, 0.012, 0, top + SHELF_LIP / 2, SHELF_DEPTH - 0.006, SHELF_COLOR, ledge, disposables);
    }
    root.add(ledge);
  }

  const shadeMaterial = new MeshStandardMaterial({ color: SCONCE_COLOR, metalness: 0.6, roughness: 0.45, side: DoubleSide });
  const glowMaterial = new MeshBasicMaterial({ color: SCONCE_LIGHT });
  const shadeGeometry = new CylinderGeometry(SCONCE_TOP_R, SCONCE_BOTTOM_R, SCONCE_H, 24, 1, true, -Math.PI / 2, Math.PI);
  const capGeometry = new CircleGeometry(SCONCE_TOP_R, 24, Math.PI, Math.PI).rotateX(-Math.PI / 2);
  const glowGeometry = new CircleGeometry(SCONCE_BOTTOM_R * 0.92, 24, 0, Math.PI).rotateX(Math.PI / 2);
  disposables.push(shadeMaterial, glowMaterial, shadeGeometry, capGeometry, glowGeometry);
  const sconce = (parent: Group) => {
    const shade = new Mesh(shadeGeometry, shadeMaterial);
    const cap = new Mesh(capGeometry, shadeMaterial);
    cap.position.y = SCONCE_H / 2;
    const glow = new Mesh(glowGeometry, glowMaterial);
    glow.position.y = -SCONCE_H / 2 + 0.01;
    const light = new SpotLight(SCONCE_LIGHT, SCONCE_INTENSITY, 0, SCONCE_ANGLE, SCONCE_PENUMBRA, 2);
    light.position.set(0, -SCONCE_H / 2, SCONCE_BOTTOM_R / 2);
    light.target.position.set(0, BIN_BASE + 0.2 - SCONCE_Y, BIN_DEPTH * 0.6);
    const fixture = new Group();
    fixture.position.y = SCONCE_Y;
    fixture.add(shade, cap, glow, light, light.target);
    parent.add(fixture);
    return light;
  };

  const sleeve = new PlaneGeometry(SLEEVE, SLEEVE);
  const tabGeometry = new PlaneGeometry(TAB_W, TAB_H);
  disposables.push(sleeve, tabGeometry);

  const covers = new Map<string, CanvasTexture>();
  const coverQueue = limiter(COVER_CONCURRENCY);
  const coverFor = (album: RoomAlbum): CanvasTexture => {
    const cached = covers.get(album.id);
    if (cached) return cached;
    const { ctx, texture } = canvasTexture(COVER_PX, COVER_PX);
    drawPlaceholder(ctx, album);
    covers.set(album.id, texture);
    if (album.cover) {
      const path = album.cover;
      void coverQueue(async () => decodeImage(await loadCover(path), path))
        .then((image) => {
          ctx.drawImage(image, 0, 0, COVER_PX, COVER_PX);
          if (image instanceof ImageBitmap) image.close();
          texture.needsUpdate = true;
        })
        .catch((error: unknown) => onCoverIssue(album, `${path} couldn't be loaded (${String(error)})`));
    }
    return texture;
  };

  const albums = sortByArtist(data.albums);
  const wall = new Group();
  const wallDisposables: Disposable[] = [];
  let records: RecordMesh[] = [];
  let shown: RoomAlbum[] = [];

  const tab = (label: string) => {
    const { ctx, texture } = canvasTexture(192, 150);
    ctx.fillStyle = "#f4f2ec";
    ctx.fillRect(0, 0, 192, 150);
    ctx.fillStyle = "#1d1d22";
    ctx.font = "800 64px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 96, 80);
    const m = new MeshStandardMaterial({ map: texture, roughness: 0.9 });
    wallDisposables.push(m, texture);
    return new Mesh(tabGeometry, m);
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

    for (const cabinet of cabinets) {
      const body = new Group();
      body.position.set(cabinet.x, 0, cabinet.z);
      body.rotation.y = cabinet.yaw;
      const part = (w: number, h: number, d: number, x: number, y: number, z: number) =>
        box(w, h, d, x, y, z, FIXTURE_COLOR, body, wallDisposables);
      part(width, BIN_BASE, BIN_DEPTH, 0, BIN_BASE / 2, BIN_DEPTH / 2);
      part(width, LIP_HEIGHT, 0.04, 0, BIN_BASE + LIP_HEIGHT / 2, BIN_DEPTH - 0.02);
      for (let c = 0; c <= binsPerCabinet; c++) {
        part(0.02, LIP_HEIGHT, BIN_DEPTH, (c - binsPerCabinet / 2) * BIN_PITCH, BIN_BASE + LIP_HEIGHT / 2, BIN_DEPTH / 2);
      }
      wallDisposables.push(sconce(body));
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

    const labels = binLabels(slots, shown);
    for (const slot of slots) {
      if (slot.kind !== "bin" || slot.depth !== 0) continue;
      const mesh = tab(labels[slot.bin]);
      mesh.rotation.set(-slot.tilt, slot.yaw, 0, "YXZ");
      mesh.position.set(slot.x, slot.y, slot.z);
      mesh.translateX(-SLEEVE / 2 + TAB_W / 2 + 0.02);
      mesh.translateY(SLEEVE / 2 + TAB_PROTRUDE - TAB_H / 2);
      mesh.translateZ(-0.008);
      wall.add(mesh);
    }
    root.add(wall);
  };
  arrange();

  return {
    root,
    pick(raycaster: Raycaster): { album: RoomAlbum; mesh: RecordMesh } | null {
      const mesh = raycaster.intersectObjects(records, false)[0]?.object as RecordMesh | undefined;
      const album = mesh ? shown[records.indexOf(mesh)] : undefined;
      return mesh && album ? { album, mesh } : null;
    },
    dispose() {
      for (const d of [...disposables, ...wallDisposables, ...covers.values()]) d.dispose();
    },
  };
}
