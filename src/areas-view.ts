import {
  type App,
  debounce,
  ItemView,
  type TFile,
  type WorkspaceLeaf,
} from "obsidian";
import { noteAreas } from "./area-pill";
import {
  type AreaNode,
  collectAreaNames,
  getAreaHierarchy,
} from "./areas-hierarchy";
import type DynamicWidgetPlugin from "./main";
import {
  FOLDER_ICONS,
  FOLDER_ROLES,
  type FolderRole,
  inFolder,
  ORDER,
  isFilePrivate,
  isValidHex,
  noteBullet,
  redactText,
} from "./utils";

export const VIEW_TYPE_AREAS = "areas-view";

export class AreasView extends ItemView {
  contentEl: HTMLElement = document.createElement("div");
  private plugin: DynamicWidgetPlugin;

  constructor(leaf: WorkspaceLeaf, plugin: DynamicWidgetPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_AREAS;
  }

  getDisplayText(): string {
    return "Areas";
  }

  getIcon(): string {
    return "layout-grid";
  }

  refreshContent(): void {
    this.renderContent();
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass("areas-view-container");

    this.contentEl = container.createEl("div", {
      cls: "areas-view-content",
    });

    this.renderContent();

    const rerender = debounce(() => this.renderContent(), 500, true);
    this.registerEvent(this.app.metadataCache.on("changed", rerender));
    this.registerEvent(this.app.vault.on("create", rerender));
    this.registerEvent(this.app.vault.on("rename", rerender));
    this.registerEvent(this.app.vault.on("delete", rerender));
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onClose(): Promise<void> {
    this.contentEl = document.createElement("div");
  }

  private renderContent(): void {
    this.contentEl.empty();

    this.contentEl.createEl("div", {
      text: "Areas",
      cls: "areas-view-title",
    });

    const areas = getAreaHierarchy(this.app);
    if (areas.length === 0) {
      this.contentEl.createEl("p", {
        text: "No top-level areas found.",
        cls: "areas-view-empty",
      });
      return;
    }

    const counts = folderCounter(this.app);

    for (const node of areas) {
      const file = node.file;
      const metadata = this.app.metadataCache.getFileCache(file);
      const isPrivate =
        this.plugin.privateMode && isFilePrivate(this.app, file);

      const priority = metadata?.frontmatter?.priority;
      const name = isPrivate ? redactText(file.basename) : file.basename;
      const icon = noteBullet(this.app, file);
      const displayName =
        priority != null
          ? `${priority}. ${icon} ${name}`
          : `${icon} ${name} (No priority)`;

      const rawColor = metadata?.frontmatter?.color;
      const color =
        !isPrivate && isValidHex(rawColor) ? rawColor.trim() : null;

      const section = this.contentEl.createEl("section", {
        cls: "areas-view-section",
      });
      if (color) {
        section.classList.add("has-color");
        section.style.setProperty("--area-color", color);
      }

      const h1 = section.createEl("h1", {
        text: displayName,
        cls: "areas-view-heading",
      });

      if (isPrivate) {
        h1.classList.add("dynamic-widget-private");
      } else {
        h1.addEventListener("click", () => {
          this.app.workspace.getLeaf("tab").openFile(file);
        });
      }

      renderCounts(section, counts(node));

      const description = metadata?.frontmatter?.description;
      if (description) {
        const descText = isPrivate
          ? redactText(String(description))
          : String(description);
        const p = section.createEl("p", {
          text: descText,
          cls: "areas-view-description",
        });
        if (isPrivate) {
          p.classList.add("dynamic-widget-private");
        }
      }

      this.renderChildren(section, node.children, counts);
    }
  }

  private renderChildren(
    parent: HTMLElement,
    children: AreaNode[],
    counts: (node: AreaNode) => [FolderRole, number][],
  ): void {
    if (children.length === 0) return;
    const grid = parent.createDiv({ cls: "areas-view-grid" });

    for (const child of children) {
      const card = grid.createDiv({ cls: "areas-view-card" });
      this.areaLink(card.createDiv({ cls: "areas-view-card-title" }), child);
      renderCounts(card, counts(child));
      this.renderRows(card, child.children, counts);
    }
  }

  private renderRows(
    parent: HTMLElement,
    nodes: AreaNode[],
    counts: (node: AreaNode) => [FolderRole, number][],
  ): void {
    if (nodes.length === 0) return;
    const list = parent.createDiv({ cls: "areas-view-rows" });
    for (const node of nodes) {
      const row = list.createDiv({ cls: "areas-view-row" });
      this.areaLink(row, node);
      renderCounts(row, counts(node));
      this.renderRows(row, node.children, counts);
    }
  }

  private areaLink(parent: HTMLElement, node: AreaNode): void {
    const isPrivate =
      this.plugin.privateMode && isFilePrivate(this.app, node.file);
    const link = parent.createEl("a", {
      text: `${noteBullet(this.app, node.file)} ${
        isPrivate ? redactText(node.file.basename) : node.file.basename
      }`,
      cls: "dw-list-title areas-view-link",
    });
    if (isPrivate) {
      link.classList.add("dynamic-widget-private");
      return;
    }
    link.addEventListener("click", (e) => {
      e.preventDefault();
      this.app.workspace.getLeaf("tab").openFile(node.file);
    });
  }
}

const COUNTED_ROLES: FolderRole[] = [
  "inbox",
  "active",
  "waiting",
  "someday",
  "goals",
  "relationships",
  "resources",
  "events",
  "archives",
];

export function folderCounter(
  app: App,
): (node: AreaNode) => [FolderRole, number][] {
  const notes = app.vault.getMarkdownFiles().flatMap((file) => {
    const role = COUNTED_ROLES.find((r) => inFolder(file.path, r));
    return role ? [{ role, areas: noteAreas(app, file) }] : [];
  });

  return (node) => {
    const names = new Set(collectAreaNames(node));
    return ORDER.filter((role) => COUNTED_ROLES.includes(role)).map((role): [FolderRole, number] => [
      role,
      notes.filter(
        (n) => n.role === role && n.areas.some((a) => names.has(a)),
      ).length,
    ]).filter(([, count]) => count > 0);
  };
}

export function renderCounts(el: HTMLElement, counts: [FolderRole, number][]): void {
  if (counts.length === 0) return;
  const row = el.createDiv({ cls: "areas-view-counts" });
  for (const [role, count] of counts) {
    row.createSpan({
      cls: "areas-view-count",
      text: `${FOLDER_ICONS[role]} ${count}`,
      attr: { title: FOLDER_ROLES[role].label },
    });
  }
}
