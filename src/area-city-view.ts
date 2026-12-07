import { ItemView } from "obsidian";
import { Color, PCFSoftShadowMap, PerspectiveCamera, Raycaster, Scene, Vector2, type Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { collectGalaxyData } from "./area-galaxy-data";
import { BACKGROUND, createCityScene } from "./area-city-scene";
import { openInTab } from "./utils";

export const VIEW_TYPE_AREA_CITY = "area-city-view";

const FOV = 50;
const DRAG_THRESHOLD_PX = 4;
const FLY_EASE = 5;
const ARRIVED = 0.01;
const MAX_FRAME_S = 0.1;
const GROUND_CLEARANCE = 0.08;

export class AreaCityView extends ItemView {
  private teardown: () => void = () => {};
  private resize: () => void = () => {};

  getViewType(): string {
    return VIEW_TYPE_AREA_CITY;
  }

  getDisplayText(): string {
    return "Area City";
  }

  getIcon(): string {
    return "building-2";
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    this.contentEl.addClass("record-room-view");
    this.app.workspace.onLayoutReady(() => this.render());
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose(): Promise<void> {
    this.teardown();
  }

  onResize(): void {
    this.resize();
  }

  private render(): void {
    this.teardown();
    this.contentEl.empty();
    const container = this.contentEl.createDiv({ cls: "record-room-stage" });
    const tooltip = this.contentEl.createDiv({ cls: "area-galaxy-tooltip is-hidden" });

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const city = createCityScene(collectGalaxyData(this.app));
    const scene = new Scene();
    scene.background = new Color(BACKGROUND);
    scene.fog = city.fog;
    scene.add(city.root);

    const camera = new PerspectiveCamera(FOV, 1, 0.1, city.far);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI / 2 - GROUND_CLEARANCE;
    controls.minDistance = 2;
    controls.maxDistance = city.city.radius * 6;
    let flight: { eye: Vector3; look: Vector3 } | null = null;
    const fly = (pose: ReturnType<typeof city.focus>) => {
      flight = { eye: city.poseCamera(pose), look: pose.target };
    };
    controls.addEventListener("start", () => {
      flight = null;
    });

    const open = (path: string, background: boolean) => {
      const file = this.app.vault.getFileByPath(path);
      if (file) openInTab(this.app, file, background);
    };

    this.contentEl.tabIndex = 0;
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" || e.key === "h" || e.key === "H") fly(city.home(FOV, camera.aspect));
      else return;
      e.preventDefault();
    });

    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const pick = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      return city.pick(raycaster);
    };
    let down: { x: number; y: number } | null = null;
    renderer.domElement.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.contentEl.focus();
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      const hit = pick(e);
      const lot = hit && "lot" in hit ? hit.lot : null;
      city.highlight(lot);
      renderer.domElement.style.cursor = hit ? "pointer" : "";
      tooltip.toggleClass("is-hidden", lot === null);
      if (lot === null) return;
      const rect = this.contentEl.getBoundingClientRect();
      tooltip.setText(city.describe(lot));
      tooltip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 14}px)`;
    });
    renderer.domElement.addEventListener("pointerleave", () => {
      city.highlight(null);
      tooltip.addClass("is-hidden");
    });
    renderer.domElement.addEventListener("pointerup", (e) => {
      const moved = !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_THRESHOLD_PX;
      down = null;
      if (moved) return;
      const hit = pick(e);
      if (!hit) return;
      if ("label" in hit) return fly(city.focus(hit.label));
      open(city.pathOf(hit.lot), e.metaKey || e.ctrlKey || e.button === 1);
    });

    this.resize = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    this.resize();
    const start = city.home(FOV, camera.aspect);
    camera.position.copy(city.poseCamera(start));
    controls.target.copy(start.target);
    this.contentEl.focus();
    let last = performance.now();
    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dt = Math.min(MAX_FRAME_S, (now - last) / 1000);
      last = now;
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (camera.position.distanceTo(flight.eye) < ARRIVED) flight = null;
      }
      controls.update();
      city.update(camera);
      renderer.render(scene, camera);
    });

    this.teardown = () => {
      renderer.setAnimationLoop(null);
      controls.dispose();
      city.dispose();
      renderer.dispose();
      this.resize = () => {};
      this.teardown = () => {};
    };
  }
}
