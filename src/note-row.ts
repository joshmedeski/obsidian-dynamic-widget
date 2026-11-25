import type { App, TFile } from "obsidian";
import { appendAreaPills } from "./area-pill";
import { redactText, resolveCoverFile } from "./utils";

export interface NoteRowOptions {
  bullet: string;
  title: string;
  cover?: TFile | null;
  description?: string;
  descriptionCls?: string;
  areas?: string[];
  isActive?: boolean;
  isPrivate?: boolean;
  onActivate?: () => void;
}

export function noteCover(app: App, file: TFile): TFile | null {
  return resolveCoverFile(app, app.metadataCache.getFileCache(file)?.frontmatter?.cover, file.path);
}

export function noteRow(
  ulEl: Element,
  app: App,
  privateMode: boolean,
  options: NoteRowOptions,
): { liEl: HTMLElement; titleEl: HTMLElement; metaEl: HTMLElement } {
  const isActive = options.isActive ?? false;
  const isPrivate = options.isPrivate ?? false;

  const liEl = ulEl.createEl("li", { cls: "dw-list-item is-row" });
  const cover = isPrivate ? null : options.cover;
  if (cover) {
    liEl.addClass("has-cover");
    liEl.createEl("img", {
      cls: "dw-list-cover",
      attr: { src: app.vault.getResourcePath(cover), alt: "" },
    });
  } else {
    liEl.style.setProperty("--emoji-bullet", `"${options.bullet}"`);
  }

  const titleEl = liEl.createEl(isActive ? "span" : "div", {
    text: isPrivate ? redactText(options.title) : options.title,
    cls: isActive ? "dynamic-widget-active-file" : "dw-list-title",
  });
  if (isPrivate) titleEl.addClass("dynamic-widget-private");

  const metaEl = liEl.createDiv({
    cls: options.descriptionCls ? `dw-list-meta ${options.descriptionCls}` : "dw-list-meta",
  });
  if (options.description) metaEl.createSpan({ text: options.description });
  appendAreaPills(metaEl, app, isPrivate ? [] : (options.areas ?? []), privateMode);

  const onActivate = options.onActivate;
  if (!isActive && onActivate) {
    const activate = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
      onActivate();
    };
    liEl.setAttribute("role", "button");
    liEl.setAttribute("tabindex", "0");
    liEl.addEventListener("click", activate);
    liEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") activate(event);
    });
  }

  return { liEl, titleEl, metaEl };
}
