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
  shelves,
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

function oakGrain(): CanvasTexture {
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

function metricUVs(geometry: BoxGeometry, uM: number, vM: number): BoxGeometry {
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
    for (const cabinet of cabinets) {
      const body = new Group();
      body.position.set(cabinet.x, 0, cabinet.z);
      body.rotation.y = cabinet.yaw;
      const part = (w: number, h: number, d: number, x: number, y: number, z: number, material = oak) =>
        box(w, h, d, x, y, z, material, body, wallDisposables);
      const carcass = BIN_BASE - TOE_KICK - TOP_THICKNESS;
      part(width, TOE_KICK, BIN_DEPTH - TOE_RECESS, 0, TOE_KICK / 2, (BIN_DEPTH - TOE_RECESS) / 2, toeKick);
      part(width, carcass, BIN_DEPTH, 0, TOE_KICK + carcass / 2, BIN_DEPTH / 2);
      part(width + 2 * TOP_OVERHANG, TOP_THICKNESS, BIN_DEPTH + TOP_OVERHANG, 0, BIN_BASE - TOP_THICKNESS / 2, (BIN_DEPTH + TOP_OVERHANG) / 2);
      part(width, LIP_HEIGHT, 0.04, 0, BIN_BASE + LIP_HEIGHT / 2, BIN_DEPTH - 0.02);
      for (let c = 0; c <= binsPerCabinet; c++) {
        part(
          0.02,
          LIP_HEIGHT + DIVIDER_PROUD,
          BIN_DEPTH + DIVIDER_PROUD,
          (c - binsPerCabinet / 2) * BIN_PITCH,
          BIN_BASE + (LIP_HEIGHT + DIVIDER_PROUD) / 2,
          (BIN_DEPTH + DIVIDER_PROUD) / 2,
        );
      }
      for (let i = 0; i < SCONCES_PER_CABINET; i++) {
        wallDisposables.push(sconce(body, ((i + 0.5) / SCONCES_PER_CABINET - 0.5) * width));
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
