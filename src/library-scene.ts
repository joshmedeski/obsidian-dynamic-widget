import {
  BoxGeometry,
  type CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  type Raycaster,
  RepeatWrapping,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  BACK_PANEL,
  BAY_INNER,
  BAY_PITCH,
  type Book,
  CASE_D,
  CASE_H,
  CROWN,
  FACE_X,
  PLINTH,
  POST,
  ROOM_H,
  ROOM_W,
  ROWS,
  ROW_PITCH,
  SHELF_T,
  TABLE,
  WALL_X,
  libraryLayout,
} from "./library";
import { COVER_PX, DETAIL_PX, startLook, LABEL_H, canvasTexture, caption, closeUp, decodeImage, drywall, hue, limiter, metricUVs, oakGrain, wrap } from "./record-room-scene";
import { fig, plant } from "./record-room-decor";

export interface LibraryBook extends Book {
  id: string;
  cover: string | null;
  coverIssue?: string;
}

export interface LibraryData {
  books: LibraryBook[];
}

export const BACKGROUND = "#cfd8cf";
const EYE_HEIGHT = 1.6;
const EYE_BACK = 0.8;
const WALK_MARGIN = 0.35;
const COVER_W = COVER_PX;
const COVER_H = Math.round(COVER_PX * 1.5);
const SPINE_PX = 384;
const COVER_CONCURRENCY = 6;
const PULL = 0.18;
const RAISE = 0.04;
const VIEW_DISTANCE = 0.55;
const PULL_EASE = 10;
const LABEL_GAP = 0.02;
const PAGES = "#efe6d2";
const COVER_FACE = 4;
const WALNUT = "#6b4a32";
const GRAIN_M = { u: 1.2, v: 0.3 };
const MARBLE_PX = 512;
const MARBLE_M = 2.4;
const MARBLE = { base: [232, 226, 214], vein: "rgba(120, 112, 100, 0.35)" };
const RUG = { w: 3.4, d: 2.8, x: 0.2, z: -0.9, color: [104, 132, 142] };
const SOFA = { length: 2.7, depth: 0.95, x: -0.75, z: -0.9, color: "#d99a22", pillows: ["#8fa3a8", "#e8b53a"] };
const CHAIR = { x: 1.0, z: 0.95, yaw: -2.6, color: "#c9531c", base: "#3a2f28" };
const STONE = "#d8cdb9";
const MEZZ = { y: 2.7, depth: 1.5, slab: 0.22, rail: 1.0 };
const STAIR = { width: 1.0, rise: 0.18, run: 0.27, tread: 0.06 };
const GLASS = { opacity: 0.12, color: "#cfe3e8" };
const MULLION = { w: 0.06, every: 1.2, color: "#2a2a2c" };
const TRANSOMS = [2.6, 4.4];
const DOOR = { w: 1.1, h: 2.3 };
const ENTRY_X = -1.6;
const PLAQUE = { w: 0.6, h: 0.11 };
const GARDEN_GAP = 3.5;
const TREES = 7;
const SUN = { color: "#ffd9a6", intensity: 3.2, from: new Vector3(-9, 8, 3.5), shadow: 2048 };
const AMBIENT = { sky: "#fff4e0", ground: "#6b5a48", intensity: 1.1 };
const LED = "#fff1d0";

type Disposable = { dispose(): void };
type BookMesh = Mesh<BoxGeometry, Material[]>;

export const describe = (book: LibraryBook) => (book.authors.length ? `${book.title} · ${book.authors.join(", ")}` : book.title);

const seeded = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

function marble(): CanvasTexture {
  const { ctx, texture } = canvasTexture(MARBLE_PX, MARBLE_PX);
  const pixels = ctx.createImageData(MARBLE_PX, MARBLE_PX);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = (Math.random() - 0.5) * 8;
    pixels.data.set([MARBLE.base[0] + v, MARBLE.base[1] + v, MARBLE.base[2] + v, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.strokeStyle = MARBLE.vein;
  for (let n = 0; n < 9; n++) {
    ctx.lineWidth = 0.6 + Math.random() * 1.6;
    ctx.beginPath();
    let [x, y] = [Math.random() * MARBLE_PX, 0];
    ctx.moveTo(x, y);
    while (y < MARBLE_PX) {
      x += (Math.random() - 0.4) * 40;
      y += 20 + Math.random() * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(150, 140, 125, 0.5)";
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, MARBLE_PX, MARBLE_PX);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function rugTexture(): CanvasTexture {
  const size = 256;
  const { ctx, texture } = canvasTexture(size, size);
  const pixels = ctx.createImageData(size, size);
  const [r, g, b] = RUG.color;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave = 10 * Math.sin(x / 9 + Math.sin(y / 17) * 2) + (Math.random() - 0.5) * 26;
      pixels.data.set([r + wave, g + wave, b + wave, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.strokeStyle = "rgba(230, 236, 236, 0.55)";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  return texture;
}

function garden(): CanvasTexture {
  const [w, h] = [1024, 512];
  const { ctx, texture } = canvasTexture(w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#e9f1ea");
  sky.addColorStop(0.55, "#bcd2bf");
  sky.addColorStop(1, "#6f8a63");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  for (let n = 0; n < 260; n++) {
    const x = Math.random() * w;
    const y = h * (0.15 + Math.random() * 0.85);
    ctx.fillStyle = `hsla(${95 + Math.random() * 40}, 30%, ${22 + Math.random() * 30}%, 0.55)`;
    ctx.beginPath();
    ctx.ellipse(x, y, 20 + Math.random() * 60, 14 + Math.random() * 40, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return texture;
}

function foliage(seed: number): CanvasTexture {
  const size = 256;
  const { ctx, texture } = canvasTexture(size, size);
  ctx.strokeStyle = "#3d3324";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(size / 2, size);
  ctx.lineTo(size / 2 + 10, size * 0.4);
  ctx.stroke();
  for (let n = 0; n < 420; n++) {
    const a = seeded(seed * 1000 + n) * Math.PI * 2;
    const r = Math.sqrt(seeded(seed * 2000 + n)) * size * 0.42;
    ctx.fillStyle = `hsl(${90 + seeded(seed * 3000 + n) * 40}, 35%, ${20 + seeded(seed * 4000 + n) * 25}%)`;
    ctx.beginPath();
    ctx.ellipse(size / 2 + Math.cos(a) * r, size * 0.42 + Math.sin(a) * r * 0.8, 7, 3.5, a, 0, Math.PI * 2);
    ctx.fill();
  }
  return texture;
}

function luminance([r, g, b]: number[]): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function paintSpine(ctx: CanvasRenderingContext2D, book: LibraryBook, w: number, h: number, rgb: number[]): void {
  ctx.fillStyle = `rgb(${rgb.join(",")})`;
  ctx.fillRect(0, 0, w, h);
  const ink = luminance(rgb) > 150 ? "#1c1a18" : "#f4efe4";
  ctx.fillStyle = ink;
  ctx.fillRect(0, h * 0.05, w, h * 0.008);
  ctx.fillRect(0, h * 0.945, w, h * 0.008);
  ctx.save();
  ctx.translate(w / 2, 0);
  ctx.rotate(Math.PI / 2);
  ctx.textBaseline = "middle";
  const size = Math.min(w * 0.5, 34);
  ctx.font = `700 ${size}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = "left";
  ctx.fillText(book.title, h * 0.08, 0, h * (book.authors.length ? 0.62 : 0.84));
  if (book.authors[0]) {
    ctx.font = `400 ${size * 0.8}px Georgia, serif`;
    ctx.textAlign = "right";
    const last = book.authors[0].split(/\s+/).pop() ?? "";
    ctx.fillText(last.toUpperCase(), h * 0.92, 0, h * 0.2);
  }
  ctx.restore();
}

function paintCover(ctx: CanvasRenderingContext2D, book: LibraryBook, rgb: number[]): void {
  ctx.fillStyle = `rgb(${rgb.join(",")})`;
  ctx.fillRect(0, 0, COVER_W, COVER_H);
  ctx.fillStyle = luminance(rgb) > 150 ? "#1c1a18" : "#f4efe4";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${COVER_W * 0.1}px Georgia, serif`;
  const lines = wrap(ctx, book.title, COVER_W * 0.8);
  lines.forEach((line, i) => ctx.fillText(line, COVER_W / 2, COVER_H * 0.35 + (i - (lines.length - 1) / 2) * COVER_W * 0.12));
  ctx.font = `400 ${COVER_W * 0.07}px Georgia, serif`;
  ctx.fillText(book.authors[0] ?? "", COVER_W / 2, COVER_H * 0.8, COVER_W * 0.85);
}

function placeholderColor(book: LibraryBook): number[] {
  const c = new Color(`hsl(${hue(book.title)}, 35%, 32%)`);
  return [c.r, c.g, c.b].map((v) => Math.round(v * 255));
}

function averageColor(image: CanvasImageSource): number[] {
  const { ctx } = canvasTexture(1, 1);
  ctx.drawImage(image, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b].map((v) => Math.round(v * 0.85));
}

function plaqueTexture(label: string): CanvasTexture {
  const [w, h] = [512, 96];
  const { ctx, texture } = canvasTexture(w, h);
  const brass = ctx.createLinearGradient(0, 0, w, h);
  brass.addColorStop(0, "#c9a467");
  brass.addColorStop(0.5, "#e3c78e");
  brass.addColorStop(1, "#a8834c");
  ctx.fillStyle = brass;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#6f5430";
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = "#3a2a14";
  ctx.font = `600 ${h * 0.5}px Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.toUpperCase(), w / 2, h / 2 + 2);
  return texture;
}

export function createLibrary(
  data: LibraryData,
  loadCover: (path: string, full?: boolean) => Promise<ArrayBuffer>,
  onCoverIssue: (book: LibraryBook, issue: string) => void = (book, issue) =>
    console.warn(`Library: no cover for ${describe(book)}: ${issue}`),
) {
  for (const book of data.books) if (book.coverIssue) onCoverIssue(book, book.coverIssue);
  const layout = libraryLayout(data.books);
  const { roomD: ROOM_D, backZ: BACK_Z, caseLength: CASE_LENGTH, bays: BAYS, bayZ } = layout;
  const [halfW, halfD] = [ROOM_W / 2, ROOM_D / 2];
  const EYE = new Vector3(ENTRY_X, EYE_HEIGHT, halfD - EYE_BACK);
  const root = new Group();
  const disposables: Disposable[] = [];
  const own = <T extends Disposable>(d: T): T => {
    disposables.push(d);
    return d;
  };
  const standard = (color: string, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
    own(new MeshStandardMaterial({ color, roughness: 0.6, ...extra }));
  const block = (w: number, h: number, d: number, material: Material | Material[], parent: Object3D, x: number, y: number, z: number) => {
    const mesh = new Mesh(own(new BoxGeometry(w, h, d)), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const soft = (w: number, h: number, d: number, r: number, material: Material, parent: Object3D, x: number, y: number, z: number) => {
    const mesh = new Mesh(own(new RoundedBoxGeometry(w, h, d, 4, r)), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const disc = (r: number, h: number, material: Material, parent: Object3D, x: number, y: number, z: number) => {
    const mesh = new Mesh(own(new CylinderGeometry(r, r, h, 48)), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const at = (x: number, z: number, yaw: number, parent: Object3D = root) => {
    const g = new Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    parent.add(g);
    return g;
  };
  const noShadow = (mesh: Object3D) => {
    mesh.userData.noShadow = true;
    return mesh;
  };

  root.add(new HemisphereLight(AMBIENT.sky, AMBIENT.ground, AMBIENT.intensity));
  const sun = new DirectionalLight(SUN.color, SUN.intensity);
  sun.position.copy(SUN.from);
  sun.target.position.set(1, 0, -1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SUN.shadow, SUN.shadow);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 35 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  root.add(sun, sun.target);

  const floor = new Mesh(own(metricUVs(new BoxGeometry(ROOM_W, 0.02, ROOM_D), MARBLE_M, MARBLE_M)), standard("#ffffff", { map: own(marble()), roughness: 0.22 }));
  floor.position.y = -0.01;
  root.add(noShadow(floor));
  const rug = block(RUG.w, 0.012, RUG.d, standard("#ffffff", { map: own(rugTexture()), roughness: 1 }), root, RUG.x, 0.006, RUG.z);
  noShadow(rug);

  const { tone, bump } = drywall();
  own(tone);
  own(bump);
  const plaster = standard("#f1ece2", { map: tone, bumpMap: bump, bumpScale: 0.4, roughness: 0.95 });
  const stone = standard(STONE, { map: tone, bumpMap: bump, bumpScale: 1.2, roughness: 0.9 });
  noShadow(block(ROOM_W, 0.02, ROOM_D, standard("#f4f1ea", { roughness: 1, emissive: "#2a2620" }), root, 0, ROOM_H + 0.01, 0));
  noShadow(block(ROOM_W, ROOM_H, 0.02, stone, root, 0, ROOM_H / 2, -halfD - 0.01));
  noShadow(block(ROOM_W, ROOM_H, 0.02, plaster, root, 0, ROOM_H / 2, halfD + 0.01));
  noShadow(block(0.02, ROOM_H, ROOM_D, plaster, root, halfW + 0.01, ROOM_H / 2, 0));

  const steel = standard(MULLION.color, { metalness: 0.6, roughness: 0.4 });
  const glass = own(new MeshStandardMaterial({ color: GLASS.color, transparent: true, opacity: GLASS.opacity, roughness: 0.05, side: DoubleSide, depthWrite: false }));
  const pane = new Mesh(own(new PlaneGeometry(ROOM_D, ROOM_H)), glass);
  pane.position.set(-halfW, ROOM_H / 2, 0);
  pane.rotation.y = Math.PI / 2;
  root.add(noShadow(pane));
  for (let z = -halfD; z <= halfD + 1e-6; z += MULLION.every) block(MULLION.w, ROOM_H, MULLION.w, steel, root, -halfW, ROOM_H / 2, z);
  for (const y of [0.03, ...TRANSOMS, ROOM_H - 0.03]) block(MULLION.w, MULLION.w, ROOM_D, steel, root, -halfW, y, 0);
  const backdrop = new Mesh(own(new PlaneGeometry(ROOM_D * 2, ROOM_H * 2)), own(new MeshBasicMaterial({ map: own(garden()) })));
  backdrop.position.set(-halfW - GARDEN_GAP, ROOM_H * 0.7, 0);
  backdrop.rotation.y = Math.PI / 2;
  root.add(noShadow(backdrop));
  for (let t = 0; t < TREES; t++) {
    const size = 3.5 + seeded(t + 1) * 2.5;
    const tree = new Mesh(
      own(new PlaneGeometry(size, size)),
      standard("#ffffff", { map: own(foliage(t + 1)), alphaTest: 0.5, side: DoubleSide, roughness: 1 }),
    );
    tree.position.set(-halfW - 0.8 - seeded(t + 20) * (GARDEN_GAP - 1.2), size / 2 + seeded(t + 40) * 1.5, -halfD + ((t + 0.5) / TREES) * ROOM_D);
    tree.rotation.y = Math.PI / 2;
    root.add(tree);
  }

  const grain = own(oakGrain());
  const walnut = standard(WALNUT, { map: grain, roughness: 0.55 });
  const wood = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new Mesh(own(metricUVs(new BoxGeometry(w, h, d), GRAIN_M.u, GRAIN_M.v)), walnut);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  const caseMid = BACK_Z + CASE_LENGTH / 2;
  const faceX = FACE_X;
  wood(BACK_PANEL, CASE_H, CASE_LENGTH, WALL_X - BACK_PANEL / 2, CASE_H / 2, caseMid);
  wood(CASE_D, PLINTH, CASE_LENGTH, faceX + CASE_D / 2, PLINTH / 2, caseMid);
  for (let r = 0; r <= ROWS; r++) wood(CASE_D, SHELF_T, CASE_LENGTH, faceX + CASE_D / 2, PLINTH + r * ROW_PITCH + SHELF_T / 2, caseMid);
  const top = PLINTH + ROWS * ROW_PITCH + SHELF_T;
  wood(CASE_D + 0.03, CASE_H - top, CASE_LENGTH + 0.03, faceX + CASE_D / 2 - 0.015, (top + CASE_H) / 2, caseMid);
  for (let i = 0; i <= BAYS; i++) wood(CASE_D, CASE_H, POST, faceX + CASE_D / 2, CASE_H / 2, BACK_Z + i * BAY_PITCH + POST / 2);

  for (const section of layout.sections) {
    const g = at(faceX - 0.021, bayZ(section.bay) + (section.bays * BAY_PITCH - POST) / 2, -Math.PI / 2);
    const face = standard("#ffffff", { map: own(plaqueTexture(section.label)), metalness: 0.5, roughness: 0.35 });
    block(PLAQUE.w, PLAQUE.h, 0.008, face, g, 0, CASE_H - CROWN / 2, 0);
  }

  const pages = standard(PAGES, { roughness: 0.9 });
  const coverQueue = limiter(COVER_CONCURRENCY);
  const loading: Promise<unknown>[] = [];
  const books: BookMesh[] = layout.slots.map((slot, i) => {
    const book = layout.stock[i];
    const spinePx = Math.max(16, Math.round((SPINE_PX * slot.t) / slot.h));
    const spine = canvasTexture(spinePx, SPINE_PX);
    const cover = canvasTexture(COVER_W, COVER_H);
    own(spine.texture);
    own(cover.texture);
    const rgb = placeholderColor(book);
    paintSpine(spine.ctx, book, spinePx, SPINE_PX, rgb);
    paintCover(cover.ctx, book, rgb);
    const back = standard(`rgb(${rgb.join(",")})`, { roughness: 0.6 });
    const materials = [pages, standard("#ffffff", { map: spine.texture, roughness: 0.55 }), pages, pages, standard("#ffffff", { map: cover.texture, roughness: 0.45 }), back];
    const mesh = new Mesh(own(new BoxGeometry(slot.w, slot.h, slot.t)), materials) as BookMesh;
    mesh.position.set(slot.x, slot.y, slot.z);
    mesh.rotation.set(-slot.tilt, slot.yaw, 0, "YXZ");
    root.add(mesh);
    if (book.cover) {
      const path = book.cover;
      loading.push(coverQueue(async () => decodeImage(await loadCover(path), path))
        .then((image) => {
          cover.ctx.drawImage(image, 0, 0, COVER_W, COVER_H);
          const tint = averageColor(image);
          if (image instanceof ImageBitmap) image.close();
          paintSpine(spine.ctx, book, spinePx, SPINE_PX, tint);
          back.color.setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255, "srgb");
          cover.texture.needsUpdate = spine.texture.needsUpdate = true;
        })
        .catch((error: unknown) => onCoverIssue(book, `${path} couldn't be loaded (${String(error)})`)));
    }
    return mesh;
  });

  const mezzFront = BACK_Z + MEZZ.depth;
  const mezzRight = faceX - 0.5;
  const mezzW = mezzRight + halfW;
  const mezzX = (mezzRight - halfW) / 2;
  const slabStone = standard("#e6ded0", { roughness: 0.7 });
  block(mezzW, MEZZ.slab, MEZZ.depth, slabStone, root, mezzX, MEZZ.y - MEZZ.slab / 2, BACK_Z + MEZZ.depth / 2);
  const soffit = wood(mezzW, 0.02, MEZZ.depth - 0.1, mezzX, MEZZ.y - MEZZ.slab - 0.01, BACK_Z + MEZZ.depth / 2 - 0.05);
  noShadow(soffit);
  noShadow(block(mezzW - 0.2, 0.015, 0.03, own(new MeshBasicMaterial({ color: LED })), root, mezzX, MEZZ.y - MEZZ.slab - 0.01, mezzFront - 0.12));
  const railStart = -halfW + STAIR.width + 0.1;
  const railW = mezzRight - railStart;
  noShadow(block(railW, MEZZ.rail, 0.012, glass, root, railStart + railW / 2, MEZZ.y + MEZZ.rail / 2, mezzFront - 0.03));
  block(railW, 0.04, 0.05, steel, root, railStart + railW / 2, MEZZ.y + MEZZ.rail, mezzFront - 0.03);
  noShadow(block(0.012, MEZZ.rail, MEZZ.depth, glass, root, mezzRight - 0.03, MEZZ.y + MEZZ.rail / 2, BACK_Z + MEZZ.depth / 2));

  const door = at(ENTRY_X, halfD - 0.02, Math.PI);
  noShadow(block(DOOR.w, DOOR.h, 0.01, standard("#1d2a2e", { roughness: 0.1, metalness: 0.4 }), door, 0, DOOR.h / 2, 0));
  for (const [w, h, x, y] of [
    [DOOR.w + 0.1, 0.05, 0, DOOR.h],
    [0.05, DOOR.h, -DOOR.w / 2, DOOR.h / 2],
    [0.05, DOOR.h, DOOR.w / 2, DOOR.h / 2],
    [0.03, DOOR.h, 0, DOOR.h / 2],
    [0.03, 0.5, DOOR.w * 0.38, 1.05],
  ]) {
    noShadow(block(w, h, 0.04, steel, door, x, y, 0.01));
  }

  const steps = Math.round(MEZZ.y / STAIR.rise);
  const stairX = -halfW + 0.05 + STAIR.width / 2;
  for (let i = 1; i < steps; i++) {
    block(STAIR.width, STAIR.tread, STAIR.run + 0.03, slabStone, root, stairX, i * STAIR.rise - STAIR.tread / 2, mezzFront + (steps - i) * STAIR.run - STAIR.run / 2);
  }
  const stairFoot = mezzFront + (steps - 1) * STAIR.run;
  const run = stairFoot - mezzFront;
  const stringer = block(0.04, 0.2, Math.hypot(run, MEZZ.y), steel, root, stairX + STAIR.width / 2 - 0.05, MEZZ.y / 2 - 0.12, (stairFoot + mezzFront) / 2);
  stringer.rotation.x = Math.atan2(MEZZ.y, run);
  block(STAIR.width + 0.8, STAIR.rise - 0.02, 0.6, slabStone, root, stairX + 0.4, (STAIR.rise - 0.02) / 2, stairFoot + 0.3);

  const sofaX = SOFA.x;
  const sofa = at(sofaX, SOFA.z, Math.PI / 2);
  const velvet = standard(SOFA.color, { roughness: 0.85 });
  const { length: L, depth: D } = SOFA;
  const legs = standard("#2a2420", { roughness: 0.5 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) disc(0.025, 0.08, legs, sofa, sx * (L / 2 - 0.1), 0.04, sz * (D / 2 - 0.1));
  soft(L, 0.28, D, 0.05, velvet, sofa, 0, 0.22, 0);
  for (const side of [-1, 1]) {
    soft((L - 0.4) / 2 - 0.01, 0.16, D - 0.26, 0.06, velvet, sofa, (side * (L - 0.4)) / 4, 0.43, 0.1);
    soft(0.2, 0.62, D, 0.08, velvet, sofa, side * (L / 2 - 0.1), 0.39, 0);
  }
  soft(L - 0.4, 0.46, 0.24, 0.08, velvet, sofa, 0, 0.59, -(D / 2 - 0.12));
  SOFA.pillows.forEach((color, k) => {
    const pillow = soft(0.42, 0.4, 0.14, 0.06, standard(color, { roughness: 0.9 }), sofa, -L / 2 + 0.5 + k * 0.42, 0.68, -D / 2 + 0.33);
    pillow.rotation.set(-0.25, 0, (k - 0.5) * 0.12);
  });

  const chair = at(CHAIR.x, CHAIR.z, CHAIR.yaw);
  const leather = standard(CHAIR.color, { roughness: 0.55 });
  soft(0.74, 0.14, 0.68, 0.06, leather, chair, 0, 0.42, 0.02).rotation.x = -0.08;
  const chairBack = soft(0.8, 0.78, 0.14, 0.06, leather, chair, 0, 0.78, -0.3);
  chairBack.rotation.x = -0.35;
  for (const side of [-1, 1]) soft(0.12, 0.3, 0.62, 0.05, leather, chair, side * 0.38, 0.56, -0.02);
  const base = standard(CHAIR.base, { metalness: 0.5, roughness: 0.4 });
  disc(0.035, 0.32, base, chair, 0, 0.2, 0);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const leg = block(0.46, 0.03, 0.04, base, chair, Math.cos(a) * 0.23, 0.03, Math.sin(a) * 0.23);
    leg.rotation.y = -a;
  }

  const tableStone = standard(TABLE.color, { roughness: 0.4 });
  disc(TABLE.lower, 0.06, tableStone, root, TABLE.x, 0.13, TABLE.z);
  disc(0.2, TABLE.h, tableStone, root, TABLE.x, TABLE.h / 2, TABLE.z);
  disc(TABLE.top, TABLE.slab, tableStone, root, TABLE.x, TABLE.h, TABLE.z);

  const potted = (g: Group, x: number, z: number, scale: number, yaw: number) => {
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    g.rotation.y = yaw;
    root.add(g);
  };
  potted(fig(disposables), faceX - 0.35, BACK_Z + CASE_LENGTH + 0.45, 1.5, 0.4);
  potted(plant(disposables), -halfW + 0.45, stairFoot + 0.95, 1.3, 1.1);
  potted(fig(disposables), -halfW + 0.45, halfD - 0.6, 1.3, 2.2);
  potted(plant(disposables), -halfW + 0.4, BACK_Z + 0.4, 1.2, 0.3);

  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.receiveShadow = true;
    o.castShadow = !o.userData.noShadow;
  });

  const pad = WALK_MARGIN;
  const solid = [
    { x0: -halfW, x1: -halfW + STAIR.width + 0.85 + pad, z0: mezzFront - pad, z1: stairFoot + 0.6 + pad },
    { x0: sofaX - D / 2 - pad, x1: sofaX + D / 2 + pad, z0: SOFA.z - L / 2 - pad, z1: SOFA.z + L / 2 + pad },
    { x0: CHAIR.x - 0.45 - pad, x1: CHAIR.x + 0.45 + pad, z0: CHAIR.z - 0.45 - pad, z1: CHAIR.z + 0.45 + pad },
    { x0: TABLE.x - TABLE.top - pad, x1: TABLE.x + TABLE.top + pad, z0: TABLE.z - TABLE.top - pad, z1: TABLE.z + TABLE.top + pad },
  ];
  const walk = { x: faceX - pad, zMin: BACK_Z + pad, zMax: halfD - pad, solid };

  const pull = books.map(() => 0);
  let cursor: number | null = null;
  let label: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  const pose = (i: number, p: number, target: Object3D) => {
    const s = layout.slots[i];
    const out = new Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    const lift = s.row < 0 ? RAISE + s.h / 2 : RAISE;
    target.position.set(s.x, s.y + lift * p, s.z).addScaledVector(out, PULL * p);
    target.rotation.set(-s.tilt * (1 - p), s.yaw, 0, "YXZ");
  };
  const dropLabel = () => {
    if (!label) return;
    label.removeFromParent();
    label.geometry.dispose();
    label.material.map?.dispose();
    label.material.dispose();
    label = null;
  };
  const lit = closeUp((path) => loadCover(path, true));
  const browse = (index: number | null) => {
    if (index === cursor) return;
    dropLabel();
    cursor = index;
    lit.show(index === null ? null : (books[index].material as MeshStandardMaterial[])[COVER_FACE], index === null ? null : layout.stock[index].cover, DETAIL_PX, DETAIL_PX * 1.5);
    if (index === null) return;
    const book = layout.stock[index];
    const s = layout.slots[index];
    const year = book.released ? String(new Date(book.released).getUTCFullYear()) : "";
    label = caption(book.title, [book.authors.join(", "), year].filter(Boolean).join(" · "), 0.36);
    label.position.set(0, s.h / 2 + LABEL_GAP + LABEL_H / 2, s.t / 2 + 0.002);
    books[index].add(label);
  };

  return {
    root,
    settled: () => Promise.allSettled(loading),
    eye: EYE.clone(),
    look: new Vector3().copy(startLook(EYE, 0.002)),
    walk,
    far: ROOM_D * 4,
    pick(raycaster: Raycaster): { book: LibraryBook; index: number } | null {
      const mesh = raycaster.intersectObjects(books, false)[0]?.object as BookMesh | undefined;
      const i = mesh ? books.indexOf(mesh) : -1;
      return i < 0 ? null : { book: layout.stock[i], index: i };
    },
    browse,
    step(delta: number): void {
      if (cursor === null) return;
      browse(Math.max(0, Math.min(books.length - 1, cursor + delta)));
    },
    get browsing(): { index: number; book: LibraryBook } | null {
      return cursor === null ? null : { index: cursor, book: layout.stock[cursor] };
    },
    viewpoint(): { eye: Vector3; look: Vector3 } | null {
      if (cursor === null) return null;
      const ghost = new Object3D();
      pose(cursor, 1, ghost);
      const s = layout.slots[cursor];
      const out = new Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
      const look = ghost.position.clone().add(new Vector3(0, LABEL_H, 0));
      return { eye: look.clone().addScaledVector(out, VIEW_DISTANCE), look };
    },
    update(dt: number): void {
      const k = 1 - Math.exp(-PULL_EASE * dt);
      for (let i = 0; i < books.length; i++) {
        const target = i === cursor ? 1 : 0;
        if (Math.abs(target - pull[i]) < 1e-4) continue;
        pull[i] += (target - pull[i]) * k;
        pose(i, pull[i], books[i]);
      }
    },
    dispose(): void {
      dropLabel();
      lit.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

export type Library = ReturnType<typeof createLibrary>;
