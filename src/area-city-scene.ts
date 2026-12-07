import {
  BoxGeometry,
  type BufferGeometry,
  type Camera,
  Color,
  ConeGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  type Raycaster,
  PlaneGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type District, HALL_TOWER, HISTORIC, type Lot, PERMIT_OFFICE, type Rect, layoutCity } from "./area-city";
import { DAYS, hashSeed } from "./area-galaxy";
import type { GalaxyData } from "./area-galaxy-scene";
import { type Panel, textPanel } from "./web-shell";

export type CityData = GalaxyData;

export const BACKGROUND = "#c9d6e3";
const GROUND = "#34373e";
const CONCRETE = "#62656c";
const PLAZA = "#a59d8c";
const HALL = "#efe9dc";
const CROWN = "#ffd36b";
const CIVIC = "#dfe7f2";
const DAY = "#eadcc2";
const ARCHIVED = "#7c808a";
const PERMIT = "#a2a8b3";
const SCAFFOLD = "#d0d4da";
const LABEL_TEXT = "#e6e8ef";
const ZONE_TINT = 0.35;
const DOMAIN_TINT = 0.14;
const LAYER_OFFSET = 2;
const LAYER_LIFT = 0.002;
const AREA_TINT = 0.22;
const LIGHTEN = 0.15;
const LIGHTNESS_JITTER = 0.08;
const HIGHLIGHT = 0.55;
const MIXED_SHARE = 0.12;
const SITE_BUILT = 0.45;
const ROOF_H = 0.35;
const GROUND_MARGIN = 8;
const LABEL_LIFT = 1.5;
const LABEL_ANGLE = 0.035;
const AREA_LABEL_ANGLE = 0.024;
const CAPTION_ANGLE = 0.03;
const CAPTION_GAP = 1;
const SUN = { x: -0.6, y: 1, z: 0.4, intensity: 2.2, map: 4096 };
const FOG_NEAR = 3;
const FOG_FAR = 8;
const ELEVATION = (40 * Math.PI) / 180;
const AZIMUTH = Math.PI / 4;
const HOME_FIT = 0.55;
const FOCUS_FIT = 2.4;
const MIN_FOCUS = 12;

export const viewDirection = new Vector3(
  Math.sin(AZIMUTH) * Math.cos(ELEVATION),
  Math.sin(ELEVATION),
  Math.cos(AZIMUTH) * Math.cos(ELEVATION),
);

export interface Pose {
  target: Vector3;
  distance: number;
}

export type CityScene = ReturnType<typeof createCityScene>;

export function createCityScene(data: CityData) {
  const city = layoutCity(data.areas, data.notes);
  const noteById = new Map(data.notes.map((n) => [n.id, n]));
  const areaByName = new Map(data.areas.map((a) => [a.name, a]));
  const districtByName = new Map(city.districts.map((d) => [d.name, d]));

  const colorOf = (area: string | null, root: string): string => {
    if (root === DAYS) return DAY;
    if (root === HISTORIC) return ARCHIVED;
    if (root === PERMIT_OFFICE) return PERMIT;
    const seen = new Set<string>();
    for (let n: string | null = area ?? root; n !== null && !seen.has(n); n = districtByName.get(n)?.parent ?? null) {
      seen.add(n);
      const color = areaByName.get(n)?.color;
      if (color) return color;
    }
    return `hsl(${hashSeed(root) % 360}, 55%, 62%)`;
  };
  const lotColor = (lot: Lot): Color => {
    if (lot.kind === "civic") return new Color(CIVIC);
    if (lot.kind === "hall") return new Color(HALL);
    const c = new Color(colorOf(lot.area, lot.root)).lerp(new Color("#fff"), LIGHTEN);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    const jitter = ((hashSeed(lot.id) % 1000) / 1000 - 0.5) * 2 * LIGHTNESS_JITTER;
    return c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + jitter)));
  };

  const root = new Group();
  const owned: { geometry: BufferGeometry; material: MeshStandardMaterial | MeshStandardMaterial[] }[] = [];
  const track = <T extends Mesh>(mesh: T) => {
    owned.push(mesh as never);
    return mesh;
  };

  const { bounds } = city;
  const center = new Vector3((bounds.x0 + bounds.x1) / 2, 0, (bounds.z0 + bounds.z1) / 2);
  const plate = (r: Rect, y: number, color: Color, grow = 0) => {
    const g = new PlaneGeometry(r.x1 - r.x0 + grow * 2, r.z1 - r.z0 + grow * 2)
      .rotateX(-Math.PI / 2)
      .translate((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2)
      .toNonIndexed();
    const n = g.getAttribute("position").count;
    g.setAttribute("color", new Float32BufferAttribute(Array.from({ length: n }, () => [color.r, color.g, color.b]).flat(), 3));
    return g;
  };
  const tint = (base: string, d: { name?: string; area?: string; root: string; archived: boolean }, mix: number) =>
    new Color(base).lerp(new Color(colorOf(d.area ?? d.name ?? null, d.root)), d.archived ? mix / 2 : mix);
  const maxDepth = Math.max(0, ...city.districts.map((d) => d.depth));
  const layers: BufferGeometry[][] = Array.from({ length: maxDepth + 3 }, () => []);
  layers[0].push(plate(bounds, 0, new Color(GROUND), GROUND_MARGIN));
  for (const d of city.districts) layers[d.depth + 1].push(plate(d, 0, tint(GROUND, d, d.depth === 0 ? DOMAIN_TINT : AREA_TINT)));
  layers[1].push(plate(city.civic, 0, new Color(PLAZA)));
  layers[maxDepth + 2].push(...city.blocks.map((b) => plate(b, 0, tint(CONCRETE, b, ZONE_TINT), 0.08)));
  layers.forEach((geometries, layer) => {
    if (!geometries.length) return;
    const material = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      polygonOffset: layer > 0,
      polygonOffsetFactor: -layer * LAYER_OFFSET,
      polygonOffsetUnits: -layer * LAYER_OFFSET,
    });
    const mesh = track(new Mesh(mergeGeometries(geometries), material));
    mesh.position.y = layer * LAYER_LIFT;
    mesh.receiveShadow = true;
    mesh.renderOrder = layer;
    root.add(mesh);
    for (const g of geometries) g.dispose();
  });

  const box = new BoxGeometry(1, 1, 1);
  const roof = new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4);
  const solidMaterial = new MeshStandardMaterial({ roughness: 0.75, metalness: 0.05 });
  const lots = city.lots.filter((l) => l.kind !== "hall");
  const houses = lots.filter((l) => l.kind === "house");
  const sites = lots.filter((l) => l.kind === "site");
  const mixed = lots.filter((l) => l.mixed && l.kind !== "house");
  const indexOf = new Map(city.lots.map((l, i) => [l, i]));

  const instanced = (geometry: BufferGeometry, material: MeshStandardMaterial, items: Lot[], shadows = true) => {
    const mesh = track(new InstancedMesh(geometry, material, Math.max(1, items.length)));
    mesh.count = items.length;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.userData.lots = items.map((l) => indexOf.get(l) ?? -1);
    root.add(mesh);
    return mesh;
  };
  const matrix = new Matrix4();
  const quat = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const place = (mesh: InstancedMesh, i: number, lot: Lot, y0: number, y1: number, grow = 1) => {
    quat.setFromAxisAngle(up, lot.yaw);
    matrix.compose(new Vector3(lot.x, (y0 + y1) / 2, lot.z), quat, new Vector3(lot.width * grow, y1 - y0, lot.depth * grow));
    mesh.setMatrixAt(i, matrix);
  };
  const bodyTop = (lot: Lot) =>
    lot.kind === "site" ? lot.height * SITE_BUILT : lot.mixed && lot.kind !== "house" ? lot.height * (1 - MIXED_SHARE) : lot.height;

  const solids = instanced(box, solidMaterial, lots);
  const baseColors = lots.map(lotColor);
  lots.forEach((lot, i) => {
    place(solids, i, lot, 0, bodyTop(lot));
    solids.setColorAt(i, baseColors[i]);
  });

  const caps = instanced(box, solidMaterial, mixed);
  mixed.forEach((lot, i) => {
    place(caps, i, lot, bodyTop(lot), lot.height, 1.02);
    caps.setColorAt(i, new Color(colorOf(lot.mixed, lot.mixed ?? "")).lerp(new Color("#fff"), LIGHTEN));
  });

  const roofs = instanced(roof, solidMaterial, houses);
  houses.forEach((lot, i) => {
    place(roofs, i, lot, lot.height, lot.height + ROOF_H, 1.1);
    roofs.setColorAt(i, new Color(colorOf(lot.area, lot.root)).multiplyScalar(0.6));
  });

  const scaffold = instanced(box, new MeshStandardMaterial({ color: SCAFFOLD, wireframe: true }), sites, false);
  sites.forEach((lot, i) => place(scaffold, i, lot, 0, lot.height, 1.04));

  const hallLot = city.lots.find((l) => l.kind === "hall");
  const hall = new Group();
  if (hallLot) {
    const h = hallLot.height;
    const parts: [BufferGeometry, string, number, number][] = [
      [new BoxGeometry(hallLot.width, h * 0.08, hallLot.width), HALL, h * 0.04, 0],
      [new BoxGeometry(hallLot.width * HALL_TOWER, h * 0.8, hallLot.width * HALL_TOWER), HALL, h * 0.4, 0],
      [new ConeGeometry(hallLot.width * HALL_TOWER * Math.SQRT1_2, h * 0.2, 4).rotateY(Math.PI / 4), CROWN, h * 0.9, 0.3],
    ];
    for (const [geometry, color, y, glow] of parts) {
      const mesh = track(new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: glow })));
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.lot = indexOf.get(hallLot);
      hall.add(mesh);
    }
  }
  root.add(hall);

  root.add(new HemisphereLight("#dfeaff", "#4a443c", 1.3));
  const sun = new DirectionalLight("#fff1dc", SUN.intensity);
  sun.position.set(SUN.x, SUN.y, SUN.z).multiplyScalar(city.radius * 1.5).add(center);
  sun.target.position.copy(center);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SUN.map, SUN.map);
  const reach = city.radius + GROUND_MARGIN;
  let shadowScale = 0;
  const fitShadow = (scale: number) => {
    if (scale === shadowScale) return;
    shadowScale = scale;
    const r = reach * scale;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: scale, far: city.radius * 4 * scale });
    sun.shadow.camera.updateProjectionMatrix();
  };
  fitShadow(1);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  root.add(sun, sun.target);

  const inside = (d: District, name: string | null) => {
    for (let n = name; n !== null; n = districtByName.get(n)?.parent ?? null) if (n === d.name) return true;
    return false;
  };
  const membersOf = (d: District) => city.lots.filter((l) => l.root === d.root && (d.depth === 0 || inside(d, l.area)));
  const labels = new Map<Panel, District>();
  for (const d of city.districts.filter((x) => x.depth <= 1)) {
    const top = Math.max(0, ...membersOf(d).map((l) => l.height));
    const panel = textPanel([{ text: d.name, color: LABEL_TEXT, weight: 600 }], colorOf(d.name, d.root));
    panel.material.opacity = 1;
    panel.position.set((d.x0 + d.x1) / 2, top + LABEL_LIFT, (d.z0 + d.z1) / 2);
    panel.visible = d.depth === 0;
    labels.set(panel, d);
    root.add(panel);
  }
  const reveal = (rootName: string | null) => {
    for (const [panel, d] of labels) panel.visible = d.depth === 0 ? rootName === null || d.root !== rootName : d.root === rootName;
  };

  const pickable: Object3D[] = [solids, caps, roofs, scaffold, ...hall.children];
  const pick = (raycaster: Raycaster): { label: District } | { lot: number } | null => {
    const label = raycaster.intersectObjects([...labels.keys()].filter((p) => p.visible), false)[0];
    if (label) return { label: labels.get(label.object as Panel) as District };
    const hit = raycaster.intersectObjects(pickable, false)[0];
    if (!hit) return null;
    const lot = hit.instanceId !== undefined ? (hit.object.userData.lots as number[])[hit.instanceId] : (hit.object.userData.lot as number);
    return lot === undefined || lot < 0 ? null : { lot };
  };

  let lit: number | null = null;
  const solidIndex = new Map(lots.map((l, i) => [indexOf.get(l) ?? -1, i]));
  const highlight = (index: number | null) => {
    if (index === lit) return;
    for (const [i, mix] of [
      [lit, 0],
      [index, HIGHLIGHT],
    ] as const) {
      const s = i === null ? undefined : solidIndex.get(i);
      if (s === undefined) continue;
      solids.setColorAt(s, baseColors[s].clone().lerp(new Color("#fff"), mix));
    }
    if (solids.instanceColor) solids.instanceColor.needsUpdate = true;
    lit = index;
  };

  let caption: Panel | null = null;
  const showCaption = (index: number | null) => {
    if (caption) {
      root.remove(caption);
      caption.material.map?.dispose();
      caption.material.dispose();
      caption = null;
    }
    if (index === null) return;
    const lot = city.lots[index];
    caption = textPanel([{ text: titleOf(index), color: LABEL_TEXT, weight: 600 }], "#fff");
    caption.material.opacity = 1;
    caption.position.set(lot.x, lot.height + ROOF_H + CAPTION_GAP, lot.z);
    root.add(caption);
  };

  const titleOf = (index: number) => noteById.get(city.lots[index].id)?.title ?? city.lots[index].id;
  const describe = (index: number) => {
    const lot = city.lots[index];
    const where = lot.kind === "hall" ? "City Hall" : lot.kind === "civic" ? "Civic center" : (lot.area ?? lot.root);
    const mixedIn = lot.mixed ? ` × ${lot.mixed}` : "";
    return `${titleOf(index)} · ${where}${mixedIn}`;
  };

  const home = (fov: number, aspect: number): Pose => {
    reveal(null);
    return { target: center.clone(), distance: (city.radius * HOME_FIT) / Math.tan((fov * Math.PI) / 360) / Math.min(1, aspect) };
  };
  const focus = (d: District): Pose => {
    reveal(d.root);
    const members = membersOf(d);
    if (!members.length) return { target: new Vector3(), distance: city.radius };
    const target = new Vector3(
      members.reduce((s, l) => s + l.x, 0) / members.length,
      0,
      members.reduce((s, l) => s + l.z, 0) / members.length,
    );
    const spread = Math.max(...members.map((l) => Math.hypot(l.x - target.x, l.z - target.z)));
    return { target, distance: Math.max(MIN_FOCUS, spread * FOCUS_FIT) };
  };
  const poseCamera = (pose: Pose) => pose.target.clone().addScaledVector(viewDirection, pose.distance);

  const cameraAt = new Vector3();
  const panelAt = new Vector3();
  const cameraQuat = new Quaternion();
  const rootQuat = new Quaternion();
  const update = (camera: Camera) => {
    camera.getWorldPosition(cameraAt);
    camera.getWorldQuaternion(cameraQuat);
    root.getWorldQuaternion(rootQuat);
    const scale = root.scale.x;
    fitShadow(scale);
    const size = (panel: Panel, angle: number) => {
      panel.getWorldPosition(panelAt);
      const h = (cameraAt.distanceTo(panelAt) * angle) / scale;
      panel.scale.set(h * (panel.userData.aspect as number), h, 1);
      panel.quaternion.copy(rootQuat).invert().multiply(cameraQuat);
    };
    for (const [panel, d] of labels) size(panel, d.depth === 0 ? LABEL_ANGLE : AREA_LABEL_ANGLE);
    if (caption) size(caption, CAPTION_ANGLE);
  };

  const fog = new Fog(BACKGROUND, city.radius * FOG_NEAR, city.radius * FOG_FAR);

  return {
    root,
    city,
    fog,
    far: city.radius * FOG_FAR * 1.5,
    pick,
    highlight,
    showCaption,
    titleOf,
    describe,
    pathOf: (index: number) => city.lots[index].id,
    home,
    focus,
    poseCamera,
    update,
    dispose: () => {
      showCaption(null);
      for (const panel of labels.keys()) {
        panel.material.map?.dispose();
        panel.material.dispose();
      }
      for (const { geometry, material } of owned) {
        geometry.dispose();
        for (const m of [material].flat()) m.dispose();
      }
      sun.shadow.map?.dispose();
    },
  };
}
