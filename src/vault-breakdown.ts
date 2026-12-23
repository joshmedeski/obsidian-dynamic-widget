export const SLICE_FOLDERS = ["Projects", "Resources", "Relationships", "Days", "Archives", "Events"];

export const OTHER = "Other";

export interface FolderRow {
  folder: string;
  label: string;
  slice: string;
  count: number;
  share: string;
}

export interface Slice {
  name: string;
  count: number;
  share: string;
  start: number;
  end: number;
}

export interface VaultBreakdown {
  total: number;
  rows: FolderRow[];
  slices: Slice[];
}

export function formatShare(count: number, total: number): string {
  const percent = total === 0 ? 0 : (count / total) * 100;
  return percent > 0 && percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

function topFolder(path: string): string {
  const slash = path.indexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

export function vaultBreakdown(paths: string[]): VaultBreakdown {
  const total = paths.length;
  const counts = new Map<string, number>();
  for (const path of paths) {
    const folder = topFolder(path);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }

  const rows = [...counts]
    .map(([folder, count]) => ({
      folder,
      label: folder ? `${folder}/` : "Vault root",
      slice: SLICE_FOLDERS.includes(folder) ? folder : OTHER,
      count,
      share: formatShare(count, total),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const slices: Slice[] = [];
  let before = 0;
  for (const name of [...SLICE_FOLDERS, OTHER]) {
    const count = rows.filter((row) => row.slice === name).reduce((sum, row) => sum + row.count, 0);
    if (count === 0) continue;
    const start = before / total;
    before += count;
    slices.push({ name, count, share: formatShare(count, total), start, end: before / total });
  }

  return { total, rows, slices };
}
