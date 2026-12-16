import type {
  HarnessConfigSnapshot,
  HarnessEvaporationKey,
  HarnessEvaporationOverride,
  HarnessOverridePayload,
  HarnessPromptFragment,
  HarnessScope,
} from "../../client";

export const HARNESS_PROMPT_MAX_CHARS = 4000;
export const HARNESS_PROMPT_TITLE_MAX_CHARS = 80;
export const HARNESS_MAX_PROMPT_FRAGMENTS = 20;
export const HARNESS_MAX_ALIASES_PER_DOMAIN = 30;
export const HARNESS_MAX_ALIAS_CHARS = 60;
export const HARNESS_MAX_CUSTOM_NOTE_CHARS = 500;
export const HARNESS_MAX_SUMMARY_CHARS = 500;
export const HARNESS_FRAGMENT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export const HARNESS_MODULES = [
  "promptFragments",
  "domainAliases",
  "deliveryStyle",
  "evaporation",
] as const;

export type HarnessModuleId = (typeof HARNESS_MODULES)[number];
export type FragmentError = "empty" | "invalidId" | "titleTooLong" | "duplicate" | "tooLong" | null;
export type EvaporationError = "nan" | "range" | null;

export function countChars(text: string): number {
  return [...text].length;
}

export function exceedsMaxChars(text: string, max: number): boolean {
  return text.length > max || countChars(text) > max;
}

export function nextPromptFragmentId(existing: readonly HarnessPromptFragment[]): string {
  const used = new Set(existing.map((item) => item.id.trim()));
  let index = existing.length + 1;
  while (used.has(`rule-${index}`)) {
    index += 1;
  }
  return `rule-${index}`;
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
  const normalized = item.id.trim();
  const title = item.title.trim();
  if (!normalized || !title || !item.content.trim()) {
    return "empty";
  }
  if (!HARNESS_FRAGMENT_ID_RE.test(normalized)) {
    return "invalidId";
  }
  if (exceedsMaxChars(title, HARNESS_PROMPT_TITLE_MAX_CHARS)) {
    return "titleTooLong";
  }
  if (exceedsMaxChars(item.content, HARNESS_PROMPT_MAX_CHARS)) {
    return "tooLong";
  }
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
  if (!Number.isInteger(num)) return "nan";
  const range = bounds[key];
  if (range && (num < range.min || num > range.max)) return "range";
  return null;
}

export function hasDraftValidationErrors(
  draft: HarnessOverridePayload,
  numberInputs: Record<string, string>,
  bounds: HarnessConfigSnapshot["evaporationBounds"],
  summaryNote = "",
): boolean {
  const fragments = draft.promptFragments ?? [];
  if (fragments.length > HARNESS_MAX_PROMPT_FRAGMENTS) return true;
  for (const item of fragments) {
    if (validatePromptFragment(item, fragments) !== null) return true;
  }
  if (draft.domainAliases) {
    for (const tags of Object.values(draft.domainAliases)) {
      if (tags.length > HARNESS_MAX_ALIASES_PER_DOMAIN) return true;
      for (const tag of tags) {
        const clean = tag.trim();
        if (!clean || exceedsMaxChars(clean, HARNESS_MAX_ALIAS_CHARS)) return true;
      }
    }
  }
  if (
    draft.deliveryStyle?.customNote !== undefined &&
    exceedsMaxChars(draft.deliveryStyle.customNote, HARNESS_MAX_CUSTOM_NOTE_CHARS)
  ) {
    return true;
  }
  if (exceedsMaxChars(summaryNote.trim(), HARNESS_MAX_SUMMARY_CHARS)) {
    return true;
  }
  for (const key of Object.keys(bounds) as HarnessEvaporationKey[]) {
    if (validateEvaporationInput(key, numberInputs[key] ?? "", bounds) !== null) {
      return true;
    }
  }
  return false;
}

export function isDraftDirty(
  snapshot: HarnessConfigSnapshot | null,
  scope: HarnessScope,
  draft: HarnessOverridePayload,
  numberInputs: Record<string, string>,
  summaryNote: string,
): boolean {
  if (!snapshot) return false;
  if (summaryNote.trim().length > 0) return true;
  const saved = getScopeOverride(snapshot, scope);
  const savedNumbers = evaporationToInputs(saved);
  const savedKeys = Object.keys(snapshot.evaporationBounds) as HarnessEvaporationKey[];
  for (const key of savedKeys) {
    if ((numberInputs[key] ?? "").trim() !== (savedNumbers[key] ?? "").trim()) {
      return true;
    }
  }
  const normalizeBase = (src: HarnessOverridePayload) => {
    const aliases: Record<string, string[]> = {};
    for (const [domain, tags] of Object.entries(src.domainAliases ?? {}).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      if (tags.length > 0) aliases[domain] = [...tags];
    }
    const ds = src.deliveryStyle;
    const deliveryStyle = ds
      ? {
          ...(ds.verbosity !== undefined ? { verbosity: ds.verbosity } : {}),
          ...(ds.language !== undefined ? { language: ds.language } : {}),
          ...(ds.includeEvidenceSummary !== undefined
            ? { includeEvidenceSummary: ds.includeEvidenceSummary }
            : {}),
          ...(ds.customNote !== undefined && ds.customNote.trim().length > 0
            ? { customNote: ds.customNote }
            : {}),
        }
      : {};
    return {
      promptFragments: src.promptFragments ?? [],
      domainAliases: aliases,
      deliveryStyle,
    };
  };
  return JSON.stringify(normalizeBase(draft)) !== JSON.stringify(normalizeBase(saved));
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
    const cleanedStyle: NonNullable<HarnessOverridePayload["deliveryStyle"]> = {};
    if (ds.verbosity !== undefined) cleanedStyle.verbosity = ds.verbosity;
    if (ds.language !== undefined) cleanedStyle.language = ds.language;
    if (ds.includeEvidenceSummary !== undefined) {
      cleanedStyle.includeEvidenceSummary = ds.includeEvidenceSummary;
    }
    if (ds.customNote !== undefined && ds.customNote.trim().length > 0) {
      cleanedStyle.customNote = ds.customNote;
    }
    if (Object.keys(cleanedStyle).length > 0) {
      payload.deliveryStyle = cleanedStyle;
    }
  }
  const evap: HarnessEvaporationOverride = {};
  for (const key of Object.keys(bounds) as HarnessEvaporationKey[]) {
    const trimmed = (numberInputs[key] ?? "").trim();
    if (!trimmed) continue;
    const num = Number(trimmed);
    if (Number.isInteger(num)) {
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
