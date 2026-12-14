const INTERNAL_HIDDEN_SEGMENTS = new Set(["node_modules", "__pycache__"]);

function isAbsolutePath(value: string): boolean {
  return value.startsWith("/") || value.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(value);
}

/**
 * Returns true if the given filename or relative path contains any segment
 * starting with "." (e.g. `.git`, `.DS_Store`, `.obsidian`, `.trash`, `.venv`,
 * `.drone`, `.pi`) or matching internal directories (`node_modules`, `__pycache__`).
 */
export function isHiddenEntryName(nameOrPath: string): boolean {
  const trimmed = nameOrPath.trim();
  if (!trimmed) return false;
  const segments = trimmed.split(/[\\/]+/);
  for (const seg of segments) {
    if (!seg) continue;
    if (seg.startsWith(".") || INTERNAL_HIDDEN_SEGMENTS.has(seg)) {
      return true;
    }
  }
  return false;
}

export interface HiddenFilterEntry {
  readonly name?: string;
  readonly path?: string;
}

export interface FilteredEntriesResult<T> {
  readonly visible: T[];
  readonly hiddenCount: number;
}

function isEntryHidden(entry: HiddenFilterEntry): boolean {
  if (entry.name && isHiddenEntryName(entry.name)) {
    return true;
  }
  if (entry.path) {
    if (!entry.name) {
      return isHiddenEntryName(entry.path);
    }
    if (!isAbsolutePath(entry.path) && isHiddenEntryName(entry.path)) {
      return true;
    }
  }
  return false;
}

/**
 * Filters entries according to `showHidden`.
 * Always returns the total count of hidden entries in `hiddenCount` so callers
 * can render a toggle ("Show hidden files (N)" / "Hide dotfiles") even while
 * hidden entries are currently shown.
 */
export function filterVisibleEntries<T extends HiddenFilterEntry>(
  entries: readonly T[],
  showHidden: boolean,
): FilteredEntriesResult<T> {
  const visible: T[] = [];
  let hiddenCount = 0;
  for (const entry of entries) {
    if (isEntryHidden(entry)) {
      hiddenCount += 1;
      if (showHidden) {
        visible.push(entry);
      }
    } else {
      visible.push(entry);
    }
  }
  return { visible, hiddenCount };
}
