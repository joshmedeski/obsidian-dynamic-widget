import { type App, FileView, ItemView, Scope, type WorkspaceLeaf } from "obsidian";
import { PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { type Cluster, type Vec3, spreadLabels } from "./area-galaxy";
import { collectGalaxyData, galaxyNote } from "./area-galaxy-data";
import { BACKGROUND, FLY_SECONDS, SKY_DISTANCE, WORLD_PER_SIZE, createGalaxyScene, ease, homeDirection, homePose } from "./area-galaxy-scene";
import { CONTROLS, HOME, type Stop, createTrail } from "./galaxy-nav";
import { openInTab } from "./utils";

export const VIEW_TYPE_AREA_GALAXY = "area-galaxy-view";

export function openNotePath(app: App): string | null | undefined {
  const view = app.workspace.getMostRecentLeaf()?.view;
  if (!view || view.getViewType() === VIEW_TYPE_AREA_GALAXY) return undefined;
  return view instanceof FileView ? (view.file?.path ?? null) : null;
}

const FOV = 55;
const DRAG_THRESHOLD_PX = 4;
const PICK_MIN_PX = 6;
const LABEL_GAP_PX = 4;
const LABEL_EASE = 0.25;
const NORTH_VIEW_CORES = 2;
const INSIDE_CORES = 0.5;
const FIND_DISTANCE = 0.06;
let searchLists = 0;
const FIT_EDGE = 0.04;
const FIT_TOP_ROOM = 0.1;

interface Flight {
  start: number;
  fromTarget: Vector3;
  toTarget: Vector3;
  fromCamera: Vector3;
  toCamera: Vector3;
}

export class AreaGalaxyView extends ItemView {
  private teardown: () => void = () => {};
  private resize: () => void = () => {};
  private nav = { back: () => {}, forward: () => {}, home: () => {}, pause: () => {}, help: () => {}, collisions: () => {} };

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    const scope = new Scope(this.app.scope);
    const bind = (modifiers: ("Shift")[], key: string, action: keyof AreaGalaxyView["nav"]) =>
      scope.register(modifiers, key, () => {
        if (activeDocument.activeElement?.tagName === "INPUT") return true;
        this.nav[action]();
        return false;
      });
    bind([], "Escape", "back");
    bind([], "Backspace", "back");
    bind([], "[", "back");
    bind(["Shift"], "Backspace", "forward");
    bind([], "]", "forward");
    bind([], "h", "home");
    bind([], " ", "pause");
    bind([], "c", "collisions");
    bind(["Shift"], "?", "help");
    this.scope = scope;
  }

  getViewType(): string {
    return VIEW_TYPE_AREA_GALAXY;
  }

  getDisplayText(): string {
    return "Area Galaxy";
  }

  getIcon(): string {
    return "sparkles";
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    this.contentEl.addClass("area-galaxy-view");
    this.app.workspace.onLayoutReady(() => this.render());
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose(): Promise<void> {
    this.teardown();
  }

  onResize(): void {
    this.resize();
  }

  private openPath(path: string | null, newLeaf = false): void {
    const file = path ? this.app.vault.getFileByPath(path) : null;
    if (file) openInTab(this.app, file, newLeaf);
  }

  private render(): void {
    this.teardown();
    this.contentEl.empty();

    const container = this.contentEl.createDiv({ cls: "area-galaxy-stage" });
    const labelLayer = this.contentEl.createDiv({ cls: "area-galaxy-labels" });
    const tooltip = this.contentEl.createDiv({ cls: "area-galaxy-tooltip is-hidden" });

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(BACKGROUND);
    container.appendChild(renderer.domElement);

    const galaxyScene = createGalaxyScene(collectGalaxyData(this.app), renderer);
    galaxyScene.replayIntro();
    const { galaxy, uniforms, sky, north } = galaxyScene;

    const scene = new Scene();
    scene.add(sky, galaxyScene.root);
    const camera = new PerspectiveCamera(FOV, 1, 0.5, galaxy.radius * (SKY_DISTANCE + 7));
    const home = { camera: homeDirection.clone().multiplyScalar(galaxy.radius * 2), target: new Vector3() };
    let fitted = false;
    const fitHome = () => {
      const pose = homePose(galaxy.radius, FOV, camera.aspect, FIT_EDGE, FIT_TOP_ROOM);
      home.target.copy(pose.target);
      home.camera.copy(pose.camera);
      if (!fitted) {
        camera.position.copy(home.camera);
        controls.target.copy(home.target);
      }
      fitted = true;
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 2;
    controls.maxDistance = galaxy.radius * 6;

    const labels = galaxyScene.labelClusters.map((cluster) => {
      const el = labelLayer.createDiv({ cls: `area-galaxy-label depth-${cluster.depth}`, text: galaxyScene.areaLabel(cluster.name) });
      el.toggleClass("is-folder", cluster.folder);
      el.toggleClass("is-archived", cluster.archived);
      el.style.setProperty("--area-color", galaxyScene.colorOf(cluster.name));
      el.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey) return this.openPath(galaxyScene.areaPath(cluster.name));
        const area = cluster.name;
        const isolating = galaxyScene.focused === cluster && galaxyScene.isolated !== cluster;
        visit(isolating ? { kind: "isolate", area } : { kind: "focus", area });
      });
      return { el, cluster };
    });
    const collisionLabels = galaxyScene.collisions.map((collision) => {
      const { title, detail } = galaxyScene.collisionLabel(collision);
      const el = labelLayer.createDiv({ cls: "area-galaxy-label area-galaxy-collision is-hidden" });
      el.createDiv({ text: title });
      el.createDiv({ cls: "area-galaxy-collision-detail", text: detail });
      el.addEventListener("click", () =>
        visit(galaxyScene.pair === collision ? { kind: "collisions" } : { kind: "collision", pair: title }),
      );
      return { el, collision };
    });
    const bar = this.contentEl.createDiv({ cls: "area-galaxy-controls" });
    const button = (text: string, title: string, onClick: () => void) => {
      const b = bar.createEl("button", { cls: "area-galaxy-toggle", text, attr: { "aria-label": title, title } });
      b.addEventListener("click", onClick);
      return b;
    };
    const backButton = button("‹", "Back (Esc)", () => this.nav.back());
    button("⌂", "Home (H)", () => this.nav.home());
    const forwardButton = button("›", "Forward (])", () => this.nav.forward());
    const pauseButton = button("❚❚", "Pause (Space)", () => this.nav.pause());
    const collisionsButton = button("✦", "Collisions (C)", () => this.nav.collisions());
    let following = false;
    const followButton = button("◎", "Follow the open note", () => {
      following = !following;
      followButton.toggleClass("is-active", following);
      if (following) return lastPath !== undefined && followPath(lastPath);
      followed = null;
      galaxyScene.spotlight(null);
      setHovered(hovered);
    });
    const search = bar.createEl("input", {
      cls: "area-galaxy-search",
      attr: { type: "search", placeholder: "Find a note…", list: `area-galaxy-notes-${++searchLists}`, "aria-label": "Find a note" },
    });
    const options = bar.createEl("datalist", { attr: { id: search.getAttr("list") ?? "" } });
    galaxy.stars.forEach((_, i) => options.createEl("option", { value: galaxyScene.pathOf(i), attr: { label: galaxyScene.describe(i) } }));
    search.addEventListener("change", () => {
      const query = search.value.trim();
      if (!query) return clearFind();
      const lower = query.toLowerCase();
      const i =
        galaxyScene.indexOf(query) ??
        galaxy.stars.findIndex((_, j) => galaxyScene.describe(j).toLowerCase().includes(lower));
      if (i !== null && i >= 0) findNote(i);
    });
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      search.value = "";
      clearFind();
      search.blur();
    });
    const helpButton = button("?", "Controls (?)", () => this.nav.help());
    const help = this.contentEl.createDiv({ cls: "area-galaxy-help is-hidden" });
    help.createDiv({ cls: "area-galaxy-help-title", text: "Controls" });
    const table = help.createEl("table");
    for (const c of CONTROLS) {
      const row = table.createEl("tr");
      row.createEl("th", { text: c.verb });
      row.createEl("td", { text: c.desktop });
      row.createEl("td", { cls: "area-galaxy-help-meaning", text: c.meaning });
    }
    if (galaxyScene.hasArchived) {
      const toggle = bar.createEl("button", { cls: "area-galaxy-toggle is-active", text: "Archived" });
      toggle.addEventListener("click", () => {
        galaxyScene.setShowArchived(!galaxyScene.showArchived);
        toggle.toggleClass("is-active", galaxyScene.showArchived);
        setHovered(null);
      });
    }

    let flight: Flight | null = null;
    const startFlight = (target: Vector3, cameraPos: Vector3) => {
      flight = {
        start: performance.now(),
        fromTarget: controls.target.clone(),
        toTarget: target,
        fromCamera: camera.position.clone(),
        toCamera: cameraPos,
      };
    };
    const focus = (cluster: Cluster | null) => {
      galaxyScene.focus(cluster);
      galaxyScene.hideNorth(false);
      for (const { el, cluster: c } of labels) el.toggleClass("is-focused", c === cluster);
    };
    const flyTo = (cluster: Cluster) => {
      focus(cluster);
      const at = galaxyScene.anchor(cluster);
      const target = new Vector3(at.x, at.y, at.z);
      const dir = camera.position.clone().sub(controls.target).normalize();
      startFlight(target, target.clone().add(dir.multiplyScalar(cluster.extent * 2.5)));
    };

    const size = { width: 1, height: 1 };
    this.resize = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (!width || !height) return;
      size.width = width;
      size.height = height;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      fitHome();
      uniforms.uScale.value = (height * renderer.getPixelRatio()) / (2 * Math.tan((FOV * Math.PI) / 360));
    };

    const scratch = new Vector3();
    const project = (p: Vec3) => {
      scratch.set(p.x, p.y, p.z).project(camera);
      return {
        x: ((scratch.x + 1) / 2) * size.width,
        y: ((1 - scratch.y) / 2) * size.height,
        visible: scratch.z < 1,
        distance: camera.position.distanceTo(new Vector3(p.x, p.y, p.z)),
      };
    };
    const pxPerWorld = (distance: number) => size.height / (2 * Math.tan((FOV * Math.PI) / 360) * distance);

    let tooltipFor: number | null = null;
    const showTooltip = (i: number | null, x = 0, y = 0) => {
      tooltip.toggleClass("is-hidden", i === null);
      if (i === null) return;
      if (i !== tooltipFor) {
        tooltip.empty();
        tooltip.createDiv({ cls: "area-galaxy-tooltip-title", text: galaxyScene.describe(i) });
      }
      tooltipFor = i;
      tooltip.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    };
    let hovered: number | null = null;
    let followed: number | null = null;
    const setHovered = (i: number | null, x = 0, y = 0) => {
      hovered = i;
      showTooltip(i, x, y);
      renderer.domElement.style.cursor = i === null ? "" : "pointer";
      galaxyScene.highlight(i ?? followed);
    };

    const pick = (x: number, y: number): number | null => {
      let best: number | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      galaxy.stars.forEach((star, i) => {
        if (!galaxyScene.visible(star)) return;
        const p = project(galaxyScene.placed(star));
        if (!p.visible) return;
        const reach = Math.max(PICK_MIN_PX, (star.size * WORLD_PER_SIZE * pxPerWorld(p.distance)) / 2);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= reach && d < bestDist) {
          best = i;
          bestDist = d;
        }
      });
      return best;
    };

    const canvas = renderer.domElement;
    const local = (e: PointerEvent | MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    let down: { x: number; y: number } | null = null;
    let pending: PointerEvent | null = null;
    const onMove = (e: PointerEvent) => {
      pending = e;
    };
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      flight = null;
    };
    const onUp = (e: PointerEvent) => {
      const clicked = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < DRAG_THRESHOLD_PX;
      down = null;
      if (!clicked) return;
      const { x, y } = local(e);
      const i = pick(x, y);
      if (i === null) return;
      if (galaxy.stars[i].kind === "north" && !e.metaKey && !e.ctrlKey && e.button !== 1) return visit({ kind: "inside" });
      this.openPath(galaxyScene.pathOf(i), e.button === 1);
    };
    const onLeave = () => {
      pending = null;
      setHovered(null);
    };
    const goHome = () => {
      focus(null);
      startFlight(home.target.clone(), home.camera.clone());
    };
    const stepInside = () => {
      focus(null);
      galaxyScene.hideNorth(true);
      const dir = camera.position.clone().sub(controls.target).normalize();
      startFlight(new Vector3(), dir.multiplyScalar(galaxy.core * INSIDE_CORES));
    };
    const showCollisions = (pair: string | null) => {
      focus(null);
      const collision = galaxyScene.collisions.find((c) => galaxyScene.collisionLabel(c).title === pair) ?? null;
      galaxyScene.setCollisions(true, collision);
      for (const { el, collision: c } of collisionLabels) el.toggleClass("is-focused", c === collision);
      if (!collision) return startFlight(home.target.clone(), home.camera.clone());
      const from = galaxyScene.at(collision.from);
      const to = galaxyScene.at(collision.to);
      const target = new Vector3((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      const chord = Math.hypot(from.x - to.x, from.z - to.z);
      const dir = camera.position.clone().sub(controls.target).normalize();
      startFlight(target, target.clone().add(dir.multiplyScalar(Math.max(chord * 1.3, galaxy.radius * 0.4))));
    };
    const show = (stop: Stop) => {
      const colliding = stop.kind === "collisions" || stop.kind === "collision";
      collisionsButton.toggleClass("is-active", colliding);
      if (stop.kind === "collisions") return showCollisions(null);
      if (stop.kind === "collision") return showCollisions(stop.pair);
      if (galaxyScene.collisionMode) galaxyScene.setCollisions(false);
      if (stop.kind === "home") return goHome();
      if (stop.kind === "inside") return stepInside();
      const cluster = galaxyScene.clusterByName.get(stop.area);
      if (!cluster) return goHome();
      flyTo(cluster);
      galaxyScene.isolate(stop.kind === "isolate" ? cluster : null);
    };
    const trail = createTrail();
    const refreshNav = () => {
      backButton.toggleClass("is-active", trail.canBack());
      forwardButton.toggleClass("is-active", trail.canForward());
    };
    const visit = (stop: Stop) => {
      trail.visit(stop);
      show(stop);
      refreshNav();
    };
    const followPath = (path: string | null) => {
      const added = (p: string) => {
        const note = galaxyNote(this.app, p);
        return note ? galaxyScene.addNote(note) : null;
      };
      followed = path === null ? null : (galaxyScene.indexOf(path) ?? added(path));
      galaxyScene.spotlight(followed);
      setHovered(hovered);
      if (followed === null) visit(HOME);
    };
    const findNote = (i: number) => {
      followed = i;
      galaxyScene.spotlight(i);
      setHovered(hovered);
      const star = galaxy.stars[i];
      const cluster = star.area ? galaxyScene.clusterByName.get(star.area) : undefined;
      if (cluster && !cluster.archived) visit({ kind: "focus", area: cluster.name });
      const p = galaxyScene.placed(star);
      const target = new Vector3(p.x, p.y, p.z);
      const dir = camera.position.clone().sub(controls.target).normalize();
      startFlight(target, target.clone().add(dir.multiplyScalar(galaxy.radius * FIND_DISTANCE)));
    };
    const clearFind = () => {
      if (following) return;
      followed = null;
      galaxyScene.spotlight(null);
      setHovered(hovered);
    };
    let lastPath = openNotePath(this.app);
    const onOpen = () => {
      const path = openNotePath(this.app);
      if (path === undefined || path === lastPath) return;
      lastPath = path;
      if (following) followPath(path);
    };
    const leafRefs = [this.app.workspace.on("active-leaf-change", onOpen), this.app.workspace.on("file-open", onOpen)];
    let paused = false;
    this.nav = {
      back: () => {
        const stop = trail.back();
        if (stop) show(stop);
        refreshNav();
      },
      forward: () => {
        const stop = trail.forward();
        if (stop) show(stop);
        refreshNav();
      },
      home: () => visit(HOME),
      collisions: () => visit(galaxyScene.collisionMode ? HOME : { kind: "collisions" }),
      pause: () => {
        paused = !paused;
        pauseButton.setText(paused ? "▶" : "❚❚");
        pauseButton.toggleClass("is-active", paused);
      },
      help: () => {
        const open = help.hasClass("is-hidden");
        help.toggleClass("is-hidden", !open);
        helpButton.toggleClass("is-active", open);
      },
    };
    refreshNav();
    const onDouble = () => this.nav.home();
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("dblclick", onDouble);

    interface LabelEntry {
      el: HTMLElement;
      anchor: () => Vec3;
      show: () => boolean;
      drop: number;
      slot: number;
      offset: number;
      width: number;
      height: number;
    }
    const entry = (el: HTMLElement, anchor: () => Vec3, show: () => boolean, drop = 0): LabelEntry => ({
      el,
      anchor,
      show,
      drop,
      slot: 0,
      offset: 0,
      width: 0,
      height: 0,
    });
    const labelEntries = [
      ...labels.map(({ el, cluster }) =>
        entry(
          el,
          () => galaxyScene.labelAnchor(cluster),
          () => galaxyScene.labelShown(cluster),
        ),
      ),
      ...collisionLabels.map(({ el, collision }) =>
        entry(
          el,
          () => galaxyScene.collisionAnchor(collision),
          () => galaxyScene.collisionShown(collision),
        ),
      ),
    ];

    const placeLabels = () => {
      const projected = labelEntries.map((e) => {
        const s = project(e.anchor());
        const visible = e.show() && s.visible;
        e.el.toggleClass("is-hidden", !visible);
        return visible ? s : null;
      });
      labelEntries.forEach((e, i) => {
        if (projected[i] && !e.width) {
          e.width = e.el.offsetWidth;
          e.height = e.el.offsetHeight;
        }
      });
      const slots = spreadLabels(
        labelEntries.map((e, i) => {
          const s = projected[i];
          return s ? { x: s.x, y: s.y + e.drop, width: e.width, height: e.height } : null;
        }),
        LABEL_GAP_PX,
        labelEntries.map((e) => e.slot),
      );
      labelEntries.forEach((e, i) => {
        const s = projected[i];
        if (!s) return;
        e.slot = slots[i];
        e.offset += (e.slot * (e.height + LABEL_GAP_PX) - e.offset) * LABEL_EASE;
        e.el.style.transform = `translate(${s.x}px, ${s.y + e.drop + e.offset}px) translate(-50%, -50%)`;
      });
    };

    const frame = () => {
      const inNorthView = camera.position.length() <= galaxy.core * NORTH_VIEW_CORES;
      galaxyScene.tick(!inNorthView && !paused);

      if (flight) {
        const t = ease((performance.now() - flight.start) / 1000 / FLY_SECONDS);
        controls.target.lerpVectors(flight.fromTarget, flight.toTarget, t);
        camera.position.lerpVectors(flight.fromCamera, flight.toCamera, t);
        if (t >= 1) flight = null;
      }
      controls.update();
      sky.position.copy(camera.position);

      if (pending) {
        const { x, y } = local(pending);
        pending = null;
        setHovered(pick(x, y), x, y);
      }
      if (hovered === null && followed !== null) {
        const p = project(galaxyScene.placed(galaxy.stars[followed]));
        showTooltip(p.visible ? followed : null, p.x, p.y);
      }

      placeLabels();

      renderer.render(scene, camera);
    };

    this.resize();
    renderer.setAnimationLoop(frame);

    this.teardown = () => {
      renderer.setAnimationLoop(null);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("dblclick", onDouble);
      for (const ref of leafRefs) this.app.workspace.offref(ref);
      controls.dispose();
      galaxyScene.dispose();
      renderer.dispose();
      this.teardown = () => {};
      this.resize = () => {};
      this.nav = { back: () => {}, forward: () => {}, home: () => {}, pause: () => {}, help: () => {}, collisions: () => {} };
    };
  }
}
