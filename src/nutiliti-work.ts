export type PrHealth = "green" | "yellow" | "red" | "";

export interface WorkItem {
  number: number;
  title: string;
  url: string;
  type: "issue" | "pr";
  open: boolean;
  status: string;
  priority: string;
  effort: string;
  worktree: string;
  prUrl: string;
  prHealth: PrHealth;
}

interface HudItem {
  number?: number;
  title?: string;
  url?: string;
  type?: string;
  state?: string;
  status?: string;
  priorityColor?: string;
  effortColor?: string;
  wtPath?: string;
  prUrl?: string;
  prColor?: string;
}

const PRIORITY_BY_COLOR: Record<string, string> = { magenta: "Urgent", red: "High", yellow: "Medium", green: "Low" };
const EFFORT_BY_COLOR: Record<string, string> = { red: "High", yellow: "Medium", green: "Low" };
const PR_HEALTH = new Set<PrHealth>(["green", "yellow", "red"]);

export const STATUS_COLORS: Record<string, string> = {
  Triage: "#9198a1",
  "In Progress": "#ab7df8",
  Blocked: "#f85149",
  "In Review": "#d29922",
  Merged: "#3fb950",
};

export const PRIORITY_COLORS: Record<string, string> = {
  Urgent: "#db61a2",
  High: "#f85149",
  Medium: "#d29922",
  Low: "#3fb950",
};

export function parseWork(json: string): WorkItem[] {
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw)) return [];
  return (raw as HudItem[])
    .filter((r) => typeof r.number === "number" && typeof r.url === "string")
    .map((r) => ({
      number: r.number as number,
      title: r.title ?? `#${r.number}`,
      url: r.url as string,
      type: r.type === "pr" ? "pr" : "issue",
      open: r.state !== "CLOSED",
      status: r.status || "No Status",
      priority: PRIORITY_BY_COLOR[r.priorityColor ?? ""] ?? "",
      effort: EFFORT_BY_COLOR[r.effortColor ?? ""] ?? "",
      worktree: r.wtPath ?? "",
      prUrl: r.prUrl ?? "",
      prHealth: PR_HEALTH.has(r.prColor as PrHealth) ? (r.prColor as PrHealth) : "",
    }));
}

export function groupByStatus(items: WorkItem[]): [string, WorkItem[]][] {
  const groups = new Map<string, WorkItem[]>();
  for (const item of items) {
    const group = groups.get(item.status);
    if (group) group.push(item);
    else groups.set(item.status, [item]);
  }
  return [...groups];
}
