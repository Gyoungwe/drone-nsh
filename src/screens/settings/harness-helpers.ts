import type {
  HarnessConfigSnapshot,
  HarnessEvaporationKey,
  HarnessEvaporationOverride,
  HarnessOverridePayload,
  HarnessPromptFragment,
  HarnessScope,
} from "../../client";

export const HARNESS_PROMPT_MAX_CHARS = 4000;

export const HARNESS_MODULES = [
  "promptFragments",
  "domainAliases",
  "deliveryStyle",
  "evaporation",
] as const;

export type HarnessModuleId = (typeof HARNESS_MODULES)[number];
export type FragmentError = "empty" | "duplicate" | "tooLong" | null;
export type EvaporationError = "nan" | "range" | null;

export function countChars(text: string): number {
  return [...text].length;
}

export function shortHash(hash: string | null | undefined): string {
  const clean = (hash ?? "").trim();
  if (!clean) return "—";
  return clean.length > 10 ? clean.slice(0, 10) : clean;
}

export function isProjectLayerLocked(snapshot: HarnessConfigSnapshot | null): boolean {
  if (!snapshot) return true;
  return !snapshot.projectCwd || !snapshot.projectTrusted;
}

export function cloneOverride(src: HarnessOverridePayload | undefined): HarnessOverridePayload {
  if (!src) return {};
  const next: HarnessOverridePayload = {};
  if (src.promptFragments) {
    next.promptFragments = src.promptFragments.map((item) => ({ ...item }));
  }
  if (src.domainAliases) {
    const aliases: Record<string, string[]> = {};
    for (const [domain, tags] of Object.entries(src.domainAliases)) {
      aliases[domain] = [...tags];
    }
    next.domainAliases = aliases;
  }
  if (src.deliveryStyle) {
    next.deliveryStyle = { ...src.deliveryStyle };
  }
  if (src.evaporation) {
    next.evaporation = { ...src.evaporation };
  }
  return next;
}

export function getScopeOverride(
  snapshot: HarnessConfigSnapshot,
  scope: HarnessScope,
): HarnessOverridePayload {
  return cloneOverride(scope === "global" ? snapshot.globalOverride : snapshot.projectOverride);
}

export function evaporationToInputs(
  override: HarnessOverridePayload,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!override.evaporation) return out;
  for (const [key, value] of Object.entries(override.evaporation)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = String(value);
    }
  }
  return out;
}

export function countModuleOverrides(
  draft: HarnessOverridePayload,
  numberInputs: Record<string, string>,
  moduleId: HarnessModuleId,
): number {
  switch (moduleId) {
    case "promptFragments":
      return draft.promptFragments?.length ?? 0;
    case "domainAliases": {
      const entries = Object.values(draft.domainAliases ?? {});
      return entries.reduce((sum, list) => sum + list.length, 0);
    }
    case "deliveryStyle": {
      const ds = draft.deliveryStyle;
      if (!ds) return 0;
      let count = 0;
      if (ds.verbosity !== undefined) count += 1;
      if (ds.language !== undefined) count += 1;
      if (ds.includeEvidenceSummary !== undefined) count += 1;
      if (ds.customNote !== undefined && ds.customNote.trim().length > 0) count += 1;
      return count;
    }
    case "evaporation":
      return Object.values(numberInputs).filter((v) => v.trim().length > 0).length;
  }
}

export function validatePromptFragment(
  item: HarnessPromptFragment,
  all: readonly HarnessPromptFragment[],
): FragmentError {
  if (!item.id.trim() || !item.title.trim() || !item.content.trim()) {
    return "empty";
  }
  if (countChars(item.content) > HARNESS_PROMPT_MAX_CHARS) {
    return "tooLong";
  }
  const normalized = item.id.trim();
  if (all.filter((other) => other.id.trim() === normalized).length > 1) {
    return "duplicate";
  }
  return null;
}

export function validateEvaporationInput(
  key: HarnessEvaporationKey,
  raw: string,
  bounds: HarnessConfigSnapshot["evaporationBounds"],
): EvaporationError {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return "nan";
  const range = bounds[key];
  if (range && (num < range.min || num > range.max)) return "range";
  return null;
}

export function hasDraftValidationErrors(
  draft: HarnessOverridePayload,
  numberInputs: Record<string, string>,
  bounds: HarnessConfigSnapshot["evaporationBounds"],
): boolean {
  const fragments = draft.promptFragments ?? [];
  for (const item of fragments) {
    if (validatePromptFragment(item, fragments) !== null) return true;
  }
  for (const key of Object.keys(bounds) as HarnessEvaporationKey[]) {
    if (validateEvaporationInput(key, numberInputs[key] ?? "", bounds) !== null) {
      return true;
    }
  }
  return false;
}

export function buildSaveOverridePayload(
  draft: HarnessOverridePayload,
  numberInputs: Record<string, string>,
  bounds: HarnessConfigSnapshot["evaporationBounds"],
): HarnessOverridePayload {
  const payload: HarnessOverridePayload = {};
  if (draft.promptFragments && draft.promptFragments.length > 0) {
    payload.promptFragments = draft.promptFragments.map((item) => ({
      id: item.id.trim(),
      title: item.title.trim(),
      content: item.content,
      enabled: item.enabled,
    }));
  }
  if (draft.domainAliases) {
    const cleaned: Record<string, string[]> = {};
    for (const [domain, tags] of Object.entries(draft.domainAliases)) {
      const valid = tags.map((t) => t.trim()).filter(Boolean);
      if (valid.length > 0) cleaned[domain] = valid;
    }
    if (Object.keys(cleaned).length > 0) {
      payload.domainAliases = cleaned;
    }
  }
  if (draft.deliveryStyle) {
    const ds = draft.deliveryStyle;
    const hasStyle =
      ds.verbosity !== undefined ||
      ds.language !== undefined ||
      ds.includeEvidenceSummary !== undefined ||
      (ds.customNote !== undefined && ds.customNote.trim().length > 0);
    if (hasStyle) {
      payload.deliveryStyle = { ...ds };
    }
  }
  const evap: HarnessEvaporationOverride = {};
  for (const key of Object.keys(bounds) as HarnessEvaporationKey[]) {
    const trimmed = (numberInputs[key] ?? "").trim();
    if (!trimmed) continue;
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      evap[key] = num;
    }
  }
  if (Object.keys(evap).length > 0) {
    payload.evaporation = evap;
  }
  return payload;
}

export function formatDiffValue(value: unknown): string {
  if (value === undefined) return "—";
  if (value === null) return "null";
  if (typeof value === "string") return value.length > 48 ? `${value.slice(0, 48)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `[${value.length}]`;
  try {
    const json = JSON.stringify(value);
    return json.length > 52 ? `${json.slice(0, 52)}…` : json;
  } catch {
    return String(value);
  }
}
