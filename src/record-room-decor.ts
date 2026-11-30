import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  type Texture,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
} from "three";
import { seededRandom } from "./area-galaxy";

type Disposable = { dispose(): void };

const PLANT_SEED = 7;
const POT = { top: 0.14, bottom: 0.105, h: 0.32, rim: 0.035 };
const POT_COLOR = "#b5643c";
const SOIL_DEPTH = 0.03;
const SOIL_PX = 128;
const STAND = { h: 0.42, top: 0.025, legR: 0.012, splay: 0.12, legs: 4, color: "#6b4a30" };
const BLADES = 15;
const BLADE_H = [0.55, 1.0];
const BLADE_W = [0.05, 0.075];
const BLADE_LEAN = 0.14;
const BLADE_GREEN = "#2f5a2b";
const BLADE_BAND = "rgba(140, 180, 100, 0.35)";

const FIG_SEED = 11;
const FIG_POT = { top: 0.16, bottom: 0.13, h: 0.36 };
const FIG_POT_COLOR = "#2b2b2d";
const FIG_TRUNK = { r: 0.016, h: 1.25, lean: 0.06 };
const FIG_LEAVES = 38;
const FIG_CROWN = [0.35, 1.0];
const FIG_REACH = [0.04, 0.14];
const FIG_LEAF = [0.17, 0.25];
const FIG_GREEN = "#2e5e2a";
const FIG_VEIN = "rgba(160, 195, 120, 0.8)";
const FIG_TRUNK_COLOR = "#6a5440";

const BODY = { lower: { y: 0.17, r: 0.18 }, upper: { y: 0.4, r: 0.135 } };
const BODY_DEPTH = 0.08;
const BODY_TOP = BODY.upper.y + BODY.upper.r;
const NECK = { w: 0.048, l: 0.46, d: 0.025 };
const HEAD = { w: 0.075, l: 0.17, d: 0.02, tilt: 0.25 };
const SOUND_HOLE = { y: 0.33, r: 0.045 };
const BRIDGE_Y = 0.11;
const STRINGS = 6;
const GUITAR_COLORS = { edge: "#1a120c", neck: "#5a3a22", fretboard: "#1f1510", strings: "#d8d2c4", hanger: "#1c1b1a" };
const HANGER_OUT = 0.06;

export const SPEAKER = { w: 0.26, h: 1.0, d: 0.3 };
const SPEAKER_COLORS = { cabinet: "#1d1c1b", surround: "#111111", cone: "#3a3936", tweeter: "#9a9890" };
const WOOFER = { r: 0.085, surround: 0.012, ys: [0.42, 0.66] };
const TWEETER = { r: 0.024, y: 0.86 };

const SALT = { r: 0.065, stretch: 1.45, base: { w: 0.1, h: 0.035 }, glow: 0.8 };
const SALT_COLORS = { rock: "#f0a073", emissive: "#ff6f30", base: "#3a2a1d", glow: "255, 130, 70" };
const SALT_EMISSIVE = 0.85;
const MUG = { r: 0.04, h: 0.095, wall: 0.004, handle: 0.028, coffee: 0.015 };
const MUG_COLORS = { glaze: "#e9e4d8", coffee: "#2b1a10" };
const SUCCULENT = { potR: 0.05, potH: 0.07, rings: [6, 9, 12], leaf: 0.028 };
const SUCCULENT_COLORS = { pot: "#d8d3c8", leaf: "#7fa38a", tip: "#b98a9a" };

export const TURNTABLE = { w: 0.45, h: 0.09, d: 0.36 };
const PLATTER_R = 0.15;
const LABEL_R = 0.05;
const ARM_L = 0.22;
const ARM_SWING = 0.3;
const TURNTABLE_COLORS = { plinth: "#3a2a1d", platter: "#2b2b2e", vinyl: "#0d0d0f", arm: "#c9c6bf", feet: "#111111" };

function canvas(w: number, h: number) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return { el, ctx: el.getContext("2d") as CanvasRenderingContext2D };
}

function bladeTexture(): CanvasTexture {
  const { el, ctx } = canvas(64, 256);
  ctx.fillStyle = BLADE_GREEN;
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = BLADE_BAND;
  for (let y = 0; y < 256; y += 9 + (y % 7)) {
    ctx.beginPath();
    ctx.ellipse(32, y, 34, 2 + (y % 3), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function soilTexture(rand: () => number): CanvasTexture {
  const { el, ctx } = canvas(SOIL_PX, SOIL_PX);
  const pixels = ctx.createImageData(SOIL_PX, SOIL_PX);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = 0.6 + rand() * 0.4;
    pixels.data.set([52 * v, 38 * v, 28 * v, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  for (let n = 0; n < 160; n++) {
    const shade = rand();
    ctx.fillStyle = shade > 0.8 ? "rgba(150, 130, 105, 0.7)" : "rgba(15, 10, 7, 0.8)";
    ctx.beginPath();
    ctx.arc(rand() * SOIL_PX, rand() * SOIL_PX, 0.6 + rand() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function bladeGeometry(): ShapeGeometry {
  const s = new Shape();
  s.moveTo(0.2, 0);
  s.quadraticCurveTo(-0.05, 0.35, 0.5, 1);
  s.quadraticCurveTo(1.05, 0.35, 0.8, 0);
  s.closePath();
  return new ShapeGeometry(s, 8).translate(-0.5, 0, 0);
}

export function plant(owner: Disposable[]): Group {
  const rand = seededRandom(PLANT_SEED);
  const between = ([a, b]: number[]) => a + (b - a) * rand();
  const group = new Group();
  const potMaterial = new MeshStandardMaterial({ color: POT_COLOR, roughness: 0.85, side: DoubleSide });
  const soilMap = soilTexture(seededRandom(PLANT_SEED + 1));
  const soilMaterial = new MeshStandardMaterial({ map: soilMap, bumpMap: soilMap, bumpScale: 1, roughness: 1 });
  const standMaterial = new MeshStandardMaterial({ color: STAND.color, roughness: 0.6 });
  const map = bladeTexture();
  const bladeMaterial = new MeshStandardMaterial({ map, roughness: 0.55, side: DoubleSide });
  const potGeometry = new CylinderGeometry(POT.top, POT.bottom, POT.h, 32, 1, true);
  const baseGeometry = new CircleGeometry(POT.bottom, 32).rotateX(Math.PI / 2);
  const rimGeometry = new CylinderGeometry(POT.top + 0.012, POT.top + 0.008, POT.rim, 32, 1, true);
  const lipGeometry = new RingGeometry(POT.top, POT.top + 0.012, 32).rotateX(-Math.PI / 2);
  const soilR = POT.top - ((POT.top - POT.bottom) * SOIL_DEPTH) / POT.h;
  const soilGeometry = new CircleGeometry(soilR, 32).rotateX(-Math.PI / 2);
  const standTop = new CylinderGeometry(POT.bottom + 0.035, POT.bottom + 0.035, STAND.top, 32);
  const legLength = STAND.h / Math.cos(STAND.splay);
  const legGeometry = new CylinderGeometry(STAND.legR, STAND.legR * 0.7, legLength, 8);
  const blade = bladeGeometry();
  owner.push(potMaterial, soilMap, soilMaterial, standMaterial, map, bladeMaterial);
  owner.push(potGeometry, baseGeometry, rimGeometry, lipGeometry, soilGeometry, standTop, legGeometry, blade);

  const top = new Mesh(standTop, standMaterial);
  top.position.y = STAND.h - STAND.top / 2;
  group.add(top);
  for (let i = 0; i < STAND.legs; i++) {
    const yaw = ((i + 0.5) / STAND.legs) * Math.PI * 2;
    const leg = new Mesh(legGeometry, standMaterial);
    const out = POT.bottom * 0.8 + (STAND.h / 2) * Math.tan(STAND.splay);
    leg.position.set(Math.sin(yaw) * out, STAND.h / 2, Math.cos(yaw) * out);
    leg.rotation.set(-STAND.splay, yaw, 0, "YXZ");
    group.add(leg);
  }

  const potted = new Group();
  potted.position.y = STAND.h;
  group.add(potted);
  const at = (mesh: Mesh, y: number) => {
    mesh.position.y = y;
    potted.add(mesh);
  };
  at(new Mesh(potGeometry, potMaterial), POT.h / 2);
  at(new Mesh(baseGeometry, potMaterial), 0.001);
  at(new Mesh(rimGeometry, potMaterial), POT.h - POT.rim / 2);
  at(new Mesh(lipGeometry, potMaterial), POT.h);
  at(new Mesh(soilGeometry, soilMaterial), POT.h - SOIL_DEPTH);

  for (let i = 0; i < BLADES; i++) {
    const yaw = (i / BLADES) * Math.PI * 2 + rand() * 0.6;
    const spot = rand() * (POT.top - 0.05);
    const leaf = new Mesh(blade, bladeMaterial);
    potted.add(leaf);
    leaf.scale.set(between(BLADE_W), between(BLADE_H), 1);
    leaf.position.set(Math.sin(yaw) * spot, POT.h - SOIL_DEPTH - 0.005, Math.cos(yaw) * spot);
    leaf.rotation.set(rand() * BLADE_LEAN * (spot / POT.top + 0.3), yaw, 0, "YXZ");
  }
  return group;
}

function sunburst(): CanvasTexture {
  const { el, ctx } = canvas(256, 256);
  const g = ctx.createRadialGradient(128, 256 - 0.2 * 256, 10, 128, 256 - 0.25 * 256, 150);
  g.addColorStop(0, "#f2b45a");
  g.addColorStop(0.45, "#c9752c");
  g.addColorStop(0.8, "#5a2a12");
  g.addColorStop(1, "#1e0f08");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  texture.repeat.set(1 / 0.6, 1 / 0.6);
  texture.offset.set(0.5, 0);
  return texture;
}

function bodyShape(): Shape {
  const halfWidth = (y: number) =>
    Math.max(
      ...[BODY.lower, BODY.upper].map((b) => {
        const d = b.r ** 2 - (y - b.y) ** 2;
        return d > 0 ? Math.sqrt(d) : 0;
      }),
    );
  const bottom = BODY.lower.y - BODY.lower.r;
  const steps = 48;
  const ys = Array.from({ length: steps + 1 }, (_, i) => bottom + ((BODY_TOP - bottom) * i) / steps);
  const s = new Shape();
  s.moveTo(0, bottom);
  for (const y of ys) s.lineTo(halfWidth(y), y);
  for (const y of [...ys].reverse()) s.lineTo(-halfWidth(y), y);
  s.closePath();
  return s;
}

export function guitar(owner: Disposable[]): Group {
  const group = new Group();
  const face = sunburst();
  const faceMaterial = new MeshStandardMaterial({ map: face, roughness: 0.35 });
  const edgeMaterial = new MeshStandardMaterial({ color: GUITAR_COLORS.edge, roughness: 0.4 });
  const neckMaterial = new MeshStandardMaterial({ color: GUITAR_COLORS.neck, roughness: 0.5 });
  const fretMaterial = new MeshStandardMaterial({ color: GUITAR_COLORS.fretboard, roughness: 0.7 });
  const hangerMaterial = new MeshStandardMaterial({ color: GUITAR_COLORS.hanger, metalness: 0.4, roughness: 0.5 });
  const stringMaterial = new LineBasicMaterial({ color: GUITAR_COLORS.strings });
  const bodyGeometry = new ExtrudeGeometry(bodyShape(), {
    depth: BODY_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  }).translate(0, 0, -BODY_DEPTH / 2);
  const holeGeometry = new CircleGeometry(SOUND_HOLE.r, 32);
  const neckGeometry = new BoxGeometry(NECK.w, NECK.l, NECK.d);
  const fretGeometry = new BoxGeometry(NECK.w * 0.92, NECK.l, 0.006);
  const headGeometry = new BoxGeometry(HEAD.w, HEAD.l, HEAD.d);
  const bridgeGeometry = new BoxGeometry(0.1, 0.022, 0.01);
  const plateGeometry = new BoxGeometry(0.06, 0.08, 0.012);
  const prongGeometry = new CylinderGeometry(0.005, 0.005, HANGER_OUT, 8).rotateX(Math.PI / 2);
  const front = BODY_DEPTH / 2 + 0.008;
  const nutY = BODY_TOP + NECK.l;
  const stringPoints: number[] = [];
  for (let i = 0; i < STRINGS; i++) {
    const t = i / (STRINGS - 1) - 0.5;
    stringPoints.push(t * 0.06, BRIDGE_Y, front + 0.008, t * NECK.w * 0.8, nutY, NECK.d / 2 + 0.008);
  }
  const stringGeometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(stringPoints, 3));
  owner.push(
    face,
    faceMaterial,
    edgeMaterial,
    neckMaterial,
    fretMaterial,
    hangerMaterial,
    stringMaterial,
    bodyGeometry,
    holeGeometry,
    neckGeometry,
    fretGeometry,
    headGeometry,
    bridgeGeometry,
    plateGeometry,
    prongGeometry,
    stringGeometry,
  );

  const at = (mesh: Mesh, x: number, y: number, z: number) => {
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  at(new Mesh(bodyGeometry, [faceMaterial, edgeMaterial]), 0, 0, 0);
  at(new Mesh(holeGeometry, fretMaterial), 0, SOUND_HOLE.y, front + 0.001);
  at(new Mesh(bridgeGeometry, fretMaterial), 0, BRIDGE_Y, front + 0.005);
  at(new Mesh(neckGeometry, neckMaterial), 0, BODY_TOP + NECK.l / 2, 0);
  at(new Mesh(fretGeometry, fretMaterial), 0, BODY_TOP + NECK.l / 2, NECK.d / 2 + 0.003);
  const head = at(new Mesh(headGeometry, neckMaterial), 0, nutY + (HEAD.l / 2) * Math.cos(HEAD.tilt), -(HEAD.l / 2) * Math.sin(HEAD.tilt));
  head.rotation.x = -HEAD.tilt;
  group.add(new LineSegments(stringGeometry, stringMaterial));
  at(new Mesh(plateGeometry, hangerMaterial), 0, nutY - 0.03, -NECK.d / 2 - HANGER_OUT);
  for (const side of [-1, 1]) at(new Mesh(prongGeometry, hangerMaterial), side * (NECK.w / 2 + 0.008), nutY - 0.02, -NECK.d / 2 - HANGER_OUT / 2);
  return group;
}

export const GUITAR_HANG_DEPTH = NECK.d / 2 + HANGER_OUT + 0.006;

export function speaker(owner: Disposable[]): Group {
  const group = new Group();
  const cabinet = new MeshStandardMaterial({ color: SPEAKER_COLORS.cabinet, roughness: 0.6 });
  const surround = new MeshStandardMaterial({ color: SPEAKER_COLORS.surround, roughness: 0.9 });
  const cone = new MeshStandardMaterial({ color: SPEAKER_COLORS.cone, roughness: 0.8 });
  const tweeter = new MeshStandardMaterial({ color: SPEAKER_COLORS.tweeter, metalness: 0.8, roughness: 0.3 });
  const boxGeometry = new BoxGeometry(SPEAKER.w, SPEAKER.h, SPEAKER.d);
  const ringGeometry = new RingGeometry(WOOFER.r, WOOFER.r + WOOFER.surround, 32);
  const coneGeometry = new CircleGeometry(WOOFER.r, 32);
  const capGeometry = new CircleGeometry(WOOFER.r * 0.3, 24);
  const tweeterGeometry = new CircleGeometry(TWEETER.r, 24);
  const tweeterRing = new RingGeometry(TWEETER.r, TWEETER.r * 1.6, 24);
  owner.push(cabinet, surround, cone, tweeter, boxGeometry, ringGeometry, coneGeometry, capGeometry, tweeterGeometry, tweeterRing);
  const front = SPEAKER.d / 2;
  const at = (mesh: Mesh, y: number, z: number) => {
    mesh.position.set(0, y, z);
    group.add(mesh);
  };
  at(new Mesh(boxGeometry, cabinet), SPEAKER.h / 2, 0);
  for (const y of WOOFER.ys) {
    at(new Mesh(ringGeometry, surround), y, front + 0.002);
    at(new Mesh(coneGeometry, cone), y, front + 0.001);
    at(new Mesh(capGeometry, surround), y, front + 0.003);
  }
  at(new Mesh(tweeterRing, surround), TWEETER.y, front + 0.002);
  at(new Mesh(tweeterGeometry, tweeter), TWEETER.y, front + 0.001);
  return group;
}

export function turntable(owner: Disposable[], label: Texture | null): Group {
  const group = new Group();
  const plinth = new MeshStandardMaterial({ color: TURNTABLE_COLORS.plinth, roughness: 0.45 });
  const platter = new MeshStandardMaterial({ color: TURNTABLE_COLORS.platter, metalness: 0.6, roughness: 0.4 });
  const vinyl = new MeshStandardMaterial({ color: TURNTABLE_COLORS.vinyl, roughness: 0.25 });
  const labelMaterial = new MeshStandardMaterial({ map: label, color: label ? "#ffffff" : "#b23a2a", roughness: 0.6 });
  const arm = new MeshStandardMaterial({ color: TURNTABLE_COLORS.arm, metalness: 0.9, roughness: 0.25 });
  const feet = new MeshStandardMaterial({ color: TURNTABLE_COLORS.feet, roughness: 0.9 });
  const plinthGeometry = new BoxGeometry(TURNTABLE.w, TURNTABLE.h, TURNTABLE.d);
  const platterGeometry = new CylinderGeometry(PLATTER_R + 0.005, PLATTER_R + 0.005, 0.02, 48);
  const vinylGeometry = new CircleGeometry(PLATTER_R, 48).rotateX(-Math.PI / 2);
  const labelGeometry = new CircleGeometry(LABEL_R, 32).rotateX(-Math.PI / 2);
  const pivotGeometry = new CylinderGeometry(0.018, 0.022, 0.03, 16);
  const armGeometry = new CylinderGeometry(0.004, 0.004, ARM_L, 8).rotateZ(Math.PI / 2);
  const headGeometry = new BoxGeometry(0.03, 0.008, 0.018);
  const footGeometry = new CylinderGeometry(0.02, 0.022, 0.015, 12);
  owner.push(plinth, platter, vinyl, labelMaterial, arm, feet);
  owner.push(plinthGeometry, platterGeometry, vinylGeometry, labelGeometry, pivotGeometry, armGeometry, headGeometry, footGeometry);
  const at = (mesh: Mesh, x: number, y: number, z: number) => {
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const deck = 0.015 + TURNTABLE.h;
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    at(new Mesh(footGeometry, feet), (x * TURNTABLE.w) / 2.4, 0.0075, (z * TURNTABLE.d) / 2.4);
  }
  at(new Mesh(plinthGeometry, plinth), 0, 0.015 + TURNTABLE.h / 2, 0);
  const platterX = -0.04;
  at(new Mesh(platterGeometry, platter), platterX, deck + 0.01, 0);
  at(new Mesh(vinylGeometry, vinyl), platterX, deck + 0.0205, 0);
  at(new Mesh(labelGeometry, labelMaterial), platterX, deck + 0.021, 0);
  const pivot = { x: TURNTABLE.w / 2 - 0.05, z: -TURNTABLE.d / 2 + 0.07 };
  at(new Mesh(pivotGeometry, arm), pivot.x, deck + 0.015, pivot.z);
  const swing = Math.atan2(pivot.z, platterX - pivot.x) - ARM_SWING;
  const along = (d: number) => [pivot.x + d * Math.cos(swing), pivot.z - d * Math.sin(swing)];
  const [armX, armZ] = along(ARM_L / 2);
  at(new Mesh(armGeometry, arm), armX, deck + 0.032, armZ).rotation.y = swing;
  const [tipX, tipZ] = along(ARM_L);
  at(new Mesh(headGeometry, arm), tipX, deck + 0.028, tipZ).rotation.y = swing;
  return group;
}

export function saltLamp(owner: Disposable[]): Group {
  const group = new Group();
  const rockGeometry = new IcosahedronGeometry(SALT.r, 2);
  const pos = rockGeometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v / SALT.r);
    const bumps = 1 + 0.13 * Math.sin(5 * x + 1) * Math.sin(4 * y + 2) * Math.sin(6 * z + 0.5) + 0.07 * Math.sin(11 * x + 7 * z) * Math.cos(9 * y);
    pos.setXYZ(i, x * SALT.r * bumps, y * SALT.r * bumps * SALT.stretch, z * SALT.r * bumps);
  }
  rockGeometry.computeVertexNormals();
  const rock = new MeshStandardMaterial({
    color: SALT_COLORS.rock,
    emissive: SALT_COLORS.emissive,
    emissiveIntensity: SALT_EMISSIVE,
    roughness: 0.65,
    flatShading: true,
  });
  const baseMaterial = new MeshStandardMaterial({ color: SALT_COLORS.base, roughness: 0.6 });
  const baseGeometry = new BoxGeometry(SALT.base.w, SALT.base.h, SALT.base.w);
  const { el, ctx } = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${SALT_COLORS.glow}, 0.35)`);
  g.addColorStop(1, `rgba(${SALT_COLORS.glow}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const glowMap = new CanvasTexture(el);
  glowMap.colorSpace = SRGBColorSpace;
  const glowMaterial = new MeshBasicMaterial({ map: glowMap, transparent: true, blending: AdditiveBlending, depthWrite: false });
  const glowGeometry = new PlaneGeometry(SALT.glow, SALT.glow);
  owner.push(rockGeometry, rock, baseMaterial, baseGeometry, glowMap, glowMaterial, glowGeometry);
  const base = new Mesh(baseGeometry, baseMaterial);
  base.position.y = SALT.base.h / 2;
  const salt = new Mesh(rockGeometry, rock);
  salt.position.y = SALT.base.h + SALT.r * SALT.stretch * 0.9;
  salt.rotation.y = 0.7;
  const glow = new Mesh(glowGeometry, glowMaterial);
  glow.name = "wall-glow";
  glow.position.y = salt.position.y;
  group.add(base, salt, glow);
  return group;
}

export function mug(owner: Disposable[]): Group {
  const group = new Group();
  const glaze = new MeshStandardMaterial({ color: MUG_COLORS.glaze, roughness: 0.3, side: DoubleSide });
  const coffee = new MeshStandardMaterial({ color: MUG_COLORS.coffee, roughness: 0.15 });
  const wallGeometry = new CylinderGeometry(MUG.r, MUG.r * 0.95, MUG.h, 32, 1, true);
  const bottomGeometry = new CircleGeometry(MUG.r * 0.95, 32).rotateX(-Math.PI / 2);
  const coffeeGeometry = new CircleGeometry(MUG.r - MUG.wall, 32).rotateX(-Math.PI / 2);
  const handleGeometry = new TorusGeometry(MUG.handle, 0.006, 8, 24, Math.PI).rotateZ(-Math.PI / 2);
  owner.push(glaze, coffee, wallGeometry, bottomGeometry, coffeeGeometry, handleGeometry);
  const at = (mesh: Mesh, x: number, y: number) => {
    mesh.position.set(x, y, 0);
    group.add(mesh);
  };
  at(new Mesh(wallGeometry, glaze), 0, MUG.h / 2);
  at(new Mesh(bottomGeometry, glaze), 0, 0.002);
  at(new Mesh(coffeeGeometry, coffee), 0, MUG.h - MUG.coffee);
  at(new Mesh(handleGeometry, glaze), MUG.r, MUG.h / 2);
  return group;
}

export function succulent(owner: Disposable[]): Group {
  const group = new Group();
  const pot = new MeshStandardMaterial({ color: SUCCULENT_COLORS.pot, roughness: 0.8 });
  const potGeometry = new CylinderGeometry(SUCCULENT.potR, SUCCULENT.potR * 0.8, SUCCULENT.potH, 24);
  const leafGeometry = new SphereGeometry(1, 12, 8).scale(0.45, 0.18, 1).translate(0, 0, 0.8);
  owner.push(pot, potGeometry, leafGeometry);
  const potMesh = new Mesh(potGeometry, pot);
  potMesh.position.y = SUCCULENT.potH / 2;
  group.add(potMesh);
  const leafColor = new Color(SUCCULENT_COLORS.leaf);
  const tipColor = new Color(SUCCULENT_COLORS.tip);
  SUCCULENT.rings.forEach((count, ring) => {
    const outer = ring / (SUCCULENT.rings.length - 1);
    const material = new MeshStandardMaterial({ color: tipColor.clone().lerp(leafColor, 1 - outer * 0.6), roughness: 0.5 });
    owner.push(material);
    for (let i = 0; i < count; i++) {
      const leaf = new Mesh(leafGeometry, material);
      leaf.scale.setScalar(SUCCULENT.leaf * (0.6 + 0.5 * outer));
      leaf.position.y = SUCCULENT.potH + 0.01 - 0.006 * outer;
      leaf.rotation.set(-(1.1 - 0.9 * outer), ((i + ring * 0.5) / count) * Math.PI * 2, 0, "YXZ");
      group.add(leaf);
    }
  });
  return group;
}

function figLeafTexture(): CanvasTexture {
  const { el, ctx } = canvas(128, 192);
  ctx.fillStyle = FIG_GREEN;
  ctx.fillRect(0, 0, 128, 192);
  ctx.strokeStyle = FIG_VEIN;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(64, 192);
  ctx.lineTo(64, 8);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  for (let y = 170; y > 20; y -= 22) {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(64, y);
      ctx.quadraticCurveTo(64 + side * 30, y - 10, 64 + side * 55, y - 30);
      ctx.stroke();
    }
  }
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function figLeafGeometry(): ShapeGeometry {
  const s = new Shape();
  s.moveTo(0.5, 0);
  s.bezierCurveTo(0.3, 0.05, 0.25, 0.3, 0.3, 0.45);
  s.bezierCurveTo(0.0, 0.6, 0.0, 1.0, 0.5, 1.0);
  s.bezierCurveTo(1.0, 1.0, 1.0, 0.6, 0.7, 0.45);
  s.bezierCurveTo(0.75, 0.3, 0.7, 0.05, 0.5, 0);
  return new ShapeGeometry(s, 10).translate(-0.5, 0, 0);
}

export function fig(owner: Disposable[]): Group {
  const rand = seededRandom(FIG_SEED);
  const between = ([a, b]: number[]) => a + (b - a) * rand();
  const group = new Group();
  const potMaterial = new MeshStandardMaterial({ color: FIG_POT_COLOR, roughness: 0.7, side: DoubleSide });
  const soilMap = soilTexture(seededRandom(FIG_SEED + 1));
  const soilMaterial = new MeshStandardMaterial({ map: soilMap, bumpMap: soilMap, bumpScale: 1, roughness: 1 });
  const trunkMaterial = new MeshStandardMaterial({ color: FIG_TRUNK_COLOR, roughness: 0.9 });
  const leafMap = figLeafTexture();
  const leafMaterial = new MeshStandardMaterial({ map: leafMap, roughness: 0.4, side: DoubleSide });
  const potGeometry = new CylinderGeometry(FIG_POT.top, FIG_POT.bottom, FIG_POT.h, 32, 1, true);
  const baseGeometry = new CircleGeometry(FIG_POT.bottom, 32).rotateX(Math.PI / 2);
  const soilGeometry = new CircleGeometry(FIG_POT.top - 0.005, 32).rotateX(-Math.PI / 2);
  const trunkGeometry = new CylinderGeometry(FIG_TRUNK.r * 0.6, FIG_TRUNK.r, FIG_TRUNK.h, 10).translate(0, FIG_TRUNK.h / 2, 0);
  const leafGeometry = figLeafGeometry();
  owner.push(potMaterial, soilMap, soilMaterial, trunkMaterial, leafMap, leafMaterial);
  owner.push(potGeometry, baseGeometry, soilGeometry, trunkGeometry, leafGeometry);
  const potMesh = new Mesh(potGeometry, potMaterial);
  potMesh.position.y = FIG_POT.h / 2;
  const base = new Mesh(baseGeometry, potMaterial);
  base.position.y = 0.001;
  const soil = new Mesh(soilGeometry, soilMaterial);
  soil.position.y = FIG_POT.h - 0.03;
  const trunk = new Mesh(trunkGeometry, trunkMaterial);
  trunk.position.y = FIG_POT.h - 0.03;
  trunk.rotation.z = FIG_TRUNK.lean;
  group.add(potMesh, base, soil, trunk);
  for (let i = 0; i < FIG_LEAVES; i++) {
    const along = between(FIG_CROWN);
    const yaw = i * 2.4 + rand() * 0.5;
    const reach = between(FIG_REACH) * (1.2 - along * 0.5);
    const leaf = new Mesh(leafGeometry, leafMaterial);
    leaf.scale.setScalar(between(FIG_LEAF) * (1.1 - along * 0.3));
    const height = along * FIG_TRUNK.h;
    leaf.position.set(-Math.sin(FIG_TRUNK.lean) * height + Math.sin(yaw) * reach, FIG_POT.h - 0.03 + height, Math.cos(yaw) * reach);
    leaf.rotation.set(0.5 + rand() * 0.6, yaw, (rand() - 0.5) * 0.4, "YXZ");
    group.add(leaf);
  }
  return group;
}

