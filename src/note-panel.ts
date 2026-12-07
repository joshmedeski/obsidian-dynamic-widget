import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import type { Block, Run } from "./note-markdown";

const PX_PER_M = 2400;
const MAX_PX = 8192;
const PAD = 40;
const TEXT = "#1d1d22";
const MUTED = "#6b6b73";
const LINK = "#5a3fd1";
const MARK = "#fff3a3";
const CODE_BG = "#ececf0";
const RULE = "#dcdce0";
const QUOTE_BAR = "#8a7fd8";
const BODY = { size: 28, line: 40 };
const HEADINGS = [52, 44, 38, 34, 30, 28];
const CELL_PAD = 12;

const font = (run: Run, size: number, weight = 400) =>
  `${run.italic ? "italic " : ""}${run.bold ? 700 : weight} ${size}px ${run.code ? "ui-monospace, monospace" : "system-ui, sans-serif"}`;

interface Word {
  text: string;
  run: Run;
  width: number;
  space: number;
}

function words(ctx: CanvasRenderingContext2D, runs: Run[], size: number, weight: number): Word[] {
  const out: Word[] = [];
  for (const run of runs) {
    ctx.font = font(run, size, weight);
    const space = ctx.measureText(" ").width;
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        if (out.length) out[out.length - 1].space = space;
        continue;
      }
      out.push({ text: part, run, width: ctx.measureText(part).width, space: 0 });
    }
  }
  return out;
}

function lay(ctx: CanvasRenderingContext2D, runs: Run[], size: number, width: number, weight = 400): { word: Word; x: number }[][] {
  const lines: { word: Word; x: number }[][] = [[]];
  let x = 0;
  for (const word of words(ctx, runs, size, weight)) {
    if (x > 0 && x + word.width > width) {
      lines.push([]);
      x = 0;
    }
    lines[lines.length - 1].push({ word, x });
    x += word.width + word.space;
  }
  return lines;
}

function paint(ctx: CanvasRenderingContext2D, lines: { word: Word; x: number }[][], left: number, top: number, size: number, line: number, color: string, weight = 400): number {
  ctx.textBaseline = "middle";
  lines.forEach((words, row) => {
    const y = top + row * line + line / 2;
    words.forEach(({ word, x }, i) => {
      const { run } = word;
      const next = words[i + 1]?.word.run;
      const w = word.width + (next && next.mark === run.mark && next.code === run.code ? word.space : 0);
      if (run.mark || run.code) {
        ctx.fillStyle = run.mark ? MARK : CODE_BG;
        ctx.fillRect(left + x, y - line / 2 + 4, w, line - 8);
      }
      ctx.font = font(run, size, weight);
      ctx.fillStyle = run.link ? LINK : color;
      ctx.fillText(word.text, left + x, y);
    });
  });
  return lines.length * line;
}

function table(ctx: CanvasRenderingContext2D | null, measure: CanvasRenderingContext2D, rows: Run[][][], left: number, top: number, width: number): number {
  const columns = Math.max(...rows.map((r) => r.length));
  const natural = Array.from({ length: columns }, (_, c) =>
    Math.max(40, ...rows.map((r, i) => words(measure, r[c] ?? [], BODY.size, i === 0 ? 700 : 400).reduce((sum, w) => sum + w.width + w.space, 0))),
  );
  const total = natural.reduce((a, b) => a + b, 0);
  const widths = natural.map((n) => (total <= width ? n + (width - total) / columns : (n / total) * width));
  let y = top;
  rows.forEach((row, i) => {
    let x = left;
    const laid = widths.map((w, c) => lay(measure, row[c] ?? [], BODY.size, w - 2 * CELL_PAD, i === 0 ? 700 : 400));
    const h = Math.max(...laid.map((l) => l.length)) * BODY.line + CELL_PAD;
    laid.forEach((lines, c) => {
      if (ctx) paint(ctx, lines, x + CELL_PAD, y + CELL_PAD / 2, BODY.size, BODY.line, TEXT, i === 0 ? 700 : 400);
      x += widths[c];
    });
    y += h;
    if (ctx) {
      ctx.fillStyle = RULE;
      ctx.fillRect(left, y - 1, width, 2);
    }
  });
  return y - top;
}

function render(ctx: CanvasRenderingContext2D | null, measure: CanvasRenderingContext2D, title: string, meta: string, blocks: Block[], width: number): number {
  const inner = width - 2 * PAD;
  let y = PAD;
  const text = (runs: Run[], size: number, line: number, color: string, left = PAD, w = inner, weight = 400) => {
    const lines = lay(measure, runs, size, w, weight);
    y += ctx ? paint(ctx, lines, left, y, size, line, color, weight) : lines.length * line;
  };
  text([{ text: title, bold: true }], 46, 56, TEXT);
  text([{ text: meta }], 30, 44, MUTED, PAD, inner, 500);
  let previous: Block["kind"] = "heading";
  for (const block of blocks) {
    y += previous === "callout" ? 0 : block.kind === "heading" ? 24 : block.kind === "item" && previous === "item" ? 8 : 14;
    previous = block.kind;
    if (block.kind === "heading") {
      const size = HEADINGS[block.level - 1];
      text(block.runs, size, size * 1.3, TEXT, PAD, inner, 700);
    } else if (block.kind === "paragraph") text(block.runs, BODY.size, BODY.line, TEXT);
    else if (block.kind === "item") {
      const indent = PAD + block.depth * 36;
      if (ctx) {
        ctx.font = font({ text: "" }, BODY.size);
        ctx.fillStyle = MUTED;
        ctx.textBaseline = "middle";
        ctx.fillText(block.marker, indent, y + BODY.line / 2);
      }
      text(block.runs, BODY.size, BODY.line, TEXT, indent + 36, inner - (indent - PAD) - 36);
    } else if (block.kind === "callout" || block.kind === "quote") {
      const start = y;
      text(block.runs, BODY.size, BODY.line, block.kind === "callout" ? QUOTE_BAR : TEXT, PAD + 24, inner - 24, block.kind === "callout" ? 700 : 400);
      if (ctx) {
        ctx.fillStyle = QUOTE_BAR;
        ctx.fillRect(PAD, start, 6, y - start);
      }
    } else if (block.kind === "table") y += table(ctx, measure, block.rows, PAD, y, inner);
    else {
      if (ctx) {
        ctx.fillStyle = RULE;
        ctx.fillRect(PAD, y + 10, inner, 2);
      }
      y += 22;
    }
  }
  return y + PAD;
}

export interface NotePanel {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  scroll(metres: number): void;
  dispose(): void;
}

export function notePanel(title: string, meta: string, blocks: Block[], widthM: number, heightM: number): NotePanel {
  const width = Math.round(widthM * PX_PER_M);
  const view = Math.round(heightM * PX_PER_M);
  const measure = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  const full = Math.min(MAX_PX, Math.ceil(render(null, measure, title, meta, blocks, width)));
  const height = Math.max(view, full);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  render(ctx, measure, title, meta, blocks, width);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.repeat.y = view / height;
  const material = new MeshBasicMaterial({ map: texture, transparent: true, depthTest: false });
  const mesh = new Mesh(new PlaneGeometry(widthM, heightM), material);
  mesh.renderOrder = 2;
  let top = 0;
  const place = () => {
    texture.offset.y = 1 - texture.repeat.y - top / height;
  };
  place();
  return {
    mesh,
    scroll(metres) {
      top = Math.max(0, Math.min(height - view, top + metres * PX_PER_M));
      place();
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      texture.dispose();
      material.dispose();
    },
  };
}
