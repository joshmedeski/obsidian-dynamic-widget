import { type App, normalizePath } from "obsidian";
import { Color, type Object3D, PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, type Vector3Like, WebGLRenderer } from "three";
import { collectAreaLibraryData, collectGalaxyData } from "./area-galaxy-data";
import {
  BACKGROUND as GALAXY_BACKGROUND,
  INTRO_SECONDS,
  LABEL_STAGGER_MS,
  SKY_DISTANCE,
  createGalaxyScene,
  homePose,
  readableOnSky,
} from "./area-galaxy-scene";
import { BACKGROUND as CITY_BACKGROUND, createCityScene } from "./area-city-scene";
import { BACKGROUND as AREA_LIBRARY_BACKGROUND, createAreaLibrary } from "./area-library-scene";
import { POSTER_PREFIX } from "./collections";
import type { Collections } from "./collections-data";
import type { CoverCache } from "./cover-cache";
import { collectLibraryData } from "./library-data";
import { BACKGROUND as LIBRARY_BACKGROUND, createLibrary } from "./library-scene";
import { collectRecordRoomData } from "./record-room-data";
import { BACKGROUND as RECORD_BACKGROUND, CAMERA_FAR, EYE, LOOK, createRecordRoom } from "./record-room-scene";
import { BACKGROUND as VIDEO_BACKGROUND, createVideoStore } from "./video-store-scene";

const SHOT = { w: 960, h: 480, fov: 60, quality: 0.85 };
const GALAXY = { fov: 55, fit: 1.2, edge: 0.04, settleMs: 500, font: "600 15px system-ui, sans-serif", shadow: 6 };

interface Room {
  root: Object3D;
  eye: Vector3Like;
  look: Vector3Like;
  far: number;
  background: string;
  shadows: boolean;
  settled(): Promise<unknown>;
  dispose(): void;
}

export const shotPath = (pluginDir: string, name: string) => normalizePath(`${pluginDir}/.cache/shots/${name}.jpg`);

const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", SHOT.quality)).then((jpeg) => {
    if (!jpeg) throw new Error("toBlob returned null");
    return jpeg.arrayBuffer();
  });

export async function shootGalaxy(app: App, pluginDir: string): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SHOT.w, SHOT.h, false);
  renderer.setClearColor(GALAXY_BACKGROUND);
  const galaxyScene = createGalaxyScene(collectGalaxyData(app), renderer);
  try {
    const { galaxy, sky } = galaxyScene;
    galaxyScene.replayIntro();
    const grown = INTRO_SECONDS * 1000 + LABEL_STAGGER_MS * galaxy.clusters.length + GALAXY.settleMs;
    await new Promise((resolve) => window.setTimeout(resolve, grown));
    galaxyScene.tick(false);
    const scene = new Scene();
    scene.add(sky, galaxyScene.root);
    const pose = homePose(galaxy.radius * GALAXY.fit, GALAXY.fov, SHOT.w / SHOT.h, GALAXY.edge, "centred");
    const camera = new PerspectiveCamera(GALAXY.fov, SHOT.w / SHOT.h, 0.5, galaxy.radius * (SKY_DISTANCE + 7));
    camera.position.copy(pose.camera);
    camera.lookAt(pose.target);
    camera.updateMatrixWorld();
    const shown = galaxyScene.labelClusters.filter((c) => galaxyScene.labelShown(c));
    const tips = shown.map((c) => {
      const a = galaxyScene.labelAnchor(c);
      return new Vector3(a.x, a.y, a.z).project(camera);
    });
    if (tips.length) {
      const mid = (pick: (v: Vector3) => number) => (Math.min(...tips.map(pick)) + Math.max(...tips.map(pick))) / 2;
      const half = camera.position.distanceTo(pose.target) * Math.tan((GALAXY.fov * Math.PI) / 360);
      const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(up, mid((v) => v.y) * half).addScaledVector(right, mid((v) => v.x) * half * camera.aspect);
      camera.updateMatrixWorld();
    }
    sky.position.copy(camera.position);
    renderer.render(scene, camera);

    const canvas = activeDocument.createElement("canvas");
    [canvas.width, canvas.height] = [SHOT.w, SHOT.h];
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(renderer.domElement, 0, 0);
    ctx.font = GALAXY.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = GALAXY.shadow;
    const at = new Vector3();
    for (const cluster of shown) {
      const a = galaxyScene.labelAnchor(cluster);
      at.set(a.x, a.y, a.z).project(camera);
      if (at.z >= 1) continue;
      ctx.fillStyle = readableOnSky(galaxyScene.colorOf(cluster.name));
      ctx.fillText(galaxyScene.areaLabel(cluster.name), ((at.x + 1) / 2) * SHOT.w, ((1 - at.y) / 2) * SHOT.h);
    }
    await app.vault.adapter.writeBinary(shotPath(pluginDir, "galaxy"), await toJpeg(canvas));
  } finally {
    galaxyScene.dispose();
    renderer.dispose();
  }
}

export async function shootRooms(app: App, pluginDir: string, covers: CoverCache, collections: Collections): Promise<void> {
  const load = async (path: string) => {
    if (path.startsWith(POSTER_PREFIX)) return collections.poster(path);
    const file = app.vault.getFileByPath(path);
    if (!file) throw new Error(`No cover at ${path}`);
    return covers.get(file);
  };
  const videos = await collections.videoStoreData();
  const rooms: [string, () => Room | Promise<Room>][] = [
    [
      "records",
      () => {
        const room = createRecordRoom(collectRecordRoomData(app), load);
        return { ...room, eye: EYE, look: LOOK, far: CAMERA_FAR, background: RECORD_BACKGROUND, shadows: false };
      },
    ],
    ["videos", () => ({ ...createVideoStore(videos, load), background: VIDEO_BACKGROUND, shadows: false })],
    ["library", () => ({ ...createLibrary(collectLibraryData(app), load), background: LIBRARY_BACKGROUND, shadows: true })],
    [
      "city",
      () => {
        const city = createCityScene(collectGalaxyData(app));
        const pose = city.home(SHOT.fov, SHOT.w / SHOT.h);
        const eye = city.poseCamera(pose);
        const camera = new PerspectiveCamera(SHOT.fov, SHOT.w / SHOT.h);
        camera.position.copy(eye);
        camera.lookAt(pose.target);
        camera.updateMatrixWorld();
        city.update(camera);
        return { ...city, eye, look: pose.target, background: CITY_BACKGROUND, shadows: true, settled: () => Promise.resolve() };
      },
    ],
    ["area-library", async () => {
      const library = createAreaLibrary(await collectAreaLibraryData(app));
      return { ...library, ...library.overview, background: AREA_LIBRARY_BACKGROUND, shadows: false };
    }],
  ];
  const dir = normalizePath(`${pluginDir}/.cache/shots`);
  if (!(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir);
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SHOT.w, SHOT.h, false);
  renderer.shadowMap.type = PCFSoftShadowMap;
  try {
    for (const [name, make] of rooms) {
      const room = await make();
      try {
        await room.settled();
        const scene = new Scene();
        scene.background = new Color(room.background);
        scene.add(room.root);
        const camera = new PerspectiveCamera(SHOT.fov, SHOT.w / SHOT.h, 0.05, room.far);
        camera.position.copy(room.eye);
        camera.lookAt(room.look.x, room.look.y, room.look.z);
        renderer.shadowMap.enabled = room.shadows;
        renderer.render(scene, camera);
        await app.vault.adapter.writeBinary(shotPath(pluginDir, name), await toJpeg(renderer.domElement));
      } catch (error) {
        console.warn(`Room screenshot ${name} failed`, error);
      } finally {
        room.dispose();
      }
    }
  } finally {
    renderer.dispose();
  }
  await shootGalaxy(app, pluginDir).catch((error: unknown) => console.warn("Galaxy screenshot failed", error));
}
