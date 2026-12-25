import type {
  LocalEmbedModelId,
  LocalEmbedRuntimeState,
  LocalEmbedStatusSnapshot,
} from "../../client";
import { language, type Language } from "../../i18n";
import { redactAuthSecrets } from "./auth-helpers";

export interface LocalEmbedModelOption {
  readonly id: LocalEmbedModelId;
  readonly labelZh: string;
  readonly labelEn: string;
}

export const DEFAULT_LOCAL_EMBED_MODEL_ID: LocalEmbedModelId = "multilingual-e5-small";

export const LOCAL_EMBED_MODELS: readonly LocalEmbedModelOption[] = [
  {
    id: "multilingual-e5-small",
    labelZh: "多语言通用版（推荐 · 约 120 MB，适合中英文文献与笔记跨语检索）",
    labelEn: "Multilingual General (Recommended · ~120 MB, ideal for bilingual papers & notes)",
  },
  {
    id: "bge-small-zh-v1.5",
    labelZh: "中文加强版（约 95 MB，适合纯中文笔记高精度检索）",
    labelEn: "Chinese Enhanced (~95 MB, high-precision retrieval for Chinese notes)",
  },
];

const STRINGS = {
  zh: {
    title: "本地语义检索模型",
    subtitle: "用于跨中英文检索知识库、个人记忆与科研技能，全程本机离线计算，不消耗 API 额度",
    loading: "正在读取本地语义检索模型状态…",
    badgeNotInstalled: "未下载",
    badgeInstalling: "下载中",
    badgeReadyIdle: "已就绪（待命省内存）",
    badgeRunning: "检索中",
    badgeError: "不可用",
    modelSelectLabel: "选择模型版本",
    installBtn: "一键下载并启用",
    installingBtn: "正在下载…",
    retryBtn: "重试",
    checkUpdateBtn: "检查更新",
    checkingUpdateBtn: "检查中…",
    unloadBtn: "释放内存",
    unloadingBtn: "释放中…",
    downloadingStage: "正在下载并校验模型文件…",
    unloadedNotice: "已释放常驻内存，下次语义检索时会自动重新加载。",
    updatedNotice: "本地语义检索模型已更新至最新状态。",
    installedNotice: "本地语义检索模型已下载并启用。",
    fallbackInstallError: "模型下载或启用未能完成，请检查网络后重试。",
    fallbackUpdateError: "检查或更新模型失败，请稍后重试。",
    fallbackUnloadError: "释放模型内存失败，请稍后重试。",
    fallbackStatusError: "暂时无法读取模型状态，请稍后重试。",
  },
  en: {
    title: "Local Semantic Search Model",
    subtitle: "Cross-lingual retrieval across your knowledge base, personal memory, and research skills — runs fully offline on your device without using API credits",
    loading: "Checking local semantic search model status…",
    badgeNotInstalled: "Not downloaded",
    badgeInstalling: "Downloading",
    badgeReadyIdle: "Ready (idle, low memory)",
    badgeRunning: "Active",
    badgeError: "Unavailable",
    modelSelectLabel: "Model edition",
    installBtn: "Download & enable",
    installingBtn: "Downloading…",
    retryBtn: "Retry",
    checkUpdateBtn: "Check for updates",
    checkingUpdateBtn: "Checking…",
    unloadBtn: "Release memory",
    unloadingBtn: "Releasing…",
    downloadingStage: "Downloading and verifying model files…",
    unloadedNotice: "Resident memory released. It will reload automatically on the next search.",
    updatedNotice: "Local semantic search model is up to date.",
    installedNotice: "Local semantic search model is ready.",
    fallbackInstallError: "Could not finish downloading the model. Check your connection and retry.",
    fallbackUpdateError: "Could not check for model updates. Please try again later.",
    fallbackUnloadError: "Could not release model memory. Please try again later.",
    fallbackStatusError: "Unable to read model status right now. Please retry.",
  },
} as const;

export type LocalEmbedStringKey = keyof typeof STRINGS.zh;

export function localEmbedT(key: LocalEmbedStringKey, lang: Language = language()): string {
  return STRINGS[lang][key];
}

export function resolveLocalEmbedModelId(raw: string | undefined | null): LocalEmbedModelId {
  const trimmed = raw?.trim();
  if (trimmed === "bge-small-zh-v1.5") return "bge-small-zh-v1.5";
  return DEFAULT_LOCAL_EMBED_MODEL_ID;
}

export function resolveLocalEmbedState(
  status: LocalEmbedStatusSnapshot | null | undefined,
): LocalEmbedRuntimeState {
  if (!status) return "not-installed";
  if (status.downloading || status.state === "installing") return "installing";
  if (status.state === "error") return "error";
  if (status.state === "running") return "running";
  if (status.state === "ready-idle") return "ready-idle";
  if (status.state === "not-installed") return "not-installed";
  if (status.downloadError) return "error";
  if (status.installed) {
    return typeof status.workerPid === "number" && status.workerPid > 0 ? "running" : "ready-idle";
  }
  return "not-installed";
}

export function canUnloadLocalEmbed(status: LocalEmbedStatusSnapshot | null | undefined): boolean {
  if (!status || !status.installed || status.downloading) return false;
  const state = resolveLocalEmbedState(status);
  return state === "running" || (typeof status.workerPid === "number" && status.workerPid > 0);
}

export function sanitizeProgressPct(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function nextMonotonicProgressPct(raw: unknown, prev: number): number {
  const base = sanitizeProgressPct(prev) ?? 0;
  const next = sanitizeProgressPct(raw);
  return next === null ? base : Math.max(base, next);
}

export const FORBIDDEN_UI_JARGON_RE =
  /(?:(?<![a-z])nshm?(?![a-z])|stdio|(?<![a-z])node(?:\.?js)?(?![a-z])|onnx(?:runtime)?|worker_threads?|sqlite3?|pi[-_]?fastbrain|__local__|(?<![a-z])rrf(?![a-z]))/i;

const EXTRA_SECRET_RE =
  /(?:\bBasic\s+[A-Za-z0-9+/=]{8,}\b|\b(?:x-api-key|x-auth-token)\s*[:=]\s*\S+|(?<![A-Za-z0-9_])(?:hf_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{8,}))/gi;
const LOCAL_PATH_RE =
  /(?:file:\/\/[^\s'"`)]+|~\/[^\s'"`)]+|[A-Za-z]:[\\/][^\s'"`)]+|\\\\[^\s'"`)]+|(?<![A-Za-z0-9_.:])\/(?:Users|home|private|tmp|var|opt|etc|Applications|Volumes|Library|System|usr|root|mnt|srv|proc|run)(?:\/[^\s'"`)]*)?)/gi;
const STACK_LINE_RE = /^\s*(?:at\s+\S|caused\s+by:|traceback\b|file\s+"|goroutine\s+\d)/i;
const INLINE_STACK_RE = /\bat\s+[A-Za-z0-9_$.<>]+\s*\([^)]*:\d+(?::\d+)?\)/gi;

function skipAnsiSequence(value: string, i: number): number {
  const code = value.charCodeAt(i);
  if (code === 0x9b || (code === 0x1b && value.charCodeAt(i + 1) === 0x5b)) {
    let j = code === 0x9b ? i + 1 : i + 2;
    while (j < value.length && value.charCodeAt(j) >= 0x20 && value.charCodeAt(j) <= 0x3f) j += 1;
    return j < value.length && value.charCodeAt(j) >= 0x40 && value.charCodeAt(j) <= 0x7e ? j : i;
  }
  const next = code === 0x1b ? value.charCodeAt(i + 1) : -1;
  const isStringSeq =
    code === 0x9d || code === 0x90 || code === 0x98 || code === 0x9e || code === 0x9f ||
    (code === 0x1b && (next === 0x5d || next === 0x50 || next === 0x58 || next === 0x5e || next === 0x5f));
  if (isStringSeq) {
    let j = code === 0x1b ? i + 2 : i + 1;
    while (j < value.length) {
      const c = value.charCodeAt(j);
      if (c === 0x07 || c === 0x9c) return j;
      if (c === 0x1b && value.charCodeAt(j + 1) === 0x5c) return j + 1;
      j += 1;
    }
    return value.length - 1;
  }
  if (code === 0x1b) {
    let j = i + 1;
    while (j < value.length && value.charCodeAt(j) >= 0x20 && value.charCodeAt(j) <= 0x2f) j += 1;
    return j < value.length && value.charCodeAt(j) >= 0x30 && value.charCodeAt(j) <= 0x7e ? j : i;
  }
  return -1;
}

export function stripControlAndAnsiText(value: string, preserveNewlines = false): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const skipped = skipAnsiSequence(value, i);
    if (skipped >= i) {
      i = skipped;
      continue;
    }
    const code = value.charCodeAt(i);
    if (code === 0x7f || (code >= 0x80 && code <= 0x9f)) continue;
    if (code < 0x20) {
      if (preserveNewlines && code === 0x0a) out += "\n";
      else if (code === 0x09 || code === 0x0a || code === 0x0d) out += " ";
      continue;
    }
    out += value[i];
  }
  return preserveNewlines
    ? out
        .split("\n")
        .map((line) => line.replace(/[ \t]+/g, " ").trim())
        .join("\n")
        .trim()
    : out.replace(/\s+/g, " ").trim();
}

export function scrubSensitiveDiagnosticText(raw: string, maxLen = 160): string | null {
  const multiline = stripControlAndAnsiText(raw, true);
  if (!multiline) return null;
  const keptLines = multiline.split("\n").filter((line) => line && !STACK_LINE_RE.test(line));
  const joined = keptLines.join(" ").replace(INLINE_STACK_RE, "").replace(/\s+/g, " ").trim();
  if (!joined) return null;

  const redacted = redactAuthSecrets(joined).replace(EXTRA_SECRET_RE, "[REDACTED]");
  if (redacted !== joined || redacted.includes("[REDACTED]")) return null;

  const noPaths = redacted.replace(LOCAL_PATH_RE, "").replace(/\s+/g, " ").trim();
  if (noPaths !== redacted && (!noPaths || /\b(?:ENOENT|EACCES|EPERM|EISDIR|ENOTDIR)\b/i.test(noPaths))) {
    return null;
  }
  if (!noPaths || FORBIDDEN_UI_JARGON_RE.test(noPaths) || /error:\s*$/i.test(noPaths)) {
    return null;
  }
  return noPaths.length > maxLen ? `${noPaths.slice(0, maxLen - 1)}…` : noPaths;
}

export function sanitizeLocalEmbedReason(
  raw: unknown,
  fallbackKey: LocalEmbedStringKey = "fallbackInstallError",
  lang: Language = language(),
): string {
  const text = raw instanceof Error ? raw.message : typeof raw === "string" ? raw : "";
  const cleaned = stripControlAndAnsiText(text);
  const lower = cleaned.toLowerCase();
  if (!cleaned) return localEmbedT(fallbackKey, lang);

  if (lower.includes("sha256") || lower.includes("checksum") || lower.includes("integrity")) {
    return lang === "zh"
      ? "模型文件校验未通过，请重试下载。"
      : "Model file verification failed. Please retry the download.";
  }
  if (
    lower.includes("unreachable") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("etimedout") ||
    lower.includes("timeout") ||
    lower.includes("network") ||
    lower.includes("fetch failed")
  ) {
    return lang === "zh"
      ? "网络连接异常，暂时无法获取模型文件，请检查网络后重试。"
      : "Network error while fetching model files. Check your connection and retry.";
  }
  if (
    lower.includes("service-unavailable") ||
    lower.includes("install-unavailable") ||
    lower.includes("update-unavailable") ||
    lower.includes("disposed")
  ) {
    return lang === "zh"
      ? "本地语义检索服务暂不可用，请稍后重试。"
      : "Local semantic search service is temporarily unavailable. Please retry later.";
  }
  if (lower.includes("not-installed") || lower.includes("not installed")) {
    return lang === "zh"
      ? "尚未下载本地语义检索模型。"
      : "Local semantic search model is not downloaded yet.";
  }
  if (lower.includes("downloading")) {
    return lang === "zh"
      ? "模型正在下载中，完成后将自动启用语义检索。"
      : "Model is downloading and will enable semantic search once ready.";
  }
  if (lower.includes("unloaded")) {
    return lang === "zh"
      ? "模型已释放内存，下次检索时将自动重新加载。"
      : "Model memory released; it will reload automatically on the next search.";
  }

  return scrubSensitiveDiagnosticText(text, 160) ?? localEmbedT(fallbackKey, lang);
}
