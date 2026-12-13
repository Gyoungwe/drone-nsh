import type { LocalLayaStatusView } from "../../client";
import { language } from "../../i18n";

export type SettingsDomainId = "models" | "skills" | "integrations" | "fastbrain" | "sync";

export type SettingsTabId =
  | SettingsDomainId
  | "providers"
  | "extensions"
  | "mcp"
  | "connections";

export function normalizeSettingsTab(tab?: SettingsTabId): SettingsDomainId {
  switch (tab) {
    case "providers":
    case "models":
      return "models";
    case "skills":
    case "extensions":
      return "skills";
    case "integrations":
    case "mcp":
    case "connections":
      return "integrations";
    case "fastbrain":
      return "fastbrain";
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

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function clampPct(pct: number): number {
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

export function isSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\x00-\x1f\x7f\s]/.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
    return null;
  }
  return parsed.href;
}

export function resolveSkillRepoUrl(rawRepo: string): string | null {
  const normalized = normalizeSkillRepo(rawRepo);
  const direct = isSafeHttpUrl(normalized);
  if (direct) return direct;
  if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(normalized)) {
    return `https://github.com/${normalized}`;
  }
  return null;
}

/**
 * Sanitizes SKILL.md markdown before rendering in TextView:
 * - Preserves fenced code blocks and inline code spans verbatim;
 * - Strips dangerous HTML blocks (<script>, <style>, <iframe>) and raw HTML tags;
 * - Neutralizes markdown links/images whose target is not a safe http(s) URL (blocks javascript:, file:, data:, etc.).
 */
export function sanitizeSkillMarkdown(raw: string): string {
  if (!raw) return "";
  const codeBlocks: string[] = [];
  let text = raw.replace(/```[\s\S]*?```/g, (block) => {
    const idx = codeBlocks.length;
    codeBlocks.push(block);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });
  const inlineCode: string[] = [];
  text = text.replace(/`[^`\n]+`/g, (span) => {
    const idx = inlineCode.length;
    inlineCode.push(span);
    return `\u0000INLINECODE_${idx}\u0000`;
  });

  // Remove dangerous HTML containers and any raw HTML tags
  text = text
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s+[^<>]*)?\/?>/gi, "");

  // Sanitize markdown images and links: only allow safe http(s) URLs (or fragment anchors)
  text = text.replace(/(!?)\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g, (_m, bang: string, label: string, rawTarget: string) => {
    const target = rawTarget.replace(/^<|>$/g, "");
    if (target.startsWith("#")) return `${bang}[${label}](${target})`;
    const safe = isSafeHttpUrl(target);
    if (safe) return `${bang}[${label}](${safe})`;
    return label;
  });

  // Neutralize autolinks with non-http(s) protocols like <javascript:...> or <file:///...>
  text = text.replace(/<([a-z][a-z0-9+.-]*:[^>\s]+)>/gi, (_m, uri: string) => {
    const safe = isSafeHttpUrl(uri);
    return safe ? `<${safe}>` : "";
  });

  text = text.replace(/\u0000INLINECODE_(\d+)\u0000/g, (_m, idx: string) => inlineCode[Number(idx)] ?? "");
  text = text.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_m, idx: string) => codeBlocks[Number(idx)] ?? "");
  return text;
}

export interface NormalizedLocalLayaStatus {
  readonly installed: boolean;
  readonly state: "not_installed" | "downloading" | "ready" | "error";
  readonly modelId?: string;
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
  return {
    installed: Boolean(raw.installed || state === "ready"),
    state,
    modelId: raw.modelId ?? undefined,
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
