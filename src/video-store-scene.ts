import {
  BoxGeometry,
  type CanvasTexture,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  type Raycaster,
  Object3D,
  RepeatWrapping,
  Shape,
  Vector3,
} from "three";
import { COVER_PX, DETAIL_PX, startLook, LABEL_H, canvasTexture, caption, closeUp, decodeImage, drywall, hue, limiter, metricUVs, wrap } from "./record-room-scene";
import {
  BAY_W,
  CASE,
  FACE_GAP,
  LEDGE_FRONT,
  ROW_UNIT,
  ROW_BASE,
  ROW_PITCH,
  ROWS,
  SHELF_D,
  SIGN_H,
  SIGN_Y,
  STORE_H,
  TELEVISION,
  CATCH_ALL,
  type Title,
  UNIT_H,
  newReleases,
  storeLayout,
  unitOf,
} from "./video-store";

export interface StoreVideo extends Title {
  id: string;
  formats: string[];
  cover: string | null;
  coverIssue?: string;
  tmdb?: string;
}

export interface VideoStoreData {
  videos: StoreVideo[];
}

export const BACKGROUND = "#0b1024";
const EYE_HEIGHT = 1.6;
const ENTRY_GAP = 0.9;
const COVER_W = COVER_PX;
const COVER_H = Math.round(COVER_PX * 1.5);
const COVER_CONCURRENCY = 6;
const PULL = 0.16;
const RAISE = 0.03;
const VIEW_DISTANCE = 0.5;
const PULL_EASE = 12;
const LABEL_GAP = 0.015;
const CARPET_PX = 512;
const CARPET_M = 1.6;
const CARPET_BASE = "#2a1f4a";
const CONFETTI = ["#2ec4b6", "#e83f8c", "#f7c948", "#5b8cff"];
const CEILING_TILE = { u: 0.6, v: 1.2 };
const TROFFER = { w: 0.6, d: 1.2, every: 2.4 };
const TROFFER_LIGHT = "#eef4ff";
const TROFFER_DIM = "#6a7080";
const WALL_COLOR = "#ece6d6";
const BAND = { bottom: UNIT_H + 0.08, top: SIGN_Y + SIGN_H / 2 + 0.06, color: "#1f3f8f" };
const PINSTRIPE = { h: 0.03, color: "#f2c230" };
const BACK_PANEL = "#1d2b5c";
const SHELF_METAL = "#cfd2d6";
const PRICE_STRIP = "#f2c230";
const SIGN_PX_PER_M = 420;
const SECTION_COLORS: Record<string, string> = {
  [CATCH_ALL]: "#f77f00",
  [TELEVISION]: "#2a9d8f",
};
const CASE_BLACK = "#141416";
const CASE_BLURAY = "#1f4fb5";
const WINDOW = { bottom: 0.8, top: 2.3, color: "#0b1a3a" };
const DOOR = { w: 1.0, h: 2.15 };
const NEON = { w: 0.7, h: 0.28, color: "#ff3b5c" };
const COUNTER = { length: 2.0, depth: 0.6, height: 1.0, front: "#7a1f3d", top: "#e8e2d4", fromFront: 1.4, fromWall: 0.8 };
const CRT = { w: 0.46, h: 0.4, d: 0.42, color: "#2b2b2e" };
const CANDY = ["#e63946", "#f4a261", "#2a9d8f", "#e9c46a", "#8338ec", "#ff006e", "#3a86ff", "#06d6a0"];
const AMBIENT = 1.5;
const OVERHEAD = 0.9;
const FLICKER_ODDS = 0.08;
const SHRINK_WRAP_GLOSS = 0.05;

type Disposable = { dispose(): void };
type CaseMesh = Mesh<BoxGeometry, Material[]>;

export const describe = (video: StoreVideo) => {
  const year = video.released ? ` (${new Date(video.released).getUTCFullYear()})` : "";
  return `${video.title}${year}`;
};

const sectionColor = (name: string) => SECTION_COLORS[name] ?? `hsl(${hue(name)} 70% 42%)`;

function carpet(): CanvasTexture {
  const { ctx, texture } = canvasTexture(CARPET_PX, CARPET_PX);
  ctx.fillStyle = CARPET_BASE;
  ctx.fillRect(0, 0, CARPET_PX, CARPET_PX);
  const speckle = ctx.getImageData(0, 0, CARPET_PX, CARPET_PX);
  for (let i = 0; i < speckle.data.length; i += 4) {
    const v = (Math.random() - 0.5) * 22;
    for (let c = 0; c < 3; c++) speckle.data[i + c] += v;
  }
  ctx.putImageData(speckle, 0, 0);
  ctx.lineCap = "round";
  for (let n = 0; n < 90; n++) {
    const color = CONFETTI[n % CONFETTI.length];
    const [x, y] = [Math.random() * CARPET_PX, Math.random() * CARPET_PX];
    const size = 10 + Math.random() * 22;
    const turn = Math.random() * Math.PI * 2;
    for (const dx of [-CARPET_PX, 0, CARPET_PX]) {
      for (const dy of [-CARPET_PX, 0, CARPET_PX]) {
        ctx.save();
        ctx.translate(x + dx, y + dy);
        ctx.rotate(turn);
        ctx.strokeStyle = ctx.fillStyle = color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        if (n % 3 === 0) {
          ctx.moveTo(-size, 0);
          ctx.quadraticCurveTo(-size / 2, -size, 0, 0);
          ctx.quadraticCurveTo(size / 2, size, size, 0);
          ctx.stroke();
        } else if (n % 3 === 1) {
          ctx.moveTo(0, -size / 2);
          ctx.lineTo(size / 2, size / 2);
          ctx.lineTo(-size / 2, size / 2);
          ctx.closePath();
          ctx.stroke();
        } else {
          ctx.arc(0, 0, size / 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function ceilingTile(): CanvasTexture {
  const [w, h] = [128, 256];
  const { ctx, texture } = canvasTexture(w, h);
  const pixels = ctx.createImageData(w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = 226 + Math.random() * 22 - (Math.random() < 0.04 ? 40 : 0);
    pixels.data.set([v, v, v - 4, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.strokeStyle = "#9a9a96";
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, w, h);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

const SIGN_TEXT = 0.45;

function signTexture(label: string, width: number, height: number, background: string): CanvasTexture {
  const [w, h] = [Math.round(width * SIGN_PX_PER_M), Math.round(height * SIGN_PX_PER_M)];
  const { ctx, texture } = canvasTexture(w, h);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = h * 0.05;
  ctx.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
  const text = label.toUpperCase();
  ctx.font = `900 ${h * SIGN_TEXT}px Impact, "Arial Black", system-ui, sans-serif`;
  const size = Math.min(h * SIGN_TEXT, (h * SIGN_TEXT * (w - h * 0.6)) / Math.max(1, ctx.measureText(text).width));
  ctx.font = `900 ${size}px Impact, "Arial Black", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = "#111";
  ctx.strokeText(text, w / 2, h / 2);
  ctx.fillStyle = "#fff";
  ctx.fillText(text, w / 2, h / 2);
  return texture;
}

function neonTexture(text: string): CanvasTexture {
  const [w, h] = [512, 200];
  const { ctx, texture } = canvasTexture(w, h);
  ctx.font = `700 ${h * 0.62}px "Brush Script MT", "Snell Roundhand", cursive`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = NEON.color;
  for (const blur of [40, 20, 8]) {
    ctx.shadowBlur = blur;
    ctx.fillStyle = NEON.color;
    ctx.fillText(text, w / 2, h / 2);
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffe4ea";
  ctx.fillText(text, w / 2, h / 2);
  return texture;
}

function drawPlaceholder(ctx: CanvasRenderingContext2D, video: StoreVideo): void {
  const h = hue(video.title);
  ctx.fillStyle = `hsl(${h} 45% 28%)`;
  ctx.fillRect(0, 0, COVER_W, COVER_H);
  ctx.fillStyle = "#f2efe8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${COVER_W * 0.11}px system-ui, sans-serif`;
  const lines = wrap(ctx, video.title.toUpperCase(), COVER_W * 0.82);
  const lineH = COVER_W * 0.13;
  lines.forEach((line, i) => ctx.fillText(line, COVER_W / 2, COVER_H * 0.4 + (i - (lines.length - 1) / 2) * lineH));
}

export function createVideoStore(
  data: VideoStoreData,
  loadCover: (path: string, full?: boolean) => Promise<ArrayBuffer>,
  onCoverIssue: (video: StoreVideo, issue: string) => void = (video, issue) =>
    console.warn(`Video Store: no cover for ${describe(video)}: ${issue}`),
) {
  for (const video of data.videos) if (video.coverIssue) onCoverIssue(video, video.coverIssue);
  const layout = storeLayout(data.videos);
  const { width, depth } = layout;
  const [halfW, halfD] = [width / 2, depth / 2];
  const root = new Group();
  const disposables: Disposable[] = [];
  const own = <T extends Disposable>(d: T): T => {
    disposables.push(d);
    return d;
  };
  const standard = (color: string, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
    own(new MeshStandardMaterial({ color, roughness: 0.6, ...extra }));
  const block = (w: number, h: number, d: number, material: Material | Material[], parent: Group, x: number, y: number, z: number) => {
    const mesh = new Mesh(own(new BoxGeometry(w, h, d)), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const at = (x: number, z: number, yaw: number) => {
    const g = new Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    root.add(g);
    return g;
  };

  root.add(new HemisphereLight("#f4f7ff", "#5a5266", AMBIENT));
  const overhead = new DirectionalLight("#f4f8ff", OVERHEAD);
  overhead.position.set(0.3, 1, 0.2);
  root.add(overhead);

  const rug = own(carpet());
  const floorGeometry = own(metricUVs(new BoxGeometry(width, 0.02, depth), CARPET_M, CARPET_M));
  const floor = new Mesh(floorGeometry, standard("#ffffff", { map: rug, roughness: 1 }));
  floor.position.y = -0.01;
  root.add(floor);

  const tiles = own(ceilingTile());
  const ceiling = new Mesh(
    own(metricUVs(new BoxGeometry(width, 0.02, depth), CEILING_TILE.u, CEILING_TILE.v)),
    standard("#ffffff", { map: tiles, roughness: 0.95, emissive: "#202024" }),
  );
  ceiling.position.y = STORE_H + 0.01;
  root.add(ceiling);
  const troffers: MeshBasicMaterial[] = [];
  const trofferGeometry = own(new BoxGeometry(TROFFER.w, 0.02, TROFFER.d));
  for (let x = -halfW + TROFFER.every / 2; x < halfW; x += TROFFER.every) {
    for (let z = -halfD + TROFFER.every / 2; z < halfD; z += TROFFER.every) {
      const glow = own(new MeshBasicMaterial({ color: TROFFER_LIGHT }));
      troffers.push(glow);
      const panel = new Mesh(trofferGeometry, glow);
      panel.position.set(x, STORE_H - 0.005, z);
      root.add(panel);
    }
  }
  const flickering = troffers[Math.floor(troffers.length / 2)];

  const { tone, bump } = drywall();
  own(tone);
  own(bump);
  const wallMaterial = standard(WALL_COLOR, { map: tone, bumpMap: bump, bumpScale: 0.4, roughness: 0.95 });
  const bandMaterial = standard(BAND.color, { roughness: 0.8 });
  const stripeMaterial = standard(PINSTRIPE.color, { roughness: 0.6 });
  const walls: [number, number, number][] = [
    [0, -halfD, 0],
    [-halfW, 0, Math.PI / 2],
    [halfW, 0, -Math.PI / 2],
  ];
  for (const [x, z, yaw] of walls) {
    const length = yaw ? depth : width;
    const g = at(x, z, yaw);
    block(length, STORE_H, 0.02, wallMaterial, g, 0, STORE_H / 2, -0.01);
    block(length, BAND.top - BAND.bottom, 0.01, bandMaterial, g, 0, (BAND.top + BAND.bottom) / 2, 0.005);
    block(length, PINSTRIPE.h, 0.012, stripeMaterial, g, 0, BAND.top - PINSTRIPE.h, 0.006);
  }

  const front = at(0, halfD, Math.PI);
  const glass = own(new MeshBasicMaterial({ color: WINDOW.color }));
  const frame = standard("#2a2a2e", { metalness: 0.6, roughness: 0.4 });
  const doorX = -(halfW - DOOR.w / 2 - 0.4);
  const paneLeft = doorX + DOOR.w / 2 + 0.25;
  const paneRight = halfW - 0.3;
  block(width, STORE_H, 0.02, wallMaterial, front, 0, STORE_H / 2, -0.03);
  block(paneRight - paneLeft, WINDOW.top - WINDOW.bottom, 0.01, glass, front, (paneLeft + paneRight) / 2, (WINDOW.top + WINDOW.bottom) / 2, -0.015);
  block(DOOR.w, DOOR.h, 0.01, glass, front, doorX, DOOR.h / 2, -0.015);
  for (const [w, h, x, y] of [
    [DOOR.w + 0.08, 0.05, doorX, DOOR.h],
    [0.05, DOOR.h, doorX - DOOR.w / 2, DOOR.h / 2],
    [0.05, DOOR.h, doorX + DOOR.w / 2, DOOR.h / 2],
    [0.4, 0.04, doorX + DOOR.w / 2 - 0.12, 1.0],
    [paneRight - paneLeft, 0.06, (paneLeft + paneRight) / 2, WINDOW.top],
    [paneRight - paneLeft, 0.06, (paneLeft + paneRight) / 2, WINDOW.bottom],
  ]) {
    block(w, h, 0.04, frame, front, x, y, 0);
  }
  const neon = new Mesh(
    own(new PlaneGeometry(NEON.w, NEON.h)),
    own(new MeshBasicMaterial({ map: own(neonTexture("Open")), transparent: true, side: DoubleSide })),
  );
  neon.position.set(paneLeft + 0.6, WINDOW.top - 0.35, 0.03);
  front.add(neon);

  const cases: CaseMesh[] = [];
  const caseGeometry = own(new BoxGeometry(CASE.w, CASE.h, CASE.d));
  const plastic = {
    black: standard(CASE_BLACK, { roughness: 0.35 }),
    bluray: standard(CASE_BLURAY, { roughness: 0.35 }),
  };
  const covers = new Map<string, MeshStandardMaterial>();
  const loading: Promise<unknown>[] = [];
  const coverQueue = limiter(COVER_CONCURRENCY);
  const coverFor = (video: StoreVideo): MeshStandardMaterial => {
    const cached = covers.get(video.id);
    if (cached) return cached;
    const { ctx, texture } = canvasTexture(COVER_W, COVER_H);
    own(texture);
    drawPlaceholder(ctx, video);
    const material =
      video.watch === "want"
        ? own(new MeshPhysicalMaterial({ color: "#ffffff", map: texture, roughness: 0.4, clearcoat: 1, clearcoatRoughness: SHRINK_WRAP_GLOSS }))
        : standard("#ffffff", { map: texture, roughness: 0.4 });
    covers.set(video.id, material);
    if (video.cover) {
      const path = video.cover;
      loading.push(coverQueue(async () => decodeImage(await loadCover(path), path))
        .then((image) => {
          ctx.drawImage(image, 0, 0, COVER_W, COVER_H);
          if (image instanceof ImageBitmap) image.close();
          texture.needsUpdate = true;
        })
        .catch((error: unknown) => onCoverIssue(video, `${path} couldn't be loaded (${String(error)})`)));
    }
    return material;
  };

  const panel = standard(BACK_PANEL, { roughness: 0.8 });
  const metal = standard(SHELF_METAL, { metalness: 0.3, roughness: 0.5 });
  const price = standard(PRICE_STRIP, { roughness: 0.5 });
  const inner = BAY_W - 0.06;
  const aFrameSide = (() => {
    const { height, slope } = ROW_UNIT;
    const top = height + 0.01;
    const front = SHELF_D + 0.015;
    const shape = new Shape();
    shape.moveTo(0, 0);
    shape.lineTo(front, 0);
    shape.lineTo(front - top * slope, top);
    shape.lineTo(0, top);
    shape.closePath();
    return own(new ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }));
  })();
  const aFrame = (g: Group) => {
    const { rows, base, pitch, height, slope } = ROW_UNIT;
    const lean = Math.atan(slope);
    const faceAt = (y: number) => LEDGE_FRONT - FACE_GAP - y * slope;
    const frontAt = (y: number) => SHELF_D - y * slope;
    block(inner, height / Math.cos(lean), 0.02, panel, g, 0, height / 2, faceAt(height / 2) - 0.01 / Math.cos(lean)).rotation.x = -lean;
    block(inner, base - 0.02, frontAt(base), panel, g, 0, (base - 0.02) / 2, frontAt(base) / 2);
    block(inner, 0.04, frontAt(height), metal, g, 0, height - 0.02, frontAt(height) / 2);
    for (const side of [-1, 1]) {
      const sidePanel = new Mesh(aFrameSide, metal);
      sidePanel.rotation.y = -Math.PI / 2;
      sidePanel.position.x = side > 0 ? BAY_W / 2 : -BAY_W / 2 + 0.03;
      g.add(sidePanel);
    }
    for (let r = 0; r < rows; r++) {
      const y = base + r * pitch;
      const [back, front] = [faceAt(y) - 0.01, frontAt(y)];
      block(inner, 0.02, front - back, metal, g, 0, y - 0.01, (front + back) / 2);
      block(inner, 0.03, 0.01, price, g, 0, y - 0.01, front + 0.005);
    }
  };
  for (const bay of layout.bays) {
    const g = at(bay.x, bay.z, bay.yaw);
    if (unitOf(bay) === ROW_UNIT) {
      aFrame(g);
      continue;
    }
    block(inner, UNIT_H, 0.02, panel, g, 0, UNIT_H / 2, 0.01);
    block(inner, ROW_BASE - 0.02, SHELF_D, panel, g, 0, (ROW_BASE - 0.02) / 2, SHELF_D / 2);
    block(inner, 0.04, SHELF_D, metal, g, 0, UNIT_H - 0.02, SHELF_D / 2);
    for (const side of [-1, 1]) block(0.03, UNIT_H + 0.01, SHELF_D + 0.015, metal, g, (side * (BAY_W - 0.03)) / 2, (UNIT_H + 0.01) / 2, (SHELF_D + 0.015) / 2);
    for (let r = 0; r < ROWS; r++) {
      const y = ROW_BASE + r * ROW_PITCH;
      block(BAY_W - 0.06, 0.02, SHELF_D, metal, g, 0, y - 0.01, SHELF_D / 2);
      block(BAY_W - 0.06, 0.03, 0.01, price, g, 0, y - 0.01, SHELF_D + 0.005);
    }
  }
  for (const g of layout.gondolas) {
    block(g.x1 - g.x0 - 2 * SHELF_D, ROW_UNIT.height, g.z1 - g.z0, panel, root, (g.x0 + g.x1) / 2, ROW_UNIT.height / 2, (g.z0 + g.z1) / 2);
  }
  for (const sign of layout.signs) {
    const g = at(sign.x, sign.z, sign.yaw);
    const color = sectionColor(sign.label);
    const face = standard("#ffffff", { map: own(signTexture(sign.label, sign.width - 0.06, SIGN_H, color)), roughness: 0.5 });
    const edge = standard(color);
    block(sign.width - 0.06, SIGN_H, 0.04, [edge, edge, edge, edge, face, edge], g, 0, sign.y, 0.04);
  }

  layout.slots.forEach((slot, i) => {
    const video = layout.stock[i];
    const shell = video.formats.some((f) => f.toLowerCase() === "blu-ray") ? plastic.bluray : plastic.black;
    const mesh = new Mesh(caseGeometry, [shell, shell, shell, shell, coverFor(video), shell]) as CaseMesh;
    mesh.position.set(slot.x, slot.y, slot.z);
    mesh.rotation.set(-slot.tilt, slot.yaw, 0, "YXZ");
    root.add(mesh);
    cases.push(mesh);
  });

  const picks = newReleases(data.videos);
  const desk = at(-halfW + COUNTER.fromWall + COUNTER.depth / 2, halfD - COUNTER.fromFront, Math.PI / 2);
  const laminate = standard(COUNTER.top, { roughness: 0.4 });
  block(COUNTER.length, COUNTER.height - 0.04, COUNTER.depth, standard(COUNTER.front, { roughness: 0.5 }), desk, 0, (COUNTER.height - 0.04) / 2, 0);
  block(COUNTER.length + 0.04, 0.04, COUNTER.depth + 0.06, laminate, desk, 0, COUNTER.height - 0.02, 0.02);
  block(COUNTER.length, 0.05, 0.01, price, desk, 0, COUNTER.height * 0.7, COUNTER.depth / 2 + 0.005);
  const crt = block(CRT.w, CRT.h, CRT.d, standard(CRT.color, { roughness: 0.5 }), desk, -COUNTER.length / 2 + 0.4, COUNTER.height + CRT.h / 2, -0.05);
  crt.rotation.y = 0.35;
  const screenW = CRT.w * 0.8;
  const screenH = CRT.h * 0.72;
  const screen = new Mesh(own(new PlaneGeometry(screenW, screenH)), own(new MeshBasicMaterial({ color: "#05070a" })));
  screen.position.set(0, 0.02, CRT.d / 2 + 0.001);
  crt.add(screen);
  if (picks[0]) {
    const showing = coverFor(picks[0]);
    const poster = new Mesh(own(new PlaneGeometry(screenH / 1.5, screenH)), own(new MeshBasicMaterial({ map: showing.map })));
    poster.position.z = 0.001;
    screen.add(poster);
  }
  CANDY.forEach((color, k) => {
    const box = block(0.07, 0.12, 0.04, standard(color, { roughness: 0.5 }), desk, COUNTER.length / 2 - 0.15 - k * 0.09, COUNTER.height + 0.06, 0.18);
    box.rotation.x = -0.15;
  });
  const kind = at(-halfW, halfD - COUNTER.fromFront, Math.PI / 2);
  const rewind = standard("#ffffff", { map: own(signTexture("Be Kind, Rewind", 1.1, 0.22, "#1d2b5c")), roughness: 0.5 });
  block(1.1, 0.22, 0.02, rewind, kind, 0, 1.7, 0.02);

  const eyeZ = Math.min(halfD - ENTRY_GAP, layout.walk.zMax);
  const entryX = -doorX;

  const pull = cases.map(() => 0);
  let cursor: number | null = null;
  let label: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  const pose = (i: number, p: number, target: Object3D) => {
    const s = layout.slots[i];
    const out = new Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    target.position.set(s.x, s.y + RAISE * p, s.z).addScaledVector(out, PULL * p);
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
    lit.show(index === null ? null : coverFor(layout.stock[index]), index === null ? null : layout.stock[index].cover, DETAIL_PX, DETAIL_PX * 1.5);
    if (index === null) return;
    const video = layout.stock[index];
    const year = video.released ? String(new Date(video.released).getUTCFullYear()) : "";
    const watch = video.watch === "seen" ? "Seen" : video.watch === "want" ? "Want to see" : "";
    label = caption(video.title, [year, video.kind === "tv show" ? "TV" : video.formats[0] ?? "", watch].filter(Boolean).join(" · "), CASE.w * 2.4);
    label.position.set(0, CASE.h / 2 + LABEL_GAP + LABEL_H / 2, CASE.d / 2 + 0.002);
    cases[index].add(label);
  };

  return {
    root,
    settled: () => Promise.allSettled(loading),
    eye: new Vector3(entryX, EYE_HEIGHT, eyeZ),
    look: new Vector3().copy(startLook({ x: entryX, y: EYE_HEIGHT, z: eyeZ }, 0.002)),
    walk: layout.walk,
    far: Math.max(width, depth) * 3,
    pick(raycaster: Raycaster): { video: StoreVideo; index: number } | null {
      const mesh = raycaster.intersectObjects(cases, false)[0]?.object as CaseMesh | undefined;
      const i = mesh ? cases.indexOf(mesh) : -1;
      if (i < 0) return null;
      return { video: layout.stock[i], index: i };
    },
    browse,
    step(delta: number): void {
      if (cursor === null) return;
      browse(Math.max(0, Math.min(cases.length - 1, cursor + delta)));
    },
    get browsing(): { index: number; video: StoreVideo } | null {
      return cursor === null ? null : { index: cursor, video: layout.stock[cursor] };
    },
    viewpoint(): { eye: Vector3; look: Vector3 } | null {
      if (cursor === null) return null;
      const ghost = new Object3D();
      pose(cursor, 1, ghost);
      const s = layout.slots[cursor];
      const out = new Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
      return { eye: ghost.position.clone().addScaledVector(out, VIEW_DISTANCE), look: ghost.position };
    },
    update(dt: number): void {
      const k = 1 - Math.exp(-PULL_EASE * dt);
      for (let i = 0; i < cases.length; i++) {
        const target = i === cursor ? 1 : 0;
        if (Math.abs(target - pull[i]) < 1e-4) continue;
        pull[i] += (target - pull[i]) * k;
        pose(i, pull[i], cases[i]);
      }
      flickering?.color.set(Math.random() < FLICKER_ODDS ? TROFFER_DIM : TROFFER_LIGHT);
    },
    dispose(): void {
      dropLabel();
      lit.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

export type VideoStore = ReturnType<typeof createVideoStore>;
