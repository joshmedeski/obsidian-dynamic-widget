import { ItemView, type WorkspaceLeaf } from "obsidian";
import { Color, PerspectiveCamera, Raycaster, Scene, Vector2, type Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { POSTER_PREFIX } from "./collections";
import { type Collections, tmdbPage } from "./collections-data";
import type { CoverCache } from "./cover-cache";
import { gamepad, walker } from "./first-person";
import { openInTab } from "./utils";
import { BACKGROUND, createVideoStore, describe } from "./video-store-scene";

export const VIEW_TYPE_VIDEO_STORE = "video-store-view";

const FOV = 60;
const DRAG_THRESHOLD_PX = 4;
const STEP_WHEEL = 60;
const FLY_EASE = 8;
const ARRIVED_M = 0.005;
const MAX_FRAME_S = 0.1;
const STEP_KEYS: Record<string, number> = { KeyL: 1, ArrowRight: 1, KeyJ: 1, KeyH: -1, ArrowLeft: -1, KeyK: -1 };

export class VideoStoreView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private covers: CoverCache,
    private collections: Collections,
  ) {
    super(leaf);
  }

  private teardown: () => void = () => {};
  private resize: () => void = () => {};

  getViewType(): string {
    return VIEW_TYPE_VIDEO_STORE;
  }

  getDisplayText(): string {
    return "Video Store";
  }

  getIcon(): string {
    return "clapperboard";
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    this.contentEl.addClass("record-room-view");
    this.app.workspace.onLayoutReady(() => void this.render());
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose(): Promise<void> {
    this.teardown();
  }

  onResize(): void {
    this.resize();
  }

  private async render(): Promise<void> {
    const data = await this.collections.videoStoreData();
    if (!this.contentEl.isConnected) return;
    this.teardown();
    this.contentEl.empty();
    const container = this.contentEl.createDiv({ cls: "record-room-stage" });
    const tooltip = this.contentEl.createDiv({ cls: "area-galaxy-tooltip is-hidden" });

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);

    const vault = this.app.vault;
    const store = createVideoStore(data, async (path, full) => {
      if (path.startsWith(POSTER_PREFIX)) return this.collections.poster(path, full);
      const file = vault.getFileByPath(path);
      if (!file) throw new Error(`No cover at ${path}`);
      return full ? vault.readBinary(file) : this.covers.get(file);
    });
    const scene = new Scene();
    scene.background = new Color(BACKGROUND);
    scene.add(store.root);

    const camera = new PerspectiveCamera(FOV, 1, 0.05, store.far);
    camera.position.copy(store.eye);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(store.look);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.rotateSpeed = -0.4;
    controls.minPolarAngle = 0.5;
    controls.maxPolarAngle = 2.3;
    const walk = walker(camera, controls.target, store.walk);
    let flight: { eye: Vector3; look: Vector3 } | null = null;
    let home: { eye: Vector3; look: Vector3 } | null = null;
    const enter = (index: number) => {
      if (!store.browsing) home = flight ?? { eye: camera.position.clone(), look: controls.target.clone() };
      walk.release();
      store.browse(index);
      controls.enabled = false;
      flight = store.viewpoint();
      tooltip.addClass("is-hidden");
    };
    const step = (delta: number) => {
      store.step(delta);
      flight = store.viewpoint();
    };
    const leave = () => {
      if (!store.browsing) return;
      store.browse(null);
      flight = home;
    };
    const open = (path: string, newTab: boolean) => {
      const file = vault.getFileByPath(path);
      if (file) openInTab(this.app, file, newTab);
      else if (/^(movie|tv)\/\d+$/.test(path)) window.open(tmdbPage(path));
    };

    this.contentEl.tabIndex = 0;
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      const b = store.browsing;
      if (!b) return walk.keydown(e);
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code in STEP_KEYS) step(STEP_KEYS[e.code]);
      else if (e.key === "Escape") leave();
      else if (e.key === "Enter") open(b.video.id, e.shiftKey);
      else return;
      e.preventDefault();
    });
    this.registerDomEvent(this.contentEl, "keyup", (e) => walk.keyup(e));
    this.registerDomEvent(this.contentEl, "blur", () => walk.release());
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const pick = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      return store.pick(raycaster);
    };
    let down: { x: number; y: number } | null = null;
    let wheel = 0;
    renderer.domElement.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.contentEl.focus();
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      if (store.browsing) return;
      const video = pick(e)?.video;
      tooltip.toggleClass("is-hidden", !video);
      renderer.domElement.style.cursor = video ? "pointer" : "";
      if (!video) return;
      const rect = this.contentEl.getBoundingClientRect();
      tooltip.setText(describe(video));
      tooltip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 14}px)`;
    });
    renderer.domElement.addEventListener(
      "wheel",
      (e) => {
        if (!store.browsing) return;
        e.preventDefault();
        wheel += e.deltaY + e.deltaX;
        while (Math.abs(wheel) >= STEP_WHEEL) {
          step(Math.sign(wheel));
          wheel -= Math.sign(wheel) * STEP_WHEEL;
        }
      },
      { passive: false },
    );
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_THRESHOLD_PX) {
        down = null;
        return;
      }
      down = null;
      const hit = pick(e);
      const newTab = e.metaKey || e.ctrlKey || e.button === 1;
      if (!hit) return leave();
      if (newTab || store.browsing?.index === hit.index) return open(hit.video.id, newTab);
      enter(hit.index);
    });

    this.resize = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    this.resize();
    this.contentEl.focus();
    const pad = gamepad();
    const centre = new Vector2();
    let last = performance.now();
    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dt = Math.min(MAX_FRAME_S, (now - last) / 1000);
      last = now;
      store.update(dt);
      const p = this.contentEl.contains(document.activeElement) ? pad() : null;
      if (p?.back) leave();
      if (store.browsing) {
        if (p?.flick) step(p.flick);
        if (p?.select) open(store.browsing.video.id, false);
      } else if (p?.select) {
        raycaster.setFromCamera(centre, camera);
        const hit = store.pick(raycaster);
        if (hit) enter(hit.index);
      }
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (!store.browsing && camera.position.distanceTo(flight.eye) < ARRIVED_M) {
          camera.position.copy(flight.eye);
          controls.target.copy(flight.look);
          flight = null;
          controls.enabled = true;
        }
      } else if (p) walk.drive(p, dt);
      else walk.step();
      controls.update();
      renderer.render(scene, camera);
    });

    this.teardown = () => {
      renderer.setAnimationLoop(null);
      controls.dispose();
      store.dispose();
      renderer.dispose();
      this.resize = () => {};
      this.teardown = () => {};
    };
  }
}
