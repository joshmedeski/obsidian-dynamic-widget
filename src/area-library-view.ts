import { ItemView } from "obsidian";
import { Color, PerspectiveCamera, Raycaster, Scene, Vector2, type Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { collectAreaLibraryData } from "./area-galaxy-data";
import { BACKGROUND, createAreaLibrary } from "./area-library-scene";
import { gamepad, walker } from "./first-person";
import { openInTab } from "./utils";

export const VIEW_TYPE_AREA_LIBRARY = "area-library-view";

const FOV = 60;
const DRAG_THRESHOLD_PX = 4;
const STEP_WHEEL = 60;
const FLY_EASE = 8;
const ARRIVED_M = 0.005;
const MAX_FRAME_S = 0.1;
const WALK_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const STEP_KEYS: Record<string, number> = { KeyL: 1, ArrowRight: 1, KeyJ: 1, KeyH: -1, ArrowLeft: -1, KeyK: -1 };

export class AreaLibraryView extends ItemView {
  private teardown: () => void = () => {};
  private resize: () => void = () => {};

  getViewType(): string {
    return VIEW_TYPE_AREA_LIBRARY;
  }

  getDisplayText(): string {
    return "Area Library";
  }

  getIcon(): string {
    return "library-big";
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
    const data = await collectAreaLibraryData(this.app);
    this.teardown();
    this.contentEl.empty();
    const container = this.contentEl.createDiv({ cls: "record-room-stage" });
    const tooltip = this.contentEl.createDiv({ cls: "area-galaxy-tooltip is-hidden" });

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);

    const library = createAreaLibrary(data);
    const scene = new Scene();
    scene.background = new Color(BACKGROUND);
    scene.add(library.root);

    const camera = new PerspectiveCamera(FOV, 1, 0.05, library.far);
    camera.position.copy(library.overview.eye);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(library.overview.look);
    controls.enableDamping = true;
    controls.enablePan = false;
    let aloft = true;
    const settle = () => {
      aloft = camera.position.distanceTo(controls.target) > 1;
      controls.enableZoom = aloft;
      controls.rotateSpeed = aloft ? 0.6 : -0.4;
      controls.minPolarAngle = aloft ? 0.1 : 0.3;
      controls.maxPolarAngle = aloft ? 1.45 : 2.3;
    };
    settle();
    const walk = walker(camera, controls.target, library.walk);
    let flight: { eye: Vector3; look: Vector3 } | null = null;
    let home: { eye: Vector3; look: Vector3 } | null = null;
    const enter = (index: number) => {
      if (!library.browsing) home = flight ?? { eye: camera.position.clone(), look: controls.target.clone() };
      walk.release();
      library.browse(index);
      controls.enabled = false;
      flight = library.viewpoint();
      tooltip.addClass("is-hidden");
    };
    const step = (delta: number) => {
      library.step(delta);
      flight = library.viewpoint();
    };
    const leave = () => {
      if (!library.browsing) return;
      library.browse(null);
      flight = home;
    };
    const fly = (to: { eye: Vector3; look: Vector3 }) => {
      walk.release();
      controls.enabled = false;
      flight = { eye: to.eye.clone(), look: to.look.clone() };
    };
    const open = (path: string, newTab: boolean) => {
      const file = this.app.vault.getFileByPath(path);
      if (file) openInTab(this.app, file, newTab);
    };

    this.contentEl.tabIndex = 0;
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      const b = library.browsing;
      if (!b && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === "KeyH") return fly(library.overview);
      if (!b && aloft && WALK_KEYS.has(e.code)) return fly(library);
      if (!b && !aloft && e.key === "Escape") return fly(library.overview);
      if (!b) return walk.keydown(e);
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code in STEP_KEYS) step(STEP_KEYS[e.code]);
      else if (e.key === "Escape") leave();
      else if (e.key === "Enter") open(b.id, e.shiftKey);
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
      return library.pick(raycaster);
    };
    let down: { x: number; y: number } | null = null;
    let wheel = 0;
    renderer.domElement.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.contentEl.focus();
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      if (library.browsing) return;
      const hit = pick(e);
      tooltip.toggleClass("is-hidden", !hit);
      renderer.domElement.style.cursor = hit ? "pointer" : "";
      if (!hit) return;
      const rect = this.contentEl.getBoundingClientRect();
      tooltip.setText("north" in hit ? "North Star" : library.describe(hit.index));
      tooltip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 14}px)`;
    });
    renderer.domElement.addEventListener(
      "wheel",
      (e) => {
        if (!library.browsing) return;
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
      if ("north" in hit) return open(hit.north, newTab);
      if (newTab || library.browsing?.index === hit.index) return open(library.pathOf(hit.index), newTab);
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
      library.update(dt);
      const p = this.contentEl.contains(document.activeElement) ? pad() : null;
      if (p?.back) library.browsing ? leave() : fly(library.overview);
      if (p && !library.browsing && !flight && aloft && (p.move.x || p.move.y)) fly(library);
      if (library.browsing) {
        if (p?.flick) step(p.flick);
        if (p?.select) open(library.browsing.id, false);
      } else if (p?.select) {
        raycaster.setFromCamera(centre, camera);
        const hit = library.pick(raycaster);
        if (hit && "north" in hit) open(hit.north, false);
        else if (hit) enter(hit.index);
      }
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (!library.browsing && camera.position.distanceTo(flight.eye) < ARRIVED_M) {
          camera.position.copy(flight.eye);
          controls.target.copy(flight.look);
          flight = null;
          controls.enabled = true;
          settle();
        }
      } else if (!aloft) {
        if (p) walk.drive(p, dt);
        else walk.step();
      }
      controls.update();
      renderer.render(scene, camera);
    });

    this.teardown = () => {
      renderer.setAnimationLoop(null);
      controls.dispose();
      library.dispose();
      renderer.dispose();
      this.resize = () => {};
      this.teardown = () => {};
    };
  }
}
