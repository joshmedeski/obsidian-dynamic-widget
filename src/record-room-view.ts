import { ItemView, type WorkspaceLeaf } from "obsidian";
import type { CoverCache } from "./cover-cache";
import { Color, PerspectiveCamera, Raycaster, Scene, Vector2, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { collectRecordRoomData } from "./record-room-data";
import { BACKGROUND, CAMERA_FAR, EYE, LOOK, createRecordRoom, describe } from "./record-room-scene";
import { openInTab } from "./utils";

export const VIEW_TYPE_RECORD_ROOM = "record-room-view";

const FOV = 60;
const DRAG_THRESHOLD_PX = 4;

export class RecordRoomView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private covers: CoverCache,
  ) {
    super(leaf);
  }

  private teardown: () => void = () => {};
  private resize: () => void = () => {};

  getViewType(): string {
    return VIEW_TYPE_RECORD_ROOM;
  }

  getDisplayText(): string {
    return "Record Room";
  }

  getIcon(): string {
    return "disc-3";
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
    container.appendChild(renderer.domElement);

    const vault = this.app.vault;
    const room = createRecordRoom(
      collectRecordRoomData(this.app),
      async (path) => {
        const file = vault.getFileByPath(path);
        if (!file) throw new Error(`No cover at ${path}`);
        return this.covers.get(file);
      },
    );
    const scene = new Scene();
    scene.background = new Color(BACKGROUND);
    scene.add(room.root);

    const camera = new PerspectiveCamera(FOV, 1, 0.05, CAMERA_FAR);
    camera.position.set(EYE.x, EYE.y, EYE.z);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(LOOK.x, LOOK.y, LOOK.z);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.rotateSpeed = -0.4;
    controls.minPolarAngle = 0.5;
    controls.maxPolarAngle = 2.3;
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const pick = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      return room.pick(raycaster)?.album ?? null;
    };
    let down: { x: number; y: number } | null = null;
    renderer.domElement.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      const album = pick(e);
      tooltip.toggleClass("is-hidden", !album);
      renderer.domElement.style.cursor = album ? "pointer" : "";
      if (!album) return;
      const rect = this.contentEl.getBoundingClientRect();
      tooltip.setText(describe(album));
      tooltip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 14}px)`;
    });
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_THRESHOLD_PX) return;
      down = null;
      const album = pick(e);
      const file = album && vault.getFileByPath(album.id);
      if (file) openInTab(this.app, file, e.metaKey || e.ctrlKey || e.button === 1);
    });

    this.resize = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    this.resize();
    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });

    this.teardown = () => {
      renderer.setAnimationLoop(null);
      controls.dispose();
      room.dispose();
      renderer.dispose();
      this.resize = () => {};
      this.teardown = () => {};
    };
  }
}
