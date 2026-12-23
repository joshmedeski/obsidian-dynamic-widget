import { debounce, ItemView } from "obsidian";
import { OTHER, type Slice, type VaultBreakdown, vaultBreakdown } from "./vault-breakdown";

export const VIEW_TYPE_VAULT_BREAKDOWN = "vault-breakdown-view";

const CENTER_X = 260;
const CENTER_Y = 170;
const RADIUS = 140;
const LABEL_GAP = 24;
const LABEL_LINE_HEIGHT = 18;
const CENTERED_LABEL_RANGE = 40;
const REFRESH_DELAY_MS = 200;

function pointAt(turn: number, radius: number): [number, number] {
  const angle = turn * 2 * Math.PI;
  return [CENTER_X + radius * Math.sin(angle), CENTER_Y - radius * Math.cos(angle)];
}

function slicePath({ start, end }: Slice): string {
  const middle = (start + end) / 2;
  const arcTo = (turn: number) => `A${RADIUS},${RADIUS} 0 0 1 ${pointAt(turn, RADIUS)}`;
  const arcs = `${arcTo(middle)} ${arcTo(end)}`;
  return end - start === 1
    ? `M${pointAt(start, RADIUS)} ${arcs} Z`
    : `M${CENTER_X},${CENTER_Y} L${pointAt(start, RADIUS)} ${arcs} Z`;
}

function labelAnchor(x: number): string {
  if (Math.abs(x - CENTER_X) < CENTERED_LABEL_RANGE) return "middle";
  return x > CENTER_X ? "start" : "end";
}

function notes(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "note" : "notes"}`;
}

export class VaultBreakdownView extends ItemView {
  private rendered = "";

  getViewType(): string {
    return VIEW_TYPE_VAULT_BREAKDOWN;
  }

  getDisplayText(): string {
    return "Vault Breakdown";
  }

  getIcon(): string {
    return "pie-chart";
  }

  // biome-ignore lint/suspicious/useAwait: Obsidian's API requires this to be async
  async onOpen(): Promise<void> {
    this.contentEl.addClass("vault-breakdown-view");
    const refresh = debounce(() => this.render(), REFRESH_DELAY_MS);
    this.registerEvent(this.app.vault.on("create", refresh));
    this.registerEvent(this.app.vault.on("delete", refresh));
    this.registerEvent(this.app.vault.on("rename", refresh));
    this.register(() => refresh.cancel());
    this.render();
  }

  private render(): void {
    const breakdown = vaultBreakdown(this.app.vault.getMarkdownFiles().map((file) => file.path));
    const key = JSON.stringify(breakdown);
    if (key === this.rendered) return;
    this.rendered = key;

    const focused = this.contentEl.querySelector<SVGElement>("path:focus")?.dataset.slice;
    this.contentEl.empty();
    const content = this.contentEl.createDiv("vault-breakdown-content");
    content.createEl("h2", { text: "Vault Breakdown" });
    content.createEl("p", {
      text: `${notes(breakdown.total)}, each counted once in its top-level folder`,
      cls: "vault-breakdown-total",
    });
    if (breakdown.total === 0) return;

    this.renderPie(content, breakdown.slices);
    this.renderTable(content, breakdown);
    if (focused) content.querySelector<SVGElement>(`path[data-slice="${focused}"]`)?.focus();
  }

  private renderPie(content: HTMLElement, slices: Slice[]): void {
    const chart = content.createDiv("vault-breakdown-chart");
    const svg = chart.createSvg("svg", {
      attr: {
        viewBox: "0 0 520 360",
        role: "group",
        "aria-label": "Pie chart of notes by top-level folder; the table below has every value",
      },
    });
    const tip = chart.createDiv("vault-breakdown-tip");
    tip.hide();

    const showTip = (text: string, clientX: number, clientY: number) => {
      tip.setText(text);
      tip.show();
      const box = chart.getBoundingClientRect();
      const left = Math.min(clientX - box.left + 12, box.width - tip.offsetWidth);
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${clientY - box.top - tip.offsetHeight - 12}px`;
    };

    for (const slice of slices) {
      const label = `${notes(slice.count)} in ${slice.name} (${slice.share})`;
      const path = svg.createSvg("path", {
        attr: { d: slicePath(slice), tabindex: 0, role: "img", "aria-label": label, "data-slice": slice.name },
      });
      path.addEventListener("pointermove", (event) => showTip(label, event.clientX, event.clientY));
      path.addEventListener("pointerleave", () => tip.hide());
      path.addEventListener("focus", () => {
        const box = path.getBoundingClientRect();
        showTip(label, box.x + box.width / 2, box.y + box.height / 2);
      });
      path.addEventListener("blur", () => tip.hide());

      const [x, y] = pointAt((slice.start + slice.end) / 2, RADIUS + LABEL_GAP);
      const anchor = labelAnchor(x);
      svg.createSvg("text", { attr: { x, y, "text-anchor": anchor } }).textContent = slice.name;
      svg.createSvg("text", {
        cls: "vault-breakdown-share",
        attr: { x, y: y + LABEL_LINE_HEIGHT, "text-anchor": anchor },
      }).textContent = slice.share;
    }
  }

  private renderTable(content: HTMLElement, { rows }: VaultBreakdown): void {
    const table = content.createEl("table", { cls: "vault-breakdown-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const text of ["Folder", "Notes", "Share"]) head.createEl("th", { text, attr: { scope: "col" } });

    const body = table.createEl("tbody");
    for (const row of rows) {
      const tr = body.createEl("tr");
      const name = tr.createEl("th", { attr: { scope: "row" } });
      name.createSpan({ cls: "vault-breakdown-swatch", attr: { "data-slice": row.slice } });
      name.appendText(row.label);
      tr.createEl("td", { text: row.count.toLocaleString() });
      tr.createEl("td", { text: row.share });
    }

    if (rows.filter((row) => row.slice === OTHER).length > 1) {
      content.createEl("p", { text: "The gray rows are combined as Other in the chart.", cls: "vault-breakdown-note" });
    }
  }
}
