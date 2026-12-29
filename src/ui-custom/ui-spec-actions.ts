import { Clipboard } from "nsh";
import type { UiNavRouteTarget, UiSpecAction, UiSpecActionKind, UiSpecStateValue } from "../client";
import { language } from "../i18n";
import { droneToast } from "../primitives/ToastHost";

export const UI_SPEC_ACTION_KINDS: ReadonlySet<UiSpecActionKind> = new Set([
  "send_prompt", "open_route", "open_file", "run_skill", "copy_text", "toggle_state",
]);

const NAV_ROUTES: ReadonlySet<string> = new Set([
  "home", "projects", "knowledge", "literature", "slides", "squadron", "resources", "settings",
]);

const SKILL_SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}(?:[:/][a-zA-Z0-9][a-zA-Z0-9._-]{0,63})?$/;
const STATE_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,47}$/;
const SCHEME_PREFIX_RE = /^(?:[a-z][a-z0-9+.-]*):/i;
// eslint-disable-next-line no-control-regex
const CTRL_OR_NEWLINE_RE = /[\r\n\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const URL_UNSAFE_RE = /[\s\u0000-\u001f\u007f\\]/;
const ENCODED_TRAVERSAL_RE = /%(?:2e|2f|5c|00)/i;
const SKILL_ARGS_SHELL_RE = /[;&|`$<>\\]/;
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const SENSITIVE_REL_PATH_RE =
  /(?:^|\/)(?:\.pi|\.ssh|\.aws|\.gnupg|\.azure|\.git|\.env(?:\.[^/]+)?|auth\.json|credentials\.json|permissions\.json|workspaces\.json|trust\.json|id_(?:rsa|ed25519)[^/]*|[^/]*\.(?:pem|key|p12|pfx))(?:\/|$)/i;

/** Strictly allows only credential-free `https://` URLs; rejects `javascript:`, `file:`, `data:`, etc. */
export function isSafeHttpsHref(href: string): boolean {
  if (typeof href !== "string" || href.length < 9 || href.length > 512) return false;
  if (URL_UNSAFE_RE.test(href) || !/^https:\/\//i.test(href)) return false;
  const authority = href.slice(8).split(/[/?#]/, 1)[0] ?? "";
  if (!authority || authority.includes("@")) return false;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch { return false; }
}

/** Strictly allows workspace-relative file paths; blocks `..`, absolute paths, drive letters, and sensitive dirs. */
export function isSafeRelativeFilePath(rawPath: string): boolean {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 240) return false;
  if (CTRL_OR_NEWLINE_RE.test(rawPath)) return false;
  const trimmed = rawPath.trim();
  if (!trimmed) return false;
  const norm = trimmed.replaceAll("\\", "/");
  const segments = norm.split("/");
  const cleaned = segments.map((s) => s.replace(/[. ]+$/, ""));
  const cleanedNorm = cleaned.join("/");
  return !(
    norm.startsWith("/") || norm.startsWith("~") || /^[a-zA-Z]:/.test(norm) || norm.includes(":") ||
    SCHEME_PREFIX_RE.test(norm) || ENCODED_TRAVERSAL_RE.test(norm) ||
    segments.some((s) => s === "..") || cleaned.some((s) => s === ".." || WINDOWS_RESERVED_RE.test(s)) ||
    SENSITIVE_REL_PATH_RE.test(norm) || SENSITIVE_REL_PATH_RE.test(cleanedNorm)
  );
}

export function isSafeSkillSlug(slug: string): boolean {
  return typeof slug === "string" && SKILL_SLUG_RE.test(slug) && !slug.includes("..") && !SCHEME_PREFIX_RE.test(slug);
}

export function isSafeSkillArgs(args: string | undefined): boolean {
  if (args === undefined) return true;
  if (typeof args !== "string" || args.length > 400) return false;
  if (CTRL_OR_NEWLINE_RE.test(args) || SKILL_ARGS_SHELL_RE.test(args) || ENCODED_TRAVERSAL_RE.test(args)) return false;
  for (const token of args.trim().split(/\s+/)) {
    if (!token) continue;
    const norm = token.replaceAll("\\", "/");
    if (norm.startsWith("/") || norm.startsWith("~") || /^[a-zA-Z]:/.test(norm) || norm.split("/").includes("..")) return false;
  }
  return true;
}

export function isSafeNavRoute(route: string): route is UiNavRouteTarget {
  return typeof route === "string" && NAV_ROUTES.has(route);
}

const FORBIDDEN_STATE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function interpolateUiSpecTemplate(
  template: string,
  state: Readonly<Record<string, UiSpecStateValue>>,
): string {
  return template.replace(/\{\{\s*state\.([a-zA-Z0-9_]{1,48})\s*\}\}/g, (_m, key: string) =>
    !FORBIDDEN_STATE_KEYS.has(key) && Object.hasOwn(state, key) && state[key] !== undefined ? String(state[key]) : "",
  );
}

export interface UiSpecActionHost {
  readonly onSendPrompt?: (prompt: string, autoSend?: boolean) => void;
  readonly onOpenRoute?: (route: UiNavRouteTarget) => void;
  readonly onOpenFile?: (relativePath: string) => void;
  readonly onRunSkill?: (skillSlug: string, args?: string) => void;
  readonly onCopyText?: (text: string) => void | Promise<boolean | void>;
  readonly onToggleState?: (key: string, value?: UiSpecStateValue) => void;
  readonly onOpenExternalUrl?: (url: string) => void;
  readonly notify?: (title: string, tone?: "info" | "success" | "warn" | "error") => void;
}

export interface UiSpecActionResult {
  readonly ok: boolean;
  readonly blocked?: boolean;
  readonly reason?: string;
}

const pushNotice = (host: UiSpecActionHost, title: string, tone: "info" | "success" | "warn" | "error") =>
  host.notify ? host.notify(title, tone) : droneToast.push({ title, tone });

function blockAction(host: UiSpecActionHost, reasonZh: string, reasonEn: string): UiSpecActionResult {
  const msg = language() === "zh" ? reasonZh : reasonEn;
  pushNotice(host, msg, "warn");
  return { ok: false, blocked: true, reason: msg };
}

/** Executes one of the 6 whitelisted L2 host actions with secondary frontend defense-in-depth. */
export async function executeUiSpecAction(
  rawAction: UiSpecAction | unknown,
  state: Readonly<Record<string, UiSpecStateValue>>,
  host: UiSpecActionHost,
): Promise<UiSpecActionResult> {
  if (!rawAction || typeof rawAction !== "object") {
    return blockAction(host, "已拦截无效面板动作", "Blocked invalid panel action");
  }
  const action = rawAction as UiSpecAction;
  if (!UI_SPEC_ACTION_KINDS.has(action.kind)) {
    return blockAction(host, "已拦截非白名单动作", "Blocked non-whitelisted action");
  }
  const zh = language() === "zh";

  if (action.kind === "send_prompt") {
    const prompt = typeof action.prompt === "string" ? interpolateUiSpecTemplate(action.prompt, state).trim() : "";
    if (!prompt || prompt.length > 2000) return blockAction(host, "提示词为空或超出长度限制，已拦截", "Blocked empty or oversized prompt");
    if (host.onSendPrompt) { host.onSendPrompt(prompt, Boolean(action.autoSend)); return { ok: true }; }
    await Clipboard.writeText(prompt).catch(() => "failed");
    pushNotice(host, zh ? "已复制科研指令到剪贴板" : "Copied research prompt to clipboard", "info");
    return { ok: true };
  }
  if (action.kind === "open_route") {
    if (!isSafeNavRoute(action.route)) return blockAction(host, "已拦截无效导航目标", "Blocked invalid navigation target");
    host.onOpenRoute?.(action.route);
    return { ok: true };
  }
  if (action.kind === "open_file") {
    if (!isSafeRelativeFilePath(action.path)) return blockAction(host, "已拦截越界或不安全的文件路径", "Blocked unsafe or out-of-workspace file path");
    if (host.onOpenFile) host.onOpenFile(action.path.trim());
    else pushNotice(host, zh ? `待打开工作区文件：${action.path}` : `Workspace file: ${action.path}`, "info");
    return { ok: true };
  }
  if (action.kind === "run_skill") {
    if (!isSafeSkillSlug(action.skillSlug) || !isSafeSkillArgs(action.args)) {
      return blockAction(host, "已拦截非法技能标识或参数", "Blocked invalid skill identifier or arguments");
    }
    if (host.onRunSkill) host.onRunSkill(action.skillSlug, action.args);
    else if (host.onSendPrompt) host.onSendPrompt(action.args ? `/skill:${action.skillSlug} ${action.args}` : `/skill:${action.skillSlug}`, false);
    else pushNotice(host, zh ? `已准备技能：${action.skillSlug}` : `Prepared skill: ${action.skillSlug}`, "info");
    return { ok: true };
  }
  if (action.kind === "copy_text") {
    const text = typeof action.text === "string" ? interpolateUiSpecTemplate(action.text, state) : "";
    if (!text.trim() || text.length > 4000) return blockAction(host, "复制内容为空或超出限制", "Blocked empty or oversized copy payload");
    if (host.onCopyText) await host.onCopyText(text);
    else await Clipboard.writeText(text).catch(() => "failed");
    pushNotice(host, zh ? "已复制到剪贴板" : "Copied to clipboard", "success");
    return { ok: true };
  }
  if (!STATE_KEY_RE.test(action.key)) return blockAction(host, "已拦截非法状态键名", "Blocked invalid state key");
  host.onToggleState?.(action.key, action.value);
  return { ok: true };
}
