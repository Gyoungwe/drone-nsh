import type { IntegrationScopeMeta, IntegrationToggleEntry, LocalLayaStatusView } from "../../client";
import { language } from "../../i18n";
import { safePreviewLinkUrl, sanitizeBotDocPreviewMarkdown } from "../ops/doc-preview";

export type SettingsDomainId =
  | "appearance"
  | "models"
  | "usage"
  | "sync"
  | "harness"
  | "about"
  | "skills"
  | "integrations";

export type SettingsTabId =
  | SettingsDomainId
  | "fastbrain"
  | "general"
  | "customize"
  | "rules"
  | "providers"
  | "extensions"
  | "mcp"
  | "acp"
  | "connections"
  | "stats";

/** Maps current and legacy tab ids (e.g. `fastbrain`, `general`, `rules`) onto the six settings domains. */
export function normalizeSettingsTab(tab?: SettingsTabId): SettingsDomainId {
  switch (tab) {
    case "appearance":
    case "general":
      return "appearance";
    case "rules":
    case "customize":
    case "harness":
      return "harness";
    case "providers":
    case "models":
      return "models";
    case "skills":
    case "extensions":
      return "skills";
    case "integrations":
    case "mcp":
    case "acp":
    case "connections":
      return "integrations";
    case "usage":
    case "stats":
      return "usage";
    case "about":
    case "fastbrain":
      return "about";
    case "sync":
      return "sync";
    default:
      return "models";
  }
}

/**
 * Validates the Knowledge Base WebDAV endpoint. Returns `null` when valid, else an error key:
 * - `required`: sync is enabled but the URL is empty;
 * - `invalid`: not an absolute `http(s)://host[...]` URL, or it embeds credentials / whitespace.
 * An empty URL is accepted while sync is disabled (clears the endpoint).
 */
export function validateWebdavUrl(raw: string, enabled: boolean): "required" | "invalid" | null {
  const url = raw.trim();
  if (!url) return enabled ? "required" : null;
  const m = /^(https?):\/\/([^/?#\s]+)([/?#][^\s]*)?$/i.exec(url);
  if (!m) return "invalid";
  const authority = m[2]!;
  if (authority.includes("@")) return "invalid";
  const host = authority.replace(/:(\d{1,5})$/, "");
  if (!host || (host.includes(":") && !/^\[[0-9a-f:.]+\]$/i.test(host))) return "invalid";
  return null;
}

export function formatContextWindow(tokens: number): string {
  if (!tokens) return language() === "zh" ? "自动" : "Auto";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

export { formatBytes } from "../../lib/format";

export function clampPct(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

const extensionNames = new Map<string, [string, string]>([
  ["bots", ["助手编队", "Assistant team"]],
  ["core", ["工作台基础功能", "Workspace essentials"]],
  ["lab-tools", ["实验工具", "Lab tools"]],
  ["studio", ["研究工作室", "Research studio"]],
  ["knowledge", ["知识管理", "Knowledge management"]],
  ["research", ["研究工具", "Research tools"]],
  ["inquiry", ["研究提问", "Research questions"]],
  ["discovery", ["研究发现", "Discovery"]],
  ["analysis", ["数据分析", "Data analysis"]],
  ["evidence", ["证据整理", "Evidence review"]],
]);

export function extensionName(name: string): string {
  const key = /^(?:@gyoungwe\/)?pi-(.+)$/i.exec(name)?.[1];
  const label = key && extensionNames.get(key);
  return label ? label[language() === "zh" ? 0 : 1] : name;
}

export function normalizeSkillRepo(rawRepo: string): string {
  const trimmed = rawRepo.trim();
  if (!trimmed) return "Gyoungwe/drone-plugins";
  if (
    /^npm:@?gyoungwe\//i.test(trimmed) ||
    /^@?gyoungwe\/drone/i.test(trimmed) ||
    trimmed.toLowerCase().includes("drone-plugins") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("~/") ||
    trimmed === "builtin" ||
    trimmed === "local"
  ) {
    return "Gyoungwe/drone-plugins";
  }
  const gh = /^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git|\/|$)/i.exec(trimmed);
  if (gh) return gh[1]!;
  return trimmed;
}

const REPO_SEGMENT_RE = /^[a-z0-9](?:[a-z0-9_.-]*[a-z0-9])?$/i;

function isCleanRepoSegment(segment: string): boolean {
  return Boolean(segment) && !segment.includes("..") && REPO_SEGMENT_RE.test(segment);
}

export function isSafeHttpUrl(rawUrl: string): string | null {
  return safePreviewLinkUrl(rawUrl);
}

export function resolveSkillRepoUrl(rawRepo: string): string | null {
  if (typeof rawRepo !== "string" || /[\u0000-\u001f\u007f]/u.test(rawRepo)) return null;
  const trimmed = rawRepo.trim();
  if (!trimmed || /\s/u.test(trimmed) || /[?#\\]/.test(trimmed) || trimmed.includes("..")) {
    return null;
  }

  // Known first-party builtin/local shorthands resolve strictly to the official plugins repo.
  if (
    trimmed === "builtin" ||
    trimmed === "local" ||
    /^npm:@?gyoungwe\/[a-z0-9_.-]+$/i.test(trimmed) ||
    /^@?gyoungwe\/drone[a-z0-9_.-]*$/i.test(trimmed)
  ) {
    return "https://github.com/Gyoungwe/drone-plugins";
  }

  // Protocol-relative URLs or any explicit scheme must be strictly https:// with no query/hash/traversal.
  if (trimmed.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    const safe = isSafeHttpUrl(trimmed);
    if (!safe) return null;
    let parsed: URL;
    try {
      parsed = new URL(safe);
    } catch {
      return null;
    }
    if (parsed.protocol !== "https:" || parsed.search || parsed.hash) {
      return null;
    }
    if (parsed.hostname.toLowerCase() === "github.com") {
      const cleanedPath = parsed.pathname.replace(/\/+$/, "").replace(/\.git$/i, "");
      const segments = cleanedPath.split("/").filter(Boolean);
      if (segments.length !== 2 || !isCleanRepoSegment(segments[0]!) || !isCleanRepoSegment(segments[1]!)) {
        return null;
      }
      return `https://github.com/${segments[0]!}/${segments[1]!}`;
    }
    return parsed.href;
  }

  // Clean owner/repo GitHub shorthand only.
  const segments = trimmed.replace(/\.git$/i, "").split("/");
  if (segments.length === 2 && isCleanRepoSegment(segments[0]!) && isCleanRepoSegment(segments[1]!)) {
    return `https://github.com/${segments[0]!}/${segments[1]!}`;
  }
  return null;
}

/**
 * Sanitizes SKILL.md markdown before rendering in TextView using the shared
 * CommonMark-grade state machine (neutralizes external image auto-fetches,
 * raw/unclosed HTML, and dangerous/obfuscated link protocols while preserving
 * fenced and inline code spans verbatim).
 */
export function sanitizeSkillMarkdown(raw: string): string {
  return sanitizeBotDocPreviewMarkdown(raw);
}

export interface NormalizedLocalLayaStatus {
  readonly installed: boolean;
  readonly state: "not_installed" | "downloading" | "ready" | "error";
  readonly modelId?: string;
  readonly source?: "huggingface" | "local" | null;
  readonly installedVersion?: string | null;
  readonly installedSha256Short?: string | null;
  readonly dir?: string;
  readonly repoId?: string;
  readonly fileName?: string;
  readonly percent?: number;
  readonly downloadedBytes?: number;
  readonly totalBytes?: number;
  readonly error?: string;
}

export function normalizeLocalLayaStatus(
  raw: LocalLayaStatusView | null | undefined,
): NormalizedLocalLayaStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const rawState = String(raw.state ?? "");
  let state: NormalizedLocalLayaStatus["state"];
  if (rawState === "downloading" || rawState === "installing") {
    state = "downloading";
  } else if (rawState === "ready" || rawState === "ready-idle" || rawState === "running") {
    state = "ready";
  } else if (rawState === "error") {
    state = "error";
  } else if (rawState === "not_installed" || rawState === "not-installed") {
    state = "not_installed";
  } else {
    state = raw.installed ? "ready" : "not_installed";
  }
  const downloadedBytes = raw.downloadedBytes ?? raw.progress?.downloadedBytes;
  const totalBytes = raw.totalBytes ?? raw.progress?.totalBytes;
  const computedPct =
    raw.percent !== undefined
      ? raw.percent
      : totalBytes && totalBytes > 0 && downloadedBytes !== undefined
        ? Math.round((downloadedBytes / totalBytes) * 100)
        : undefined;
  const inferredSource: "huggingface" | "local" | null =
    raw.source === "huggingface" || raw.source === "local"
      ? raw.source
      : raw.modelSource === "custom-local" ||
          raw.modelSource === "local-import" ||
          raw.repoId === "local-import"
        ? "local"
        : raw.modelSource === "builtin-hf" || raw.modelSource === "huggingface" || raw.repoId
          ? "huggingface"
          : null;
  return {
    installed: Boolean(raw.installed || state === "ready"),
    state,
    modelId: raw.modelId ?? undefined,
    source: inferredSource,
    installedVersion: raw.installedVersion ?? null,
    installedSha256Short: raw.installedSha256Short ?? null,
    dir: raw.dir ?? raw.modelDir ?? undefined,
    repoId: raw.repoId,
    fileName: raw.fileName ?? raw.progress?.file,
    percent: computedPct,
    downloadedBytes,
    totalBytes,
    error: raw.error,
  };
}

export function extractErrorMessage(err: unknown, fallbackZh: string, fallbackEn: string): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = raw.trim();
  if (cleaned) return cleaned;
  return language() === "zh" ? fallbackZh : fallbackEn;
}

/**
 * Returns true when a `statusBar.quota` error simply indicates that no OAuth
 * subscription quota is available (e.g. pure API-key setups like DeepSeek).
 */
export function isQuotaUnavailableError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!raw.trim()) return true;
  return /subscription quota unavailable|quota unavailable|no oauth|no subscription|not configured|unsupported|method not found/i.test(
    raw,
  );
}

/**
 * Counts available/detected ACP clients and configured MCP servers for the
 * Settings left-nav badge (instead of only counting `enabled === true`).
 */
export function countAvailableIntegrations(list: readonly IntegrationToggleEntry[]): number {
  return list.filter((item) => {
    if (item.kind === "acp") {
      return item.enabled || item.available === true || Boolean(item.binaryPath?.trim());
    }
    return true;
  }).length;
}

/** ACP agents detected on this machine (installed binary, enabled or explicitly available). */
export function countDetectedAcpAgents(list: readonly IntegrationToggleEntry[]): number {
  return countAvailableIntegrations(list.filter((i) => i.kind === "acp"));
}

/** Detection-only ACP row from a newer host: no switch, just an honest "found on this machine". */
export function isReadOnlyAcp(agent: IntegrationToggleEntry & IntegrationScopeMeta): boolean {
  return agent.readOnly === true || agent.mode === "detected-only";
}
