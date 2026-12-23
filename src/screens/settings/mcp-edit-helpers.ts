import type {
  McpConfigScope,
  McpExposure,
  McpReloadReceipt,
  McpSecretFieldSummary,
  ScopedIntegrationEntry,
  UpdateMcpServerScopedPatch,
} from "../../client";
import { redactAuthSecrets } from "./auth-helpers";

export type McpUiTransport = "https" | "http" | "stdio";

export interface SecretKvRow {
  readonly id: string;
  readonly key: string;
  readonly value: string;
  readonly isExisting: boolean;
}

let nextRowId = 1;
export function createSecretRow(key = "", value = "", isExisting = false): SecretKvRow {
  return { id: `kv-${nextRowId++}`, key, value, isExisting };
}

export type ParsedShellArgsResult =
  | { readonly ok: true; readonly args: string[] }
  | { readonly ok: false; readonly reason: "unclosed_quote" | "trailing_escape" };

/**
 * Strictly splits a shell-style argument string, reporting unclosed quotes and
 * dangling trailing escapes instead of silently mangling arguments.
 */
export function parseShellArgsStrict(raw: string): ParsedShellArgsResult {
  const out: string[] = [];
  let cur = "";
  let inToken = false;
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (quote === "'") {
      if (ch === "'") quote = null;
      else cur += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === "\\") {
        if (i + 1 >= raw.length) return { ok: false, reason: "unclosed_quote" };
        const next = raw[i + 1]!;
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          cur += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') quote = null;
      else cur += ch;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 >= raw.length) return { ok: false, reason: "trailing_escape" };
      cur += raw[i + 1]!;
      inToken = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        out.push(cur);
        cur = "";
        inToken = false;
      }
      continue;
    }
    cur += ch;
    inToken = true;
  }
  if (quote !== null) return { ok: false, reason: "unclosed_quote" };
  if (inToken) out.push(cur);
  return { ok: true, args: out };
}

/**
 * Splits a shell-style argument string while preserving single/double-quoted tokens
 * and backslash-escaped spaces/quotes (e.g. `--path "/Users/a b/file"` -> `["--path", "/Users/a b/file"]`).
 */
export function parseShellArgs(raw: string): string[] {
  const res = parseShellArgsStrict(raw);
  return res.ok ? res.args : [];
}

/** Formats an argument list back into a shell-safe string (quoting args with whitespace/quotes). */
export function formatShellArgs(args?: readonly string[]): string {
  if (!args || args.length === 0) return "";
  return args
    .map((arg) => {
      if (!arg) return '""';
      if (/[\s"'\\]/.test(arg)) return `"${arg.replace(/(["\\])/g, "\\$1")}"`;
      return arg;
    })
    .join(" ");
}

/** Seeds masked KV rows from sanitized `McpSecretFieldSummary[]` or legacy keys (never echoing plaintext values). */
export function seedSecretRows(
  existing?: readonly McpSecretFieldSummary[],
  plainMap?: Readonly<Record<string, string>>,
): SecretKvRow[] {
  if (existing && existing.length > 0) {
    return existing.map((item) => createSecretRow(item.key, "", item.isSet !== false));
  }
  if (plainMap) {
    return Object.keys(plainMap).map((k) => createSecretRow(k, "", true));
  }
  return [];
}

const PROTOTYPE_SECRET_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Builds a patch map for `headers` / `env`:
 * - Non-empty values are sent as updates/additions.
 * - Existing keys left blank are OMITTED so the backend preserves the stored secret.
 * - Previously existing keys removed from the list are sent as `null` to delete them.
 * - Prototype-pollution keys (`__proto__`, `constructor`, `prototype`) are ignored.
 */
export function buildSecretPatch(
  rows: readonly SecretKvRow[],
  initialKeys: readonly string[],
): Record<string, string | null> | undefined {
  const out = Object.create(null) as Record<string, string | null>;
  const presentKeys = new Set<string>();
  for (const row of rows) {
    const key = row.key.trim();
    if (!key || PROTOTYPE_SECRET_KEYS.has(key)) continue;
    presentKeys.add(key);
    if (row.value !== "") {
      out[key] = row.value;
    } else if (!row.isExisting) {
      continue;
    }
  }
  for (const oldKey of initialKeys) {
    if (PROTOTYPE_SECRET_KEYS.has(oldKey)) continue;
    if (!presentKeys.has(oldKey)) out[oldKey] = null;
  }
  const keys = Object.keys(out);
  if (keys.length === 0) return undefined;
  const plain: Record<string, string | null> = {};
  for (const k of keys) plain[k] = out[k]!;
  return plain;
}

export function isLoopbackHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase();
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  return bare === "127.0.0.1" || bare === "localhost" || bare === "::1";
}

function rawAuthorityHost(trimmedUrl: string): string {
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(trimmedUrl);
  const authority = match?.[1] ?? "";
  if (authority.startsWith("[")) {
    const end = authority.indexOf("]");
    return end >= 0 ? authority.slice(0, end + 1) : "";
  }
  const colon = authority.indexOf(":");
  return colon >= 0 ? authority.slice(0, colon) : authority;
}

export function detectUiTransport(item: ScopedIntegrationEntry | null): McpUiTransport {
  if (!item) return "https";
  if (item.url?.trim()) return /^http:\/\//i.test(item.url.trim()) ? "http" : "https";
  if (item.command?.trim() || item.transport === "stdio") return "stdio";
  if (/\bhttp:\/\//i.test(item.detail) && !/\bhttps:\/\//i.test(item.detail)) return "http";
  if (item.transport === "https" || /\bhttps\b/i.test(item.detail)) return "https";
  return "stdio";
}

export function validateMcpEndpointUrl(
  rawUrl: string,
  uiTransport: "https" | "http",
  isZh: boolean,
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return uiTransport === "https"
      ? (isZh ? "HTTPS 模式必须填写有效地址。" : "HTTPS transport requires a URL.")
      : (isZh ? "本地 HTTP 模式必须填写有效地址。" : "Local HTTP transport requires a URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return isZh ? "MCP URL 格式无效。" : "Invalid MCP URL.";
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return isZh ? "URL 不可包含凭据、查询参数或锚点。" : "URL must not include credentials, query, or hash.";
  }
  if (uiTransport === "https") {
    if (parsed.protocol !== "https:") {
      return isZh ? "HTTPS 模式仅允许 https:// 地址。" : "HTTPS mode requires an https:// URL.";
    }
    return null;
  }
  if (parsed.protocol !== "http:" || !isLoopbackHostname(parsed.hostname) || !isLoopbackHostname(rawAuthorityHost(trimmed))) {
    return isZh
      ? "本地 HTTP 仅允许 localhost、127.0.0.1 或 [::1]。"
      : "Local HTTP only allows localhost, 127.0.0.1, or [::1].";
  }
  return null;
}

export function sanitizeMcpError(raw: string): string {
  return redactAuthSecrets(raw);
}

export interface FormattedReloadReceipt {
  readonly tone: "ok" | "warn" | "err";
  readonly summary: string;
}

/** Formats a backend `McpReloadReceipt` into a concise, sanitized status line. */
export function formatMcpReloadReceipt(
  receipt: McpReloadReceipt | null | undefined,
  isZh: boolean,
): FormattedReloadReceipt | null {
  if (!receipt) return null;
  const { reloaded, deferred, failed } = receipt;
  if (failed.length > 0) {
    const firstErr = sanitizeMcpError(failed[0]!.error || "reload failed");
    return {
      tone: "err",
      summary: isZh
        ? `已重载 ${reloaded} 个会话 · ${deferred} 个运行中待下轮生效 · ${failed.length} 个失败（${firstErr}）`
        : `Reloaded ${reloaded} · ${deferred} deferred · ${failed.length} failed (${firstErr})`,
    };
  }
  if (deferred > 0) {
    return {
      tone: "warn",
      summary: isZh
        ? `已重载 ${reloaded} 个会话 · ${deferred} 个运行中待下轮生效`
        : `Reloaded ${reloaded} session(s) · ${deferred} running (applies next turn)`,
    };
  }
  return {
    tone: "ok",
    summary: isZh
      ? (reloaded > 0 ? `已热重载 ${reloaded} 个会话` : "配置已保存（当前无活跃会话需重载）")
      : (reloaded > 0 ? `Hot-reloaded ${reloaded} session(s)` : "Saved (no active sessions to reload)"),
  };
}

/** Project-scope MCP servers are editable/removable when a trusted project folder is active. */
export function canMutateMcpServer(
  server: ScopedIntegrationEntry,
  activeProjectCwd?: string,
  projectTrusted?: boolean,
): boolean {
  if (server.scope !== "project") return true;
  return Boolean(activeProjectCwd) && projectTrusted !== false;
}

export function normalizeMcpExposureDefault(raw?: string | null): McpExposure {
  const norm = raw?.trim().toLowerCase();
  if (norm === "deferred" || norm === "codemode" || norm === "hidden" || norm === "direct") {
    return norm;
  }
  return "deferred";
}

export function parseEnvLines(raw: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    const eq = trimmed.indexOf("=");
    if (!trimmed || eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key) out[key] = trimmed.slice(eq + 1).trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function formatEnvLines(env?: Readonly<Record<string, string>>): string {
  return env ? Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") : "";
}

export interface McpEditDraft {
  readonly editing: ScopedIntegrationEntry | null;
  readonly scope: McpConfigScope;
  readonly canProjectScope: boolean;
  readonly activeProjectCwd?: string;
  readonly name: string;
  readonly transport: McpUiTransport;
  readonly url: string;
  readonly command: string;
  readonly args: string;
  readonly stdioCwd: string;
  readonly headerRows: readonly SecretKvRow[];
  readonly envRows: readonly SecretKvRow[];
  readonly initialHeaderKeys: readonly string[];
  readonly initialEnvKeys: readonly string[];
  readonly exposure: McpExposure;
  readonly timeout: string;
  readonly description: string;
}

export type BuiltMcpDraftResult =
  | { readonly ok: false; readonly error: string }
  | { readonly ok: true; readonly name: string; readonly patch: UpdateMcpServerScopedPatch; readonly projectCwd?: string };

/** Validates form draft and constructs the transport-clean, scope-aware MCP payload. */
export function buildMcpServerDraftPayload(draft: McpEditDraft, isZh: boolean): BuiltMcpDraftResult {
  const n = draft.name.trim();
  const u = draft.url.trim();
  const c = draft.command.trim();
  const cwdVal = draft.stdioCwd.trim();
  const descVal = draft.description.trim();
  const rawTimeout = draft.timeout.trim();
  if (!draft.editing && !n) {
    return { ok: false, error: isZh ? "请填写 MCP 服务器名称。" : "Enter an MCP server name." };
  }
  if (draft.scope === "project" && !draft.canProjectScope) {
    return { ok: false, error: isZh ? "请先打开受信任的项目目录再保存项目级 MCP。" : "Open a trusted project folder before saving project-scoped MCP." };
  }
  if (draft.transport === "https" || draft.transport === "http") {
    const urlErr = validateMcpEndpointUrl(u, draft.transport, isZh);
    if (urlErr) return { ok: false, error: urlErr };
  } else if (!c) {
    return { ok: false, error: isZh ? "stdio 模式必须填写可执行命令。" : "stdio transport requires a command." };
  }
  let parsedTimeout: number | null | undefined;
  if (rawTimeout) {
    const num = Number(rawTimeout);
    if (!Number.isFinite(num) || num < 1000 || num > 300000) {
      return { ok: false, error: isZh ? "超时时间需在 1000–300000 毫秒之间。" : "Timeout must be between 1000 and 300000 ms." };
    }
    parsedTimeout = Math.round(num);
  } else if (draft.editing?.timeout !== undefined) {
    parsedTimeout = null;
  }
  const isStdio = draft.transport === "stdio";
  let parsedArgs: string[] | undefined;
  if (isStdio) {
    const split = parseShellArgsStrict(draft.args);
    if (!split.ok) {
      return {
        ok: false,
        error: split.reason === "unclosed_quote"
          ? (isZh ? "命令参数存在未闭合的引号，请补齐引号后再保存。" : "Unclosed quote in command arguments.")
          : (isZh ? "命令参数末尾存在未完成的反斜杠转义，请检查后重试。" : "Trailing backslash escape in command arguments."),
      };
    }
    parsedArgs = split.args;
  }
  const headersPatch = isStdio ? undefined : buildSecretPatch(draft.headerRows, draft.initialHeaderKeys);
  const envPatch = isStdio ? buildSecretPatch(draft.envRows, draft.initialEnvKeys) : undefined;
  const projectCwd = draft.scope === "project" ? draft.activeProjectCwd : undefined;
  const patch: UpdateMcpServerScopedPatch = {
    transport: isStdio ? "stdio" : "https",
    scope: draft.scope,
    ...(projectCwd ? { projectCwd } : {}),
    exposure: draft.exposure,
    ...(parsedTimeout !== undefined ? { timeout: parsedTimeout } : {}),
    ...(descVal ? { description: descVal } : draft.editing?.description ? { description: null } : {}),
    ...(isStdio
      ? {
          command: c,
          args: parsedArgs ?? [],
          ...(cwdVal ? { stdioCwd: cwdVal } : draft.editing?.cwd ? { stdioCwd: null } : {}),
          ...(envPatch ? { env: envPatch as Readonly<Record<string, string>> } : {}),
        }
      : {
          url: u,
          ...(headersPatch ? { headers: headersPatch } : {}),
        }),
  };
  return { ok: true, name: n, patch, projectCwd };
}
