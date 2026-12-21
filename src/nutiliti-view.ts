import { type App, Platform, type TFile } from "obsidian";
import { areasOf, getAreaAncestors } from "./areas-hierarchy";
import { HomeView } from "./home-view";
import {
  activeProjects,
  ago,
  filesIn,
  type HomeColumn,
  type HomeWidget,
  renderPeople,
  renderProjects,
  type WidgetContext,
} from "./home-widgets";
import { noteRow } from "./note-row";
import {
  groupByStatus,
  PRIORITY_COLORS,
  type PrHealth,
  STATUS_COLORS,
  type WorkItem,
  parseWork,
} from "./nutiliti-work";
import { isFilePrivate, FOLDERS, areaNotePath } from "./utils";

export const VIEW_TYPE_NUTILITI = "dynamic-nutiliti-view";

const AREA = "Nutiliti";
const HUD_FILE = "nutiliti-work";
const GROUP_LIMIT = 8;
const PR_BULLETS: Record<PrHealth, string> = { green: "🟢", yellow: "🟡", red: "🔴", "": "⚪" };

type NodeFs = typeof import("node:fs");

function nodeModule<T>(id: string): T | null {
  if (!Platform.isDesktopApp) return null;
  const load = (window as unknown as { require?: (id: string) => unknown }).require;
  try {
    return load ? (load(id) as T) : null;
  } catch {
    return null;
  }
}

function hudDir(): string | null {
  const os = nodeModule<typeof import("node:os")>("node:os");
  return os ? `${os.homedir()}/.cache/hud` : null;
}

async function loadWork(): Promise<{ items: WorkItem[]; syncedAt: number } | null> {
  const fs = nodeModule<NodeFs>("node:fs");
  const dir = hudDir();
  if (!fs || !dir) return null;
  try {
    const path = `${dir}/${HUD_FILE}`;
    const [json, stat] = await Promise.all([fs.promises.readFile(path, "utf8"), fs.promises.stat(path)]);
    return { items: parseWork(json), syncedAt: stat.mtimeMs };
  } catch {
    return null;
  }
}

function inArea(app: App, file: TFile): boolean {
  return areasOf(app, file).some((area) => area === AREA || getAreaAncestors(app, area).includes(AREA));
}

function areaIsPrivate(ctx: WidgetContext): boolean {
  if (!ctx.plugin.privateMode) return false;
  const file = ctx.app.vault.getFileByPath(areaNotePath(AREA));
  return file ? isFilePrivate(ctx.app, file) : false;
}

function pill(el: HTMLElement, text: string, color?: string): void {
  const span = el.createSpan({ text, cls: color ? "area-pill" : "home-project-tag" });
  if (color) span.style.setProperty("--area-color", color);
}

function workRow(ctx: WidgetContext, ul: HTMLElement, item: WorkItem, bullet: string, url = item.url): void {
  const hidden = areaIsPrivate(ctx);
  const { metaEl } = noteRow(ul, ctx.app, ctx.plugin.privateMode, {
    bullet,
    title: item.title,
    description: `#${item.number}`,
    isPrivate: hidden,
    onActivate: hidden ? undefined : () => window.open(url),
  });
  pill(metaEl, item.status, STATUS_COLORS[item.status] ?? "var(--text-faint)");
  if (item.priority) pill(metaEl, item.priority, PRIORITY_COLORS[item.priority]);
  if (item.effort) pill(metaEl, `${item.effort} effort`);
  if (item.prUrl && !hidden && url !== item.prUrl) {
    const pr = metaEl.createSpan({ text: `${PR_BULLETS[item.prHealth]} PR`, cls: "home-project-tag is-clickable" });
    pr.addEventListener("click", (event) => {
      event.stopPropagation();
      window.open(item.prUrl);
    });
  }
}

function workList(
  el: HTMLElement,
  items: WorkItem[],
  row: (ul: HTMLElement, item: WorkItem) => void,
  limit = Infinity,
): void {
  const ul = el.createEl("ul", { cls: "dw-list" });
  for (const item of items.slice(0, limit)) row(ul, item);
  if (items.length <= limit) return;
  const more = el.createDiv({ text: `+${items.length - limit} more`, cls: "home-widget-more is-clickable" });
  more.addEventListener("click", () => {
    more.remove();
    for (const item of items.slice(limit)) row(ul, item);
  });
}

function workWidget(
  id: string,
  title: string,
  column: HomeColumn,
  render: (el: HTMLElement, ctx: WidgetContext, items: WorkItem[]) => void,
): HomeWidget {
  return {
    id,
    title,
    column,
    async render(el, ctx) {
      const work = await loadWork();
      if (!work) {
        el.createEl("p", { text: `No hud data in ~/.cache/hud/${HUD_FILE}.`, cls: "home-widget-empty" });
        return;
      }
      render(el, ctx, work.items);
    },
  };
}

const projects: HomeWidget = {
  id: "nutiliti-projects",
  title: "🏘️ Projects",
  count: (app) => activeProjects(app).filter((f) => inArea(app, f)).length,
  column: "main",
  render: (el, ctx) => renderProjects(el, ctx, activeProjects(ctx.app).filter((f) => inArea(ctx.app, f))),
};

const pullRequests = workWidget("nutiliti-prs", "🔀 Pull Requests", "side", (el, ctx, items) => {
  const prs = items.filter((i) => i.open && i.prUrl);
  if (prs.length === 0) {
    el.createEl("p", { text: "No open pull requests.", cls: "home-widget-empty" });
    return;
  }
  workList(el, prs, (ul, item) => workRow(ctx, ul, item, PR_BULLETS[item.prHealth], item.prUrl));
});

const worktrees = workWidget("nutiliti-worktrees", "🌿 Worktrees", "main", (el, ctx, items) => {
  const trees = items.filter((i) => i.worktree);
  if (trees.length === 0) {
    el.createEl("p", { text: "No worktrees.", cls: "home-widget-empty" });
    return;
  }
  workList(el, trees, (ul, item) => workRow(ctx, ul, item, "🌿"));
});

const board: HomeWidget = {
  id: "nutiliti-board",
  title: "🎫 Issues",
  column: "main",
  async render(el, ctx) {
    const work = await loadWork();
    if (!work) {
      el.createEl("p", { text: `No hud data in ~/.cache/hud/${HUD_FILE}.`, cls: "home-widget-empty" });
      return;
    }
    el.createEl("p", { text: `Synced ${ago(work.syncedAt)} by hud`, cls: "home-widget-empty" });
    for (const [status, group] of groupByStatus(work.items)) {
      el.createEl("h4", { text: `${status} (${group.length})`, cls: "dynamic-widget-time-group-label" });
      workList(el, group, (ul, item) => workRow(ctx, ul, item, item.type === "pr" ? "🔀" : "🎫"), GROUP_LIMIT);
    }
  },
};

const people: HomeWidget = {
  id: "nutiliti-people",
  title: "",
  column: "main",
  render(el, ctx) {
    const files = filesIn(ctx.app, FOLDERS.relationships)
      .filter((f) => inArea(ctx.app, f))
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
    if (files.length === 0) {
      el.createEl("p", { text: "No Nutiliti relationships yet.", cls: "home-widget-empty" });
      return;
    }
    renderPeople(el, ctx, files);
  },
};

export class NutilitiView extends HomeView {
  protected widgets = [projects, people, worktrees, board, pullRequests];

  getViewType(): string {
    return VIEW_TYPE_NUTILITI;
  }

  getDisplayText(): string {
    return AREA;
  }

  getIcon(): string {
    return "briefcase";
  }

  async onOpen(): Promise<void> {
    await super.onOpen();
    const fs = nodeModule<NodeFs>("node:fs");
    const dir = hudDir();
    if (!fs || !dir) return;
    try {
      const watcher = fs.watch(dir, (_event, name) => {
        if (name === HUD_FILE) this.scheduleRefresh();
      });
      this.register(() => watcher.close());
    } catch {
      return;
    }
  }
}
