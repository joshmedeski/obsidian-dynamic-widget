import {
  BoxGeometry,
  type BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  type Raycaster,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  ARM_W,
  type Book,
  CASE_D,
  CASE_H,
  DESK_D,
  DESK_H,
  RACK_D,
  RACK_TILT,
  RETURNS,
  ROW_BASE,
  ROW_PITCH,
  ROWS,
  SPECIAL_COLLECTIONS,
  WALL_H,
  armAxis,
  inArm,
  layoutAreaLibrary,
} from "./area-library";
import { DAYS, hashSeed, resolveParents, seededRandom } from "./area-galaxy";
import type { GalaxyData } from "./area-galaxy-scene";
import { LABEL_H, canvasTexture, caption } from "./record-room-scene";

export type AreaLibraryData = GalaxyData & { northText?: string };

export const BACKGROUND = "#0d1218";
const FLOOR = "#3a4350";
const ARM_FLOOR = "#454f5c";
const WALL = "#d9dde2";
const WOOD = "#5a4634";
const DESK = "#c8955c";
const BAMBOO = "#d9a86a";
const COVER = "#2d3a4a";
const DOOR = "#2b3440";
const LECTERN = "#6d5a48";
const PAGE = "#f6f1e6";
const SKY = "#dff1ff";
const DAY = "#e2d3b4";
const ARCHIVED = "#8a8f98";
const LOOSE = "#b5bac4";
const WALL_T = 0.08;
const DOOR_W = 0.9;
const DOOR_H = 2.1;
const LECTERN_H = 1.05;
const LECTERN_TILT = 0.35;
const PAGE_W = 0.24;
const PAGE_H = 0.32;
const PAGE_PX = 1024;
const PAGE_FONT = 24;
const PAGE_LINE = 1.45;
const PAGE_MARGIN = 70;
const HUE_JITTER = 0.035;
const SATURATION_JITTER = 0.15;
const LIGHTNESS_JITTER = 0.17;
const SATURATION = 0.6;
const CLOTH_SHARE = 0.14;
const CLOTH = ["#2b2a28", "#ece3cf", "#6e2a2a", "#23344f", "#2f4a35", "#7a5a3a"];
const GOLD = "#d8b25a";
const CELL_W = 16;
const CELL_H = 128;
const ATLAS_W = 4096;
const ATLAS_MAX_H = 4096;
const PULL = 0.2;
const RAISE = 0.04;
const VIEW_DISTANCE = 0.55;
const PULL_EASE = 12;
const PLAQUE_H = 0.16;
const SIGN_H = 0.6;
const SIGN_LIFT = 0.7;
const TAG_H = 0.045;
const TAG_PROUD = 0.005;
const PLAQUE_PX_PER_M = 400;
const LAYER_LIFT = 0.002;
const AMBIENT = 2;
const SUN = 1.6;

type Disposable = { dispose(): void };

function plaqueTexture(text: string, width: number, height: number, background: string, ink: string) {
  const [w, h] = [Math.max(8, Math.round(width * PLAQUE_PX_PER_M)), Math.max(8, Math.round(height * PLAQUE_PX_PER_M))];
  const { ctx, texture } = canvasTexture(w, h);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${h * 0.6}px system-ui, sans-serif`;
  const size = Math.min(h * 0.6, (h * 0.6 * w * 0.9) / Math.max(1, ctx.measureText(text).width));
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.fillText(text, w / 2, h / 2);
  return texture;
}

const plainText = (markdown: string) =>
  markdown
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .split("\n")
    .map((line) => line.trim().replace(/^[-+]\s+(\[.\]\s*)?/, "• ").replace(/^>\s*/, ""));

function openPages(markdown: string) {
  const w = Math.round((PAGE_PX * PAGE_W) / PAGE_H);
  const pages = [canvasTexture(w, PAGE_PX), canvasTexture(w, PAGE_PX)];
  for (const { ctx } of pages) {
    ctx.fillStyle = PAGE;
    ctx.fillRect(0, 0, w, PAGE_PX);
    ctx.fillStyle = "#26221d";
    ctx.textBaseline = "top";
  }
  const body = `${PAGE_FONT}px Georgia, "Times New Roman", serif`;
  let [page, y] = [0, PAGE_MARGIN];
  const line = (text: string, font: string, size: number) => {
    if (page > 1) return;
    if (y + size > PAGE_PX - PAGE_MARGIN) [page, y] = [page + 1, PAGE_MARGIN];
    if (page > 1) return;
    pages[page].ctx.font = font;
    pages[page].ctx.fillText(text, PAGE_MARGIN, y);
    y += size * PAGE_LINE;
  };
  for (const raw of plainText(markdown)) {
    const heading = raw.match(/^(#+)\s+(.*)/);
    const size = heading ? PAGE_FONT * (heading[1].length === 1 ? 1.6 : 1.25) : PAGE_FONT;
    const font = heading ? `700 ${size}px Georgia, "Times New Roman", serif` : body;
    const text = heading ? heading[2] : raw;
    if (!text) {
      y += PAGE_FONT * 0.6;
      continue;
    }
    if (heading) y += PAGE_FONT * 0.4;
    const ctx = pages[Math.min(page, 1)].ctx;
    ctx.font = font;
    const words = text.split(/\s+/);
    let current = "";
    for (const word of words) {
      if (current && ctx.measureText(`${current} ${word}`).width > w - 2 * PAGE_MARGIN) {
        line(current, font, size);
        current = word;
      } else current = current ? `${current} ${word}` : word;
    }
    line(current, font, size);
  }
  return pages.map((p) => p.texture);
}

function spineAtlas(titles: string[], colors: Color[], seeds: number[]) {
  const columns = ATLAS_W / CELL_W;
  const rows = Math.max(1, Math.ceil(titles.length / columns));
  const cellH = Math.min(CELL_H, Math.floor(ATLAS_MAX_H / rows));
  const { ctx, texture } = canvasTexture(ATLAS_W, rows * cellH);
  const cells = new Float32Array(titles.length * 2);
  ctx.textBaseline = "middle";
  titles.forEach((title, i) => {
    const [x, y] = [(i % columns) * CELL_W, Math.floor(i / columns) * cellH];
    const background = colors[i];
    const ink = background.r * 0.3 + background.g * 0.59 + background.b * 0.11 > 0.45 ? "#1c1a18" : "#f4efe4";
    const style = seeds[i] % 4;
    ctx.fillStyle = `#${background.getHexString()}`;
    ctx.fillRect(x, y, CELL_W, cellH);
    const accent = style === 1 ? GOLD : ink;
    if (style !== 0) {
      ctx.fillStyle = accent;
      ctx.fillRect(x, y + cellH * 0.06, CELL_W, cellH * 0.025);
      ctx.fillRect(x, y + cellH * 0.92, CELL_W, cellH * 0.025);
    }
    const contrast = ink === "#1c1a18" ? "#f4efe4" : "#1c1a18";
    if (style === 3) {
      ctx.fillStyle = ink;
      ctx.fillRect(x + 2, y + cellH * 0.14, CELL_W - 4, cellH * 0.7);
    }
    ctx.save();
    ctx.translate(x + CELL_W / 2, y);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = style === 3 ? contrast : accent;
    ctx.font = `600 ${CELL_W * 0.62}px Georgia, "Times New Roman", serif`;
    ctx.fillText(title, cellH * 0.16, 0, cellH * 0.66);
    ctx.restore();
    cells[i * 2] = x / ATLAS_W;
    cells[i * 2 + 1] = 1 - (y + cellH) / (rows * cellH);
  });
  return { texture, cells, cell: { x: CELL_W / ATLAS_W, y: 1 / rows } };
}

export function createAreaLibrary(data: AreaLibraryData) {
  const library = layoutAreaLibrary(data.areas, data.notes);
  const { hub, start } = library;
  const noteById = new Map(data.notes.map((n) => [n.id, n]));
  const areaByName = new Map(data.areas.map((a) => [a.name, a]));
  const parentOf = resolveParents(data.areas);

  const colorOf = (area: string, root: string): string => {
    if (root === DAYS) return DAY;
    if (root === SPECIAL_COLLECTIONS) return ARCHIVED;
    if (root === RETURNS) return LOOSE;
    const seen = new Set<string>();
    for (let n: string | null = area || root; n !== null && !seen.has(n); n = parentOf.get(n) ?? null) {
      seen.add(n);
      const color = areaByName.get(n)?.color;
      if (color) return color;
    }
    return `hsl(${hashSeed(root) % 360}, 55%, 55%)`;
  };
  const bookColor = (book: Book) => {
    const rand = seededRandom(hashSeed(book.id) + 7);
    const swing = () => (rand() - 0.5) * 2;
    if (rand() < CLOTH_SHARE) return new Color(CLOTH[Math.floor(rand() * CLOTH.length)]).offsetHSL(0, 0, swing() * 0.04);
    const c = new Color(book.root ? colorOf(book.area, book.root) : SKY);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    const s = Math.max(0.05, Math.min(SATURATION, hsl.s + swing() * SATURATION_JITTER));
    return c.setHSL(hsl.h + swing() * HUE_JITTER, s, Math.min(0.85, Math.max(0.12, hsl.l + swing() * LIGHTNESS_JITTER)));
  };

  const root = new Group();
  const disposables: Disposable[] = [];
  const own = <T extends Disposable>(d: T): T => {
    disposables.push(d);
    return d;
  };
  const standard = (color: string, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
    own(new MeshStandardMaterial({ color, roughness: 0.7, ...extra }));
  const add = (geometry: BufferGeometry, material: Material, y = 0) => {
    const mesh = new Mesh(own(geometry), material);
    mesh.position.y = y;
    root.add(mesh);
    return mesh;
  };

  root.add(new HemisphereLight("#eef6ff", "#2a2420", AMBIENT));
  const sun = new DirectionalLight("#fff4e0", SUN);
  sun.position.set(0.3, 1, 0.15);
  root.add(sun);

  const matrix = new Matrix4();
  const quat = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const right = new Vector3(1, 0, 0);
  const tiltQuat = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const box = (into: BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, yaw: number) => {
    quat.setFromAxisAngle(up, yaw);
    into.push(new BoxGeometry(w, h, d).applyMatrix4(matrix.compose(new Vector3(x, y, z), quat, one)));
  };
  const merged = (parts: BufferGeometry[], material: Material) => {
    if (parts.length) add(mergeGeometries(parts), material);
    for (const p of parts) p.dispose();
  };
  const inward = (yaw: number) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const along = (yaw: number) => new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const armYaw = (angle: number) => {
    const { d } = armAxis(angle);
    return Math.atan2(d.x, d.z);
  };

  add(new CircleGeometry(hub, 96).rotateX(-Math.PI / 2), standard(FLOOR, { roughness: 0.3, metalness: 0.2 }));
  const armFloor = standard(ARM_FLOOR, { roughness: 0.3, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const arms = [{ angle: 0, length: library.entry }, ...library.wings];
  const walls: BufferGeometry[] = [];
  const floors: BufferGeometry[] = [];
  const opening = Math.asin(ARM_W / 2 / hub);
  arms.forEach(({ angle, length }, i) => {
    const yaw = armYaw(angle);
    const mid = inArm(angle, start + length / 2, 0);
    box(floors, ARM_W, 0.01, length, mid.x, LAYER_LIFT, mid.z, yaw);
    for (const side of [-1, 1]) {
      const at = inArm(angle, start + length / 2, side * (ARM_W / 2 + WALL_T / 2));
      box(walls, WALL_T, WALL_H, length + WALL_T, at.x, WALL_H / 2, at.z, yaw);
    }
    const end = inArm(angle, start + length + WALL_T / 2, 0);
    box(walls, ARM_W + 2 * WALL_T, WALL_H, WALL_T, end.x, WALL_H / 2, end.z, yaw);
    const next = (arms[i + 1]?.angle ?? 2 * Math.PI) - opening;
    add(new CylinderGeometry(hub, hub, WALL_H, 48, 1, true, -next, next - angle - opening), standard(WALL, { side: DoubleSide, roughness: 0.9 }), WALL_H / 2);
  });
  merged(floors, armFloor);
  merged(walls, standard(WALL, { roughness: 0.9 }));
  const doorAt = inArm(0, start + library.entry - 0.01, 0);
  add(new BoxGeometry(DOOR_W, DOOR_H, 0.02).translate(doorAt.x, DOOR_H / 2, doorAt.z), standard(DOOR, { roughness: 0.5 }));

  const cases: BufferGeometry[] = [];
  for (const section of library.sections) {
    const n = inward(section.yaw);
    const a = along(section.yaw);
    const back = new Vector3(section.x, 0, section.z).addScaledVector(n, 0.01);
    const mid = new Vector3(section.x, 0, section.z).addScaledVector(n, CASE_D / 2);
    box(cases, section.w, CASE_H, 0.02, back.x, CASE_H / 2, back.z, section.yaw);
    for (const side of [-1, 1]) {
      const p = mid.clone().addScaledVector(a, (side * (section.w - 0.02)) / 2);
      box(cases, 0.02, CASE_H, CASE_D, p.x, CASE_H / 2, p.z, section.yaw);
    }
    for (let r = 0; r <= ROWS; r++) {
      const y = r === ROWS ? CASE_H - 0.02 : ROW_BASE + r * ROW_PITCH - 0.01;
      box(cases, section.w - 0.04, 0.02, CASE_D, mid.x, y, mid.z, section.yaw);
    }
  }
  merged(cases, standard(WOOD, { roughness: 0.55 }));
  const { desk } = library;
  const deskParts: BufferGeometry[] = [];
  box(deskParts, desk.w, 0.04, DESK_D, desk.x, DESK_H - 0.02, 0, 0);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(deskParts, 0.05, DESK_H - 0.04, 0.05, desk.x + sx * (desk.w / 2 - 0.05), (DESK_H - 0.04) / 2, sz * (DESK_D / 2 - 0.05), 0);
  merged(deskParts, standard(DESK, { roughness: 0.45 }));

  const rack = new Group();
  rack.position.set(desk.x, desk.rack.y, desk.rack.z);
  rack.rotation.x = -RACK_TILT;
  const bamboo = standard(BAMBOO, { roughness: 0.5 });
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new Mesh(own(new BoxGeometry(w, h, d)), bamboo);
    mesh.position.set(x, y, z);
    rack.add(mesh);
  };
  const frameH = 0.2;
  const rackW = desk.rack.w + 0.06;
  for (const side of [-1, 1]) {
    const x = (side * rackW) / 2;
    bar(0.025, frameH, 0.025, x, frameH / 2 - 0.02, RACK_D / 2);
    bar(0.025, frameH, 0.025, x, frameH / 2 - 0.02, -RACK_D / 2 - 0.02);
    bar(0.025, 0.025, RACK_D + 0.045, x, frameH - 0.02, -0.01);
    bar(0.025, 0.025, RACK_D + 0.045, x, -0.02, -0.01);
  }
  bar(rackW, 0.012, RACK_D + 0.02, 0, -0.007, -0.01);
  bar(rackW, 0.09, 0.012, 0, 0.04, -RACK_D / 2 - 0.02);
  bar(rackW, 0.022, 0.022, 0, 0.04, RACK_D / 2);
  root.add(rack);
  for (const side of [-1, 1]) {
    const leg = new Mesh(own(new BoxGeometry(0.025, desk.rack.y - DESK_H + 0.02, 0.025)), bamboo);
    leg.position.set(desk.x + (side * rackW) / 2, (desk.rack.y + DESK_H) / 2 - 0.01, desk.rack.z);
    root.add(leg);
  }

  const lectern = new Group();
  lectern.position.x = library.lectern;
  const stand = new Mesh(own(new CylinderGeometry(0.08, 0.16, LECTERN_H, 16)), standard(LECTERN));
  stand.position.y = LECTERN_H / 2;
  const top = new Group();
  top.position.set(0, LECTERN_H + 0.02, 0);
  top.rotation.x = LECTERN_TILT;
  const board = new Mesh(own(new BoxGeometry(0.6, 0.03, 0.42)), standard(LECTERN));
  const cover = new Mesh(own(new BoxGeometry(2 * PAGE_W + 0.03, 0.01, PAGE_H + 0.02)), standard(COVER, { roughness: 0.6 }));
  cover.position.y = 0.02;
  top.add(board, cover);
  openPages(data.northText ?? "").forEach((texture, i) => {
    const side = i === 0 ? -1 : 1;
    const block = new Mesh(own(new BoxGeometry(PAGE_W, 0.02, PAGE_H)), standard(PAGE, { roughness: 0.9 }));
    block.position.set((side * PAGE_W) / 2, 0.035, 0);
    block.rotation.z = -side * 0.05;
    const sheet = new Mesh(own(new PlaneGeometry(PAGE_W, PAGE_H).rotateX(-Math.PI / 2)), own(new MeshBasicMaterial({ map: own(texture) })));
    sheet.position.y = 0.0105;
    block.add(sheet);
    top.add(block);
  });
  lectern.add(stand, top);
  root.add(lectern);

  const items = [...library.books, ...library.featured];
  const colors = items.map(bookColor);
  const spines = spineAtlas(items.map((b) => noteById.get(b.id)?.title ?? b.id.replace(/^.*\//, "").replace(/\.md$/, "")), colors, items.map((b) => hashSeed(b.id)));
  own(spines.texture);
  const bookGeometry = own(new BoxGeometry(1, 1, 1));
  bookGeometry.setAttribute("aCell", new InstancedBufferAttribute(spines.cells, 2));
  const body = standard("#ffffff", { roughness: 0.65 });
  const spine = standard("#ffffff", { map: spines.texture, roughness: 0.6 });
  spine.onBeforeCompile = (shader) => {
    shader.uniforms.uCell = { value: spines.cell };
    shader.vertexShader = `attribute vec2 aCell;\nuniform vec2 uCell;\n${shader.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = aCell + uv * uCell;")}`;
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "");
  };
  const books = new InstancedMesh(bookGeometry, [body, body, body, body, spine, body], Math.max(1, items.length));
  books.count = items.length;
  const pose = (i: number, p: number) => {
    const b = items[i];
    const out = inward(b.yaw).multiplyScalar(PULL * p);
    quat.setFromAxisAngle(up, b.yaw).multiply(tiltQuat.setFromAxisAngle(right, -b.tilt * (1 - p)));
    matrix.compose(new Vector3(b.x + out.x, b.y + RAISE * p, b.z + out.z), quat, new Vector3(b.w, b.h, b.d));
    books.setMatrixAt(i, matrix);
  };
  items.forEach((b, i) => {
    pose(i, 0);
    books.setColorAt(i, colors[i]);
  });
  root.add(books);

  const labels: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  const label = (text: string, width: number, height: number, x: number, y: number, z: number, yaw: number, background: string, ink = "#ffffff") => {
    const mesh = new Mesh(
      own(new PlaneGeometry(width, height)),
      own(new MeshBasicMaterial({ map: own(plaqueTexture(text, width, height, background, ink)) })),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    root.add(mesh);
    labels.push(mesh);
  };
  const titleOf = (id: string) => noteById.get(id)?.title ?? id.replace(/\.md$/, "");
  for (const section of library.sections) {
    const at = new Vector3(section.x, 0, section.z).addScaledVector(inward(section.yaw), CASE_D + 0.01);
    label(section.name, section.w * 0.95, PLAQUE_H, at.x, CASE_H + PLAQUE_H, at.z, section.yaw, colorOf(section.name, section.root));
  }
  const signs: Sprite[] = [];
  for (const wing of library.wings) {
    const texture = own(plaqueTexture(wing.name, SIGN_H * 6, SIGN_H, colorOf(wing.name, wing.name), "#ffffff"));
    const sign = new Sprite(own(new SpriteMaterial({ map: texture })));
    const at = inArm(wing.angle, start + wing.length / 2, 0);
    sign.position.set(at.x, WALL_H + SIGN_LIFT, at.z);
    sign.scale.set(SIGN_H * 6, SIGN_H, 1);
    root.add(sign);
    signs.push(sign);
  }
  for (const tag of library.tags) label(tag.name, tag.w - 0.004, TAG_H, tag.x + Math.sin(tag.yaw) * TAG_PROUD, tag.y - TAG_H / 2 - 0.012, tag.z + Math.cos(tag.yaw) * TAG_PROUD, tag.yaw, "#f4efe4", "#1d1d22");
  const see = new Set<object>([...labels, ...signs]);

  const pull = items.map(() => 0);
  const moving = new Set<number>();
  let cursor: number | null = null;
  let tagline: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  const dropCaption = () => {
    if (!tagline) return;
    tagline.removeFromParent();
    tagline.geometry.dispose();
    tagline.material.map?.dispose();
    tagline.material.dispose();
    tagline = null;
  };
  const whereOf = (b: Book) => (b.root ? (b.area === b.root ? b.root : `${b.root} › ${b.area}`) : "Desk");
  const browse = (index: number | null) => {
    if (index === cursor) return;
    if (cursor !== null) moving.add(cursor);
    if (index !== null) moving.add(index);
    dropCaption();
    cursor = index;
    if (index === null) return;
    const b = items[index];
    tagline = caption(titleOf(b.id), whereOf(b));
    const out = inward(b.yaw).multiplyScalar(PULL);
    tagline.position.set(b.x + out.x, b.y + b.h / 2 + RAISE + LABEL_H, b.z + out.z);
    tagline.rotation.y = b.yaw;
    root.add(tagline);
  };

  const v = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z);
  const extent = library.walk.x;

  return {
    root,
    library,
    eye: v(library.eye),
    look: v(library.look),
    overview: { eye: v(library.overview.eye), look: v(library.overview.look) },
    walk: library.walk,
    far: extent * 8,
    settled: () => Promise.resolve(),
    pick(raycaster: Raycaster): { index: number } | { north: string } | null {
      const hit = raycaster.intersectObject(root, true).find((h) => !see.has(h.object) && h.object !== tagline);
      if (!hit) return null;
      if (hit.object === books && hit.instanceId !== undefined) return { index: hit.instanceId };
      const onLectern = hit.object === stand || hit.object.parent === top || hit.object.parent?.parent === top;
      return onLectern && library.north ? { north: library.north } : null;
    },
    pathOf: (index: number) => items[index].id,
    describe: (index: number) => `${titleOf(items[index].id)} · ${whereOf(items[index])}`,
    browse,
    step(delta: number): void {
      if (cursor === null) return;
      browse(Math.max(0, Math.min(items.length - 1, cursor + delta)));
    },
    get browsing(): { index: number; id: string } | null {
      return cursor === null ? null : { index: cursor, id: items[cursor].id };
    },
    viewpoint(): { eye: Vector3; look: Vector3 } | null {
      if (cursor === null) return null;
      const b = items[cursor];
      const n = inward(b.yaw);
      const at = new Vector3(b.x, b.y + RAISE, b.z).addScaledVector(n, PULL);
      return { eye: at.clone().addScaledVector(n, VIEW_DISTANCE), look: at };
    },
    update(dt: number): void {
      const k = 1 - Math.exp(-PULL_EASE * dt);
      for (const i of moving) {
        const target = i === cursor ? 1 : 0;
        pull[i] += (target - pull[i]) * k;
        if (Math.abs(target - pull[i]) < 1e-3) {
          pull[i] = target;
          moving.delete(i);
        }
        pose(i, pull[i]);
      }
      if (moving.size || cursor !== null) books.instanceMatrix.needsUpdate = true;
    },
    dispose(): void {
      dropCaption();
      for (const d of disposables) d.dispose();
      books.dispose();
    },
  };
}

export type AreaLibraryScene = ReturnType<typeof createAreaLibrary>;
