type Span = { startDate: Date; endDate: Date };

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const start = addDays(first, -first.getDay());
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weeks = Math.ceil((first.getDay() + daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

export function eventsOnDay<T extends Span>(events: T[], day: Date): T[] {
  const dayStart = day.getTime();
  const dayEnd = addDays(day, 1).getTime();
  return events.filter((ev) => {
    const start = ev.startDate.getTime();
    return (start >= dayStart && start < dayEnd) || (start < dayStart && ev.endDate.getTime() > dayStart);
  });
}

export interface CoverLayout {
  rows: number[][];
  heights: number[];
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function splitRows(ratios: number[], count: number): number[][] {
  const target = sum(ratios) / count;
  const rows: number[][] = Array.from({ length: count }, () => []);
  let before = 0;
  ratios.forEach((ratio, i) => {
    rows[Math.min(count - 1, Math.floor((before + ratio / 2) / target))].push(i);
    before += ratio;
  });
  return rows.filter((row) => row.length > 0);
}

export function packCovers(ratios: number[], width: number, height: number, gap: number): CoverLayout {
  let best: CoverLayout & { area: number } = { rows: [], heights: [], area: -1 };
  for (let count = 1; count <= ratios.length; count++) {
    const rows = splitRows(ratios, count);
    if (rows.length < count) continue;
    const rowRatios = rows.map((row) => sum(row.map((i) => ratios[i])));
    const natural = rows.map((row, j) => (width - gap * (row.length - 1)) / rowRatios[j]);
    const room = height - gap * (rows.length - 1);
    if (room <= 0) break;
    const scale = Math.min(1, room / sum(natural));
    const heights = natural.map((h) => h * scale);
    const area = sum(heights.map((h, j) => h * h * rowRatios[j]));
    if (area > best.area) best = { rows, heights, area };
  }
  return { rows: best.rows, heights: best.heights };
}
