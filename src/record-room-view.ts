import { Component, ItemView, MarkdownRenderer, type WorkspaceLeaf } from "obsidian";
import type { CoverCache } from "./cover-cache";
import { Color, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { collectRecordRoomData } from "./record-room-data";
import { BACKGROUND, CAMERA_FAR, EYE, LOOK, type RoomAlbum, createRecordRoom, describe } from "./record-room-scene";
import { gamepad, walker } from "./first-person";
import { WALK_BOUNDS } from "./record-room";
import { albumHeader } from "./record-room";
import { openInTab } from "./utils";

export const VIEW_TYPE_RECORD_ROOM = "record-room-view";

const FOV = 60;
const DRAG_THRESHOLD_PX = 4;
const FLIP_DRAG_PX = 28;
const FLIP_WHEEL = 60;
const FLY_EASE = 8;
const ARRIVED_M = 0.005;
const MAX_FRAME_S = 0.1;
const FLIP_KEYS: Record<string, number> = { KeyJ: -1, ArrowDown: -1, KeyK: 1, ArrowUp: 1 };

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
    const panel = this.contentEl.createDiv({ cls: "record-room-info is-hidden" });

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);

    const vault = this.app.vault;
    const room = createRecordRoom(
      collectRecordRoomData(this.app),
      async (path, full) => {
        const file = vault.getFileByPath(path);
        if (!file) throw new Error(`No cover at ${path}`);
        return full ? vault.readBinary(file) : this.covers.get(file);
      },
      undefined,
      { captions: false },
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
    const walk = walker(camera, controls.target, WALK_BOUNDS);
    let shown: { album: RoomAlbum; notes: Component } | null = null;
    const frame = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (shown) camera.setViewOffset(width, height, panel.offsetWidth / 2, 0, width, height);
      else camera.clearViewOffset();
    };
    const showInfo = () => {
      const album = room.browsing?.album ?? null;
      if (album === (shown?.album ?? null)) return;
      shown?.notes.unload();
      shown = null;
      panel.empty();
      panel.toggleClass("is-hidden", !album);
      frame();
      const file = album && vault.getFileByPath(album.id);
      if (!album || !file) return;
      const notes = new Component();
      notes.load();
      shown = { album, notes };
      const header = albumHeader(album);
      panel.createEl("h2", { text: header.title });
      panel.createDiv({ cls: "record-room-info-meta", text: header.meta });
      const body = panel.createDiv({ cls: "markdown-rendered" });
      void vault.cachedRead(file).then((text) => {
        if (shown?.notes !== notes) return;
        const end = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
        return MarkdownRenderer.render(this.app, text.slice(end).trim(), body, file.path, notes);
      });
    };
    this.registerDomEvent(panel, "click", (e) => {
      const link = (e.target as HTMLElement).closest("a.internal-link");
      const href = link?.getAttribute("data-href") ?? link?.getAttribute("href");
      if (!href || !shown) return;
      e.preventDefault();
      void this.app.workspace.openLinkText(href, shown.album.id, e.metaKey || e.ctrlKey);
    });
    let flight: { eye: Vector3; look: Vector3 } | null = null;
    let home: { eye: Vector3; look: Vector3 } | null = null;
    const enter = (bin: number, depth: number) => {
      if (!room.browsing) home = flight ?? { eye: camera.position.clone(), look: controls.target.clone() };
      walk.release();
      room.browse(bin, depth);
      controls.enabled = false;
      flight = room.viewpoint();
      tooltip.addClass("is-hidden");
      showInfo();
    };
    const flip = (delta: number) => {
      room.step(delta);
      flight = room.viewpoint();
      showInfo();
    };
    const leave = () => {
      if (!room.browsing) return;
      room.browse(null);
      flight = home;
      showInfo();
    };
    const open = (path: string, newTab: boolean) => {
      const file = vault.getFileByPath(path);
      if (file) openInTab(this.app, file, newTab);
    };

    this.contentEl.tabIndex = 0;
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      const b = room.browsing;
      if (!b) return walk.keydown(e);
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code in FLIP_KEYS) flip(FLIP_KEYS[e.code]);
      else if (e.key === "Escape") leave();
      else if (e.key === "Enter") open(b.album.id, e.shiftKey);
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
      return room.pick(raycaster);
    };
    let down: { x: number; y: number } | null = null;
    let dragY = 0;
    let wheel = 0;
    renderer.domElement.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
      dragY = e.clientY;
      this.contentEl.focus();
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      if (room.browsing) {
        if (!down) return;
        while (Math.abs(e.clientY - dragY) >= FLIP_DRAG_PX) {
          const dir = Math.sign(e.clientY - dragY);
          flip(dir);
          dragY += dir * FLIP_DRAG_PX;
        }
        return;
      }
      const album = pick(e)?.album;
      tooltip.toggleClass("is-hidden", !album);
      renderer.domElement.style.cursor = album ? "pointer" : "";
      if (!album) return;
      const rect = this.contentEl.getBoundingClientRect();
      tooltip.setText(describe(album));
      tooltip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 14}px)`;
    });
    renderer.domElement.addEventListener(
      "wheel",
      (e) => {
        if (!room.browsing) return;
        e.preventDefault();
        wheel += e.deltaY;
        while (Math.abs(wheel) >= FLIP_WHEEL) {
          flip(Math.sign(wheel));
          wheel -= Math.sign(wheel) * FLIP_WHEEL;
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
      const b = room.browsing;
      const newTab = e.metaKey || e.ctrlKey || e.button === 1;
      if (!hit) return leave();
      if (newTab || (b && b.bin === hit.bin && b.cursor === hit.depth)) return open(hit.album.id, newTab);
      enter(hit.bin, hit.depth);
    });

    this.resize = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      frame();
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
      room.update(dt);
      const p = this.contentEl.contains(document.activeElement) ? pad() : null;
      if (p?.back) leave();
      if (room.browsing) {
        if (p?.flick) flip(p.flick);
        if (p?.select) open(room.browsing.album.id, false);
      } else if (p?.select) {
        raycaster.setFromCamera(centre, camera);
        const hit = room.pick(raycaster);
        if (hit) enter(hit.bin, hit.depth);
      }
      if (flight) {
        const k = 1 - Math.exp(-FLY_EASE * dt);
        camera.position.lerp(flight.eye, k);
        controls.target.lerp(flight.look, k);
        if (!room.browsing && camera.position.distanceTo(flight.eye) < ARRIVED_M) {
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
      shown?.notes.unload();
      controls.dispose();
      room.dispose();
      renderer.dispose();
      this.resize = () => {};
      this.teardown = () => {};
    };
  }
}
