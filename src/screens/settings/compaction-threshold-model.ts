import { language } from "../../i18n";

export const COMPACTION_MIN_TOKENS = 32_000;
export const COMPACTION_MAX_TOKENS = 2_000_000;
export const COMPACTION_PRESET_240K = 240_000;
export const COMPACTION_PRESET_400K = 400_000;

export type CompactionThresholdMode = "auto" | "240k" | "400k" | "custom";

export type CompactionCustomParseResult =
  | { readonly ok: true; readonly tokens: number }
  | { readonly ok: false; readonly reason: "empty" | "format" | "range" };

/** Normalize stored/incoming token cap: `null`/`undefined`/`0`/non-positive/non-finite -> `null` (auto). */
export function normalizeCompactionTokens(tokens: number | null | undefined): number | null {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return null;
  return Math.round(tokens);
}

/** Map a stored token cap (`null`/`0` or integer) onto the four UI segments. */
export function resolveCompactionMode(tokens: number | null | undefined): CompactionThresholdMode {
  const normalized = normalizeCompactionTokens(tokens);
  if (normalized === null) return "auto";
  if (normalized === COMPACTION_PRESET_240K) return "240k";
  if (normalized === COMPACTION_PRESET_400K) return "400k";
  return "custom";
}

/** Convert a stored token cap into a clean K-unit string for the custom input (e.g. `180_000` -> `"180"`). */
export function formatCustomKInput(tokens: number | null | undefined): string {
  const normalized = normalizeCompactionTokens(tokens);
  if (normalized === null) return "";
  const whole = Math.floor(normalized / 1_000);
  const frac = normalized % 1_000;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(3, "0").replace(/0+$/, "")}`;
}

/**
 * Parse a K-unit input string (e.g. `"300"`, `"300K"`, `"180.5"`, `"2000"`) into an exact token integer.
 * Enforces the backend contract `[32_000, 2_000_000]` (32K to 2000K tokens).
 */
export function parseCompactionCustomInput(raw: string): CompactionCustomParseResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  const stripped = trimmed.replace(/\s*[kK]$/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,3})?$/.test(stripped)) {
    return { ok: false, reason: "format" };
  }
  const [intPartRaw, fracPart = ""] = stripped.replaceAll(",", "").split(".");
  const intPart = intPartRaw!.replace(/^0+(?=\d)/, "");
  if (intPart.length > 7) return { ok: false, reason: "range" };
  const tokens = Number(intPart) * 1_000 + Number(fracPart.padEnd(3, "0"));
  if (
    !Number.isSafeInteger(tokens) ||
    tokens < COMPACTION_MIN_TOKENS ||
    tokens > COMPACTION_MAX_TOKENS
  ) {
    return { ok: false, reason: "range" };
  }
  return { ok: true, tokens };
}

/** Target token value for preset segments; returns `undefined` for `"custom"`. */
export function tokensForPresetMode(mode: CompactionThresholdMode): number | null | undefined {
  switch (mode) {
    case "auto":
      return null;
    case "240k":
      return COMPACTION_PRESET_240K;
    case "400k":
      return COMPACTION_PRESET_400K;
    case "custom":
      return undefined;
  }
}

const ZH = {
  label: "自动压缩触发阈值",
  desc: "默认跟随模型完整上下文窗口；适当调低可在长会话中降低首字延迟与费用，调整后下轮即生效。",
  disabledHint: "开启「自动上下文压缩」后可调整触发阈值。",
  optionAuto: "自动（模型窗口）",
  option240k: "240K",
  option400k: "400K",
  optionCustom: "自定义",
  customPlaceholder: "300",
  unitSuffix: "K tokens",
  rangeHint: "范围 32K – 2000K",
  applyBtn: "应用",
  applyingBtn: "保存中",
  errorRange: "请输入 32K – 2000K 之间的有效数值",
  errorSaveFallback: "保存自动压缩触发阈值失败",
  toastSaved: "自动压缩阈值已更新",
  inputA11y: "自定义自动压缩触发阈值（单位 K tokens）",
} as const;

type CompactionStringKey = keyof typeof ZH;

const EN: Record<CompactionStringKey, string> = {
  label: "Auto-compact threshold",
  desc: "Follows the model's full context window by default; lowering it reduces first-token latency and cost in long sessions, effective next turn.",
  disabledHint: "Enable Auto Context Compact above to configure this threshold.",
  optionAuto: "Auto (Model)",
  option240k: "240K",
  option400k: "400K",
  optionCustom: "Custom",
  customPlaceholder: "300",
  unitSuffix: "K tokens",
  rangeHint: "Range 32K – 2000K",
  applyBtn: "Apply",
  applyingBtn: "Saving",
  errorRange: "Enter a valid number between 32K and 2000K",
  errorSaveFallback: "Failed to save auto-compact threshold",
  toastSaved: "Auto-compact threshold updated",
  inputA11y: "Custom auto-compact threshold in K tokens",
};

export function compactionT(key: CompactionStringKey): string {
  return language() === "zh" ? ZH[key] : EN[key];
}

export const COMPACTION_SAVE_ERROR_FALLBACK = {
  zh: ZH.errorSaveFallback,
  en: EN.errorSaveFallback,
} as const;
