import { ItemView, Platform, Scope, type TFile, type WorkspaceLeaf } from "obsidian";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  LineSegments,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  type Cluster,
  type GalaxyNote,
  type Star,
  type Vec3,
  SWIRL_FALLOFF,
  SWIRL_SPEED,
  hashSeed,
  layoutGalaxy,
  seededRandom,
  spreadLabels,
  swirl,
} from "./area-galaxy";
import { areasOf, getAllAreaFiles } from "./areas-hierarchy";
import { isValidHex, openInTab } from "./utils";

export const VIEW_TYPE_AREA_GALAXY = "area-galaxy-view";

const NORTH_STAR_PATH = "Brain/North Star.md";
const BRAIN_FOLDER = "Brain/";
const NORTH_STAR_COLOR = "#ffd36b";
const BRAIN_COLOR = "#d6e6ff";
const DAY_COLOR = "#f3e6cf";
const DAYS_FOLDER = "Days/";
const HALO_COLOR = "#a9b1c6";
const BACKGROUND = 0x05060a;
const SKY_STARS = 3000;
const SKY_DISTANCE = 8;
const SKY_TINTS = ["#ffffff", "#cdd9ff", "#ffe9c9", "#d9e4ff"];
const FOV = 55;
const WORLD_PER_SIZE = 3;
const MIN_POINT_PX = 3;
const LIGHTEN = 0.45;
const ARCHIVE_GREY = "#8a90a0";
const ARCHIVE_FADE = 0.6;
const ARCHIVE_BRIGHTNESS = 0.5;
const ARCHIVES_FOLDER = "Archives/";
const ASSETS_FOLDER = "Assets/";
const NORTH_SPRITE_SCALE = 4;
const INTRO_SECONDS = 1.6;
const FLY_SECONDS = 1.1;
const DRAG_THRESHOLD_PX = 4;
const PICK_MIN_PX = 6;
const LABEL_GAP_PX = 4;
const LABEL_EASE = 0.25;
const NORTH_LABEL_DROP_PX = 22;
const KIND_CODE = { note: 0, day: 0, brain: 1, north: 2 } as const;

const f = (n: number) => n.toFixed(5);

const PLACE_GLSL = /* glsl */ `
uniform float uTime;
uniform float uIntro;
attribute vec3 aCenter;
vec3 place(vec3 p) {
  vec3 o = p - aCenter;
  float a = uTime * ${f(SWIRL_SPEED)} / (1.0 + length(o) / ${f(SWIRL_FALLOFF)});
  float c = cos(a);
  float s = sin(a);
  vec3 q = aCenter + vec3(o.x * c - o.z * s, o.y, o.x * s + o.z * c);
  return q * (1.0 - pow(1.0 - uIntro, 3.0));
}
`;

const STAR_VERTEX = /* glsl */ `
${PLACE_GLSL}
uniform float uScale;
uniform float uShowArchived;
attribute vec3 aColor;
attribute float aDim;
attribute float aSize;
attribute float aPhase;
attribute float aKind;
varying vec3 vColor;
varying float vKind;
varying float vBright;
void main() {
  if (aDim > 0.5 && uShowArchived < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec4 mv = modelViewMatrix * vec4(place(position), 1.0);
  gl_Position = projectionMatrix * mv;
  float sprite = aKind > 1.5 ? ${f(NORTH_SPRITE_SCALE)} : 1.0;
  gl_PointSize = max(${f(MIN_POINT_PX)}, aSize * ${f(WORLD_PER_SIZE)} * sprite * uScale / -mv.z);
  vColor = aColor;
  vKind = aKind;
  vBright = aKind > 1.5 ? 1.0 : aDim > 0.5 ? ${f(ARCHIVE_BRIGHTNESS)} : 0.75 + 0.25 * sin(uTime * 1.7 + aPhase);
}
`;

const STAR_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
varying float vKind;
varying float vBright;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float alpha;
  if (vKind > 1.5) {
    float a = uTime * 0.15;
    vec2 q = abs(mat2(cos(a), -sin(a), sin(a), cos(a)) * p) * ${f(NORTH_SPRITE_SCALE)};
    float core = smoothstep(0.5, 0.0, length(q));
    float rays = max(exp(-q.x * 14.0) * max(0.0, 1.0 - q.y * 0.5), exp(-q.y * 14.0) * max(0.0, 1.0 - q.x * 0.5));
    float glow = exp(-length(q) * 2.2) * 0.5;
    alpha = clamp(core + rays + glow, 0.0, 1.0);
  } else {
    alpha = pow(smoothstep(0.5, 0.0, length(p)), 1.2);
  }
  if (alpha < 0.01) discard;
  vec3 hot = mix(vColor, vec3(1.0), smoothstep(0.22, 0.0, length(p)) * 0.7);
  gl_FragColor = vec4(hot * vBright, alpha);
}
`;

const SKY_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = (0.35 + 0.25 * sin(uTime * 0.8 + aPhase * 7.0)) * aSize / 2.5;
  gl_PointSize = aSize * uPixelRatio;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.0, d));
}
`;

const LINE_VERTEX = /* glsl */ `
${PLACE_GLSL}
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(place(position), 1.0);
}
`;

const LINE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  gl_FragColor = vec4(uColor, uOpacity);
}
`;

interface Flight {
  start: number;
  fromTarget: Vector3;
  toTarget: Vector3;
  fromCamera: Vector3;
  toCamera: Vector3;
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function fallbackColor(name: string): string {
  return `hsl(${hashSeed(name) % 360}, 70%, 68%)`;
}

export class AreaGalaxyView extends ItemView {
  private teardown: () => void = () => {};
  private resize: () => void = () => {};
  private back: () => void = () => {};

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
    this.scope.register([], "Escape", () => {
      this.back();
      return false;
    });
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

  private archivedAreaFiles(live: Set<string>): TFile[] {
    return this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.startsWith(ARCHIVES_FOLDER) && f.path.split("/").length === 2)
      .filter((f) => this.app.metadataCache.getFileCache(f)?.frontmatter?.type === "area")
      .filter((f) => !live.has(f.basename));
  }

  private collect(): { files: TFile[]; notes: GalaxyNote[]; areaFiles: TFile[]; archived: Set<string> } {
    const liveFiles = getAllAreaFiles(this.app);
    const areaNames = new Set(liveFiles.map((f) => f.basename));
    const archivedFiles = this.archivedAreaFiles(areaNames);
    const archived = new Set(archivedFiles.map((f) => f.basename));
    const areaFiles = [...liveFiles, ...archivedFiles];
    const anchorPaths = new Set(areaFiles.map((f) => f.path));
    const files = this.app.vault.getMarkdownFiles().filter((f) => !f.path.startsWith(ASSETS_FOLDER));

    const backlinks = new Map<string, number>();
    for (const targets of Object.keys(this.app.metadataCache.resolvedLinks).map(
      (source) => this.app.metadataCache.resolvedLinks[source],
    )) {
      for (const target of Object.keys(targets)) backlinks.set(target, (backlinks.get(target) ?? 0) + 1);
    }

    const notes = files.map(
      (file): GalaxyNote => ({
        id: file.path,
        kind:
          file.path === NORTH_STAR_PATH
            ? "north"
            : file.path.startsWith(BRAIN_FOLDER)
              ? "brain"
              : file.path.startsWith(DAYS_FOLDER)
                ? "day"
                : "note",
        folder: file.path.includes("/") ? file.path.split("/")[0] : null,
        areas: areasOf(this.app, file),
        anchor: anchorPaths.has(file.path) ? file.basename : null,
        words: file.stat.size / 6,
        backlinks: backlinks.get(file.path) ?? 0,
      }),
    );
    return { files, notes, areaFiles, archived };
  }

  private render(): void {
    this.teardown();
    this.contentEl.empty();

    const { files, notes, areaFiles, archived } = this.collect();
    const fileByName = new Map(areaFiles.map((file) => [file.basename, file]));
    const galaxy = layoutGalaxy(
      areaFiles.map((file) => ({
        name: file.basename,
        parent: areasOf(this.app, file)[0] ?? null,
        archived: archived.has(file.basename),
      })),
      notes,
      { archivedFolders: [ARCHIVES_FOLDER.slice(0, -1)] },
    );
    const clusterByName = new Map(galaxy.clusters.map((c) => [c.name, c]));

    const colorOf = (area: string): string => {
      if (clusterByName.get(area)?.folder) return `hsl(${hashSeed(area) % 360}, 30%, 72%)`;
      const seen = new Set<string>();
      for (let n: string | null = area; n !== null && !seen.has(n); n = clusterByName.get(n)?.parent ?? null) {
        seen.add(n);
        const file = fileByName.get(n);
        const color = file && this.app.metadataCache.getFileCache(file)?.frontmatter?.color;
        if (isValidHex(color)) return color.trim();
      }
      return fallbackColor(clusterByName.get(area)?.root ?? area);
    };
    const starColor = (star: Star): string =>
      star.kind === "north"
        ? NORTH_STAR_COLOR
        : star.kind === "brain"
          ? BRAIN_COLOR
          : star.kind === "day"
            ? DAY_COLOR
            : star.area
              ? colorOf(star.area)
              : HALO_COLOR;

    const container = this.contentEl.createDiv({ cls: "area-galaxy-stage" });
    const labelLayer = this.contentEl.createDiv({ cls: "area-galaxy-labels" });
    const tooltip = this.contentEl.createDiv({ cls: "area-galaxy-tooltip is-hidden" });

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(BACKGROUND);
    container.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.5, galaxy.radius * (SKY_DISTANCE + 7));
    const home = { camera: new Vector3(0, galaxy.radius * 0.175, galaxy.radius * 0.95), target: new Vector3() };
    camera.position.copy(home.camera);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = !Platform.isMobile;
    controls.autoRotateSpeed = 0.25;
    controls.minDistance = 2;
    controls.maxDistance = galaxy.radius * 6;

    const uniforms = {
      uTime: { value: 0 },
      uIntro: { value: 0 },
      uScale: { value: 1 },
      uShowArchived: { value: 1 },
    };
    let showArchived = true;
    const visible = (star: Star) => showArchived || !star.archived;

    const n = galaxy.stars.length;
    const positions = new Float32Array(n * 3);
    const centers = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    const phases = new Float32Array(n);
    const kinds = new Float32Array(n);
    const dims = new Float32Array(n);
    const color = new Color();
    const white = new Color(1, 1, 1);
    const grey = new Color(ARCHIVE_GREY);
    galaxy.stars.forEach((star, i) => {
      positions.set([star.x, star.y, star.z], i * 3);
      centers.set([star.center.x, star.center.y, star.center.z], i * 3);
      color.setStyle(starColor(star));
      if (star.archived) color.lerp(grey, ARCHIVE_FADE);
      else if (star.kind === "note") color.lerp(white, LIGHTEN);
      dims[i] = star.archived ? 1 : 0;
      colors.set([color.r, color.g, color.b], i * 3);
      sizes[i] = star.size;
      phases[i] = (hashSeed(star.id) % 6283) / 1000;
      kinds[i] = KIND_CODE[star.kind];
    });

    const starGeometry = new BufferGeometry();
    starGeometry.setAttribute("position", new BufferAttribute(positions, 3));
    starGeometry.setAttribute("aCenter", new BufferAttribute(centers, 3));
    starGeometry.setAttribute("aColor", new BufferAttribute(colors, 3));
    starGeometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
    starGeometry.setAttribute("aPhase", new BufferAttribute(phases, 1));
    starGeometry.setAttribute("aKind", new BufferAttribute(kinds, 1));
    starGeometry.setAttribute("aDim", new BufferAttribute(dims, 1));
    const starMaterial = new ShaderMaterial({
      uniforms,
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    });
    const sky = (() => {
      const rand = seededRandom(hashSeed("sky"));
      const distance = galaxy.radius * SKY_DISTANCE;
      const pos = new Float32Array(SKY_STARS * 3);
      const col = new Float32Array(SKY_STARS * 3);
      const size = new Float32Array(SKY_STARS);
      const phase = new Float32Array(SKY_STARS);
      const tint = new Color();
      for (let i = 0; i < SKY_STARS; i++) {
        const y = rand() * 2 - 1;
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(1 - y * y);
        pos.set([Math.cos(a) * r * distance, y * distance, Math.sin(a) * r * distance], i * 3);
        tint.setStyle(SKY_TINTS[Math.floor(rand() * SKY_TINTS.length)]);
        col.set([tint.r, tint.g, tint.b], i * 3);
        size[i] = 1 + 1.5 * rand() ** 4;
        phase[i] = rand();
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(pos, 3));
      geometry.setAttribute("aColor", new BufferAttribute(col, 3));
      geometry.setAttribute("aSize", new BufferAttribute(size, 1));
      geometry.setAttribute("aPhase", new BufferAttribute(phase, 1));
      const material = new ShaderMaterial({
        uniforms: { uTime: uniforms.uTime, uPixelRatio: { value: renderer.getPixelRatio() } },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: AdditiveBlending,
      });
      const p = new Points(geometry, material);
      p.frustumCulled = false;
      p.renderOrder = -1;
      return p;
    })();
    scene.add(sky);

    const points = new Points(starGeometry, starMaterial);
    points.frustumCulled = false;
    scene.add(points);

    const lineMaterial = (hex: string, opacity: number) =>
      new ShaderMaterial({
        uniforms: { ...uniforms, uColor: { value: new Color(hex) }, uOpacity: { value: opacity } },
        vertexShader: LINE_VERTEX,
        fragmentShader: LINE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      });
    const lineGeometry = (pairs: [Star, Star][]) => {
      const geometry = new BufferGeometry();
      const pos = new Float32Array(pairs.length * 6);
      const cen = new Float32Array(pairs.length * 6);
      pairs.forEach(([a, b], i) => {
        pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
        cen.set([a.center.x, a.center.y, a.center.z, b.center.x, b.center.y, b.center.z], i * 6);
      });
      geometry.setAttribute("position", new BufferAttribute(pos, 3));
      geometry.setAttribute("aCenter", new BufferAttribute(cen, 3));
      return geometry;
    };

    const north = galaxy.stars.find((s) => s.kind === "north");
    const constellation = new LineSegments(
      lineGeometry(north ? galaxy.stars.filter((s) => s.kind === "brain").map((s): [Star, Star] => [north, s]) : []),
      lineMaterial(NORTH_STAR_COLOR, 0.12),
    );
    constellation.frustumCulled = false;
    scene.add(constellation);

    const hoverLines = new LineSegments(new BufferGeometry(), lineMaterial("#ffffff", 0.35));
    hoverLines.frustumCulled = false;
    scene.add(hoverLines);

    const indexOf = new Map(galaxy.stars.map((s, i) => [s.id, i]));
    const neighbours: number[][] = galaxy.stars.map(() => []);
    for (const source of Object.keys(this.app.metadataCache.resolvedLinks)) {
      const a = indexOf.get(source);
      if (a === undefined) continue;
      for (const target of Object.keys(this.app.metadataCache.resolvedLinks[source])) {
        const b = indexOf.get(target);
        if (b === undefined || b === a) continue;
        neighbours[a].push(b);
        neighbours[b].push(a);
      }
    }

    const labels = galaxy.clusters
      .filter((c) => !c.archived || c.parent !== null)
      .map((cluster) => {
        const el = labelLayer.createDiv({ cls: `area-galaxy-label depth-${cluster.depth}`, text: cluster.name });
        el.toggleClass("is-folder", cluster.folder);
        el.toggleClass("is-archived", cluster.archived);
        el.style.setProperty("--area-color", colorOf(cluster.name));
        el.addEventListener("click", (e) => {
          if (e.metaKey || e.ctrlKey) {
            const file = fileByName.get(cluster.name);
            if (file) openInTab(this.app, file);
            return;
          }
          flyTo(cluster);
        });
        return { el, cluster };
      });
    if (galaxy.stars.some((s) => s.archived)) {
      const toggle = this.contentEl.createEl("button", { cls: "area-galaxy-toggle is-active", text: "Archived" });
      toggle.addEventListener("click", () => {
        showArchived = !showArchived;
        uniforms.uShowArchived.value = showArchived ? 1 : 0;
        toggle.toggleClass("is-active", showArchived);
        setHovered(null);
      });
    }
    const northLabel = north ? labelLayer.createDiv({ cls: "area-galaxy-label is-north", text: "North Star" }) : null;
    northLabel?.addEventListener("click", () => {
      const file = files.find((f) => f.path === NORTH_STAR_PATH);
      if (file) openInTab(this.app, file);
    });

    let flight: Flight | null = null;
    const startFlight = (target: Vector3, cameraPos: Vector3) => {
      flight = {
        start: performance.now(),
        fromTarget: controls.target.clone(),
        toTarget: target,
        fromCamera: camera.position.clone(),
        toCamera: cameraPos,
      };
      controls.autoRotate = false;
    };
    let openParents = new Set<string>();
    let focused: Cluster | null = null;
    const focus = (cluster: Cluster | null) => {
      focused = cluster;
      openParents = new Set();
      for (let c = cluster; c; c = c.parent ? (clusterByName.get(c.parent) ?? null) : null) openParents.add(c.name);
      for (const { el, cluster: c } of labels) el.toggleClass("is-focused", c === cluster);
    };
    const flyTo = (cluster: Cluster) => {
      focus(cluster);
      const target = new Vector3(cluster.x, cluster.y, cluster.z);
      const dir = camera.position.clone().sub(controls.target).normalize();
      startFlight(target, target.clone().add(dir.multiplyScalar(cluster.extent * 2.5)));
    };

    const startedAt = performance.now();
    const elapsed = () => (performance.now() - startedAt) / 1000;
    const intro = () => Math.min(1, elapsed() / INTRO_SECONDS);
    const placed = (star: Star): Vec3 => {
      const p = swirl(star, star.center, elapsed());
      const k = ease(intro());
      return { x: p.x * k, y: p.y * k, z: p.z * k };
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

    let hovered: number | null = null;
    const setHovered = (i: number | null, x = 0, y = 0) => {
      if (i === null) {
        tooltip.addClass("is-hidden");
        renderer.domElement.style.cursor = "";
      } else {
        const star = galaxy.stars[i];
        const file = files[i];
        tooltip.empty();
        tooltip.createDiv({ cls: "area-galaxy-tooltip-title", text: file.basename });
        const meta =
          star.kind === "north"
            ? "North Star"
            : star.kind === "brain"
              ? "Brain"
              : star.kind === "day"
                ? "Days"
                : clusterByName.get(star.area ?? "")?.folder
                  ? star.area
                  : notes[i].areas.join(" · ");
        if (meta) tooltip.createDiv({ cls: "area-galaxy-tooltip-meta", text: meta });
        tooltip.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
        tooltip.removeClass("is-hidden");
        renderer.domElement.style.cursor = "pointer";
      }
      if (i === hovered) return;
      hovered = i;
      hoverLines.geometry.dispose();
      hoverLines.geometry =
        i === null
          ? new BufferGeometry()
          : lineGeometry(
              neighbours[i]
                .filter((j) => visible(galaxy.stars[j]))
                .map((j): [Star, Star] => [galaxy.stars[i], galaxy.stars[j]]),
            );
    };

    const pick = (x: number, y: number): number | null => {
      let best: number | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      galaxy.stars.forEach((star, i) => {
        if (!visible(star)) return;
        const p = project(placed(star));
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
      if (i !== null) openInTab(this.app, files[i], e.button === 1);
    };
    const onLeave = () => {
      pending = null;
      setHovered(null);
    };
    const goHome = () => {
      focus(null);
      startFlight(home.target.clone(), home.camera.clone());
      controls.autoRotate = !Platform.isMobile;
    };
    const onDouble = goHome;
    this.back = () => {
      if (!focused) return;
      const parent = focused.parent ? clusterByName.get(focused.parent) : undefined;
      if (parent && !parent.archived) flyTo(parent);
      else goHome();
    };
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
    const scaled = (c: Cluster) => () => {
      const k = ease(intro());
      return { x: c.x * k, y: c.y * k, z: c.z * k };
    };
    const labelEntries = [
      ...(northLabel ? [entry(northLabel, () => ({ x: 0, y: 0, z: 0 }), () => true, NORTH_LABEL_DROP_PX)] : []),
      ...labels
        .slice()
        .sort((a, b) => a.cluster.depth - b.cluster.depth || b.cluster.extent - a.cluster.extent)
        .map(({ el, cluster }) =>
          entry(
            el,
            scaled(cluster),
            () =>
              (cluster.parent === null || openParents.has(cluster.parent)) && (showArchived || !cluster.archived),
          ),
        ),
    ];

    const placeLabels = () => {
      const projected = labelEntries.map((e) => {
        const s = project(e.anchor());
        const visible = intro() >= 1 && e.show() && s.visible;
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
      uniforms.uTime.value = elapsed();
      uniforms.uIntro.value = intro();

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
      controls.dispose();
      for (const obj of [sky, points, constellation, hoverLines]) {
        obj.geometry.dispose();
        (obj.material as ShaderMaterial).dispose();
      }
      renderer.dispose();
      this.teardown = () => {};
      this.resize = () => {};
      this.back = () => {};
    };
  }
}
