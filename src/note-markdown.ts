export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  mark?: boolean;
  code?: boolean;
  link?: boolean;
}

export type Block =
  | { kind: "heading"; level: number; runs: Run[] }
  | { kind: "paragraph"; runs: Run[] }
  | { kind: "item"; depth: number; marker: string; runs: Run[] }
  | { kind: "quote"; runs: Run[] }
  | { kind: "callout"; runs: Run[] }
  | { kind: "table"; rows: Run[][][] }
  | { kind: "rule" };

type Style = Omit<Run, "text">;

const INLINE: [RegExp, (m: RegExpExecArray, style: Style) => Run[]][] = [
  [/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/y, () => []],
  [/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/y, (m, s) => [{ ...s, link: true, text: m[2] ?? m[1].replace(/#.*/, "").split("/").pop() ?? m[1] }]],
  [/\[([^\]]+)\]\(([^)]+)\)/y, (m, s) => inline(m[1], { ...s, link: true })],
  [/`([^`]+)`/y, (m, s) => [{ ...s, code: true, text: m[1] }]],
  [/\*\*(.+?)\*\*|__(.+?)__/y, (m, s) => inline(m[1] ?? m[2], { ...s, bold: true })],
  [/==(.+?)==/y, (m, s) => inline(m[1], { ...s, mark: true })],
  [/\*(?!\s)(.+?)\*|\b_(?!\s)(.+?)_\b/y, (m, s) => inline(m[1] ?? m[2], { ...s, italic: true })],
];

export function inline(text: string, style: Style = {}): Run[] {
  const runs: Run[] = [];
  let plain = "";
  const flush = () => {
    if (plain) runs.push({ ...style, text: plain });
    plain = "";
  };
  for (let i = 0; i < text.length; ) {
    const hit = INLINE.find(([re]) => ((re.lastIndex = i), re.test(text)));
    if (!hit) {
      plain += text[i++];
      continue;
    }
    const [re, make] = hit;
    re.lastIndex = i;
    const m = re.exec(text) as RegExpExecArray;
    flush();
    runs.push(...make(m, style));
    i += m[0].length;
  }
  flush();
  return runs;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => inline(c.trim()));

export function parseNote(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*!\[\[[^\]]*\]\]\s*$/.test(line)) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,6})\s+(.*)/))) blocks.push({ kind: "heading", level: m[1].length, runs: inline(m[2]) });
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) blocks.push({ kind: "rule" });
    else if ((m = line.match(/^>\s?(.*)/))) {
      const callout = m[1].match(/^\[!(\w+)\][+-]?\s*(.*)/);
      if (callout) {
        const title = callout[2] || callout[1][0].toUpperCase() + callout[1].slice(1);
        blocks.push({ kind: "callout", runs: inline(title) });
        continue;
      }
      const text = [m[1]];
      while (lines[i + 1]?.match(/^>\s?\S/)) text.push(lines[++i].replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", runs: inline(text.join(" ")) });
    } else if ((m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)/))) {
      const depth = Math.floor(m[1].replace(/\t/g, "  ").length / 2);
      blocks.push({ kind: "item", depth, marker: /\d/.test(m[2]) ? m[2] : "•", runs: inline(m[3]) });
    } else if (line.trim().startsWith("|")) {
      const rows: Run[][][] = [];
      for (; lines[i]?.trim().startsWith("|"); i++) if (!/^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(cells(lines[i]));
      i--;
      blocks.push({ kind: "table", rows });
    } else {
      const text = [line.trim()];
      while (lines[i + 1]?.trim() && !/^(#{1,6}\s|>|\s*([-*+]|\d+[.)])\s|\s*\|)/.test(lines[i + 1])) text.push(lines[++i].trim());
      blocks.push({ kind: "paragraph", runs: inline(text.join(" ")) });
    }
  }
  return blocks;
}
