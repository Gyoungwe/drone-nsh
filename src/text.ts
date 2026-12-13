export function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatDurationCompact(ms?: number): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function textStats(text: string, trailingPolicy: "keep" | "drop-one") {
  const body = trailingPolicy === "drop-one" && text.endsWith("\n") ? text.slice(0, -1) : text;
  return { lines: body ? body.split("\n").length : 0, chars: text.length };
}

export function pathTail(cwd: string) {
  return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}
