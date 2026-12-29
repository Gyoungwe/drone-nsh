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
const CTRL_OR_NEWLINE_RE = /[\r\n\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/;
// eslint-disable-next-line no-control-regex
const PROMPT_CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/;
// eslint-disable-next-line no-control-regex
const URL_UNSAFE_RE = /[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\\]/;
const ENCODED_TRAVERSAL_RE = /%(?:25)*(?:2e|2f|5c|00)/i;
const SKILL_ARGS_SHELL_RE = /[;&|`$<>\\()]/;
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const SENSITIVE_REL_PATH_RE =
  /(?:^|\/)(?:\.pi|\.ssh|\.aws|\.gnupg|\.azure|\.git|\.env(?:\.[^/]+)?|auth\.json|credentials\.json|permissions\.json|workspaces\.json|trust\.json|id_(?:rsa|ed25519)[^/]*|[^/]*\.(?:pem|key|p12|pfx))(?:\/|$)/i;

export const FORBIDDEN_STATE_KEYS: ReadonlySet<string> = new Set([
  "__proto__", "constructor", "prototype",
  "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString",
  "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__",
]);

export function isSafeStateKey(key: unknown): key is string {
  return typeof key === "string" && STATE_KEY_RE.test(key) && !FORBIDDEN_STATE_KEYS.has(key);
}

export function isSafeStateValue(value: unknown): value is UiSpecStateValue {
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 200 && !CTRL_OR_NEWLINE_RE.test(value);
  return false;
}

function collectDecodedVariants(input: string, maxPasses = 3): readonly string[] {
  const variants: string[] = [input];
  let cur = input;
  for (let i = 0; i < maxPasses; i++) {
    if (!cur.includes("%")) break;
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      variants.push(next);
      cur = next;
    } catch {
      break;
    }
  }
  return variants;
}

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

function isSafePathCandidate(candidate: string): boolean {
  if (!candidate || CTRL_OR_NEWLINE_RE.test(candidate)) return false;
  if (candidate.includes("\\") || candidate.includes(":")) return false;
  if (candidate.startsWith("/") || candidate.startsWith("~") || /^[a-zA-Z]:/.test(candidate)) return false;
  if (SCHEME_PREFIX_RE.test(candidate) || ENCODED_TRAVERSAL_RE.test(candidate)) return false;
  if (SENSITIVE_REL_PATH_RE.test(candidate)) return false;
  const segments = candidate.split("/");
  for (const seg of segments) {
    if (!seg) return false;
    const trimmedSeg = seg.trim();
    if (trimmedSeg === ".." || /^\.{2,}$/.test(trimmedSeg.replace(/\s+/g, ""))) return false;
    if (seg !== "." && (seg !== trimmedSeg || seg.endsWith("."))) return false;
    const baseName = trimmedSeg.split(".", 1)[0]?.trim() ?? "";
    if (WINDOWS_RESERVED_RE.test(baseName)) return false;
  }
  const cleanedNorm = segments.map((s) => s.replace(/[. ]+$/, "")).join("/");
  return !SENSITIVE_REL_PATH_RE.test(cleanedNorm);
}

/** Strictly allows workspace-relative file paths; blocks `..`, double-encoding, backslashes, absolute/Windows reserved/sensitive paths. */
export function isSafeRelativeFilePath(rawPath: string): boolean {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 240) return false;
  if (CTRL_OR_NEWLINE_RE.test(rawPath) || rawPath.includes("\\") || ENCODED_TRAVERSAL_RE.test(rawPath)) return false;
  const trimmed = rawPath.trim();
  if (!trimmed) return false;
  for (const variant of collectDecodedVariants(trimmed)) {
    if (!isSafePathCandidate(variant)) return false;
  }
  return true;
}

export function isSafeSkillSlug(slug: string): boolean {
  return typeof slug === "string" && SKILL_SLUG_RE.test(slug) && !slug.includes("..") && !SCHEME_PREFIX_RE.test(slug);
}

function isSafeArgValue(raw: string): boolean {
  const unquoted = raw.replace(/^['"]+|['"]+$/g, "");
  if (!unquoted) return true;
  if (unquoted.includes("\\") || unquoted.startsWith("/") || unquoted.startsWith("~") || /^[a-zA-Z]:/.test(unquoted)) return false;
  if (SCHEME_PREFIX_RE.test(unquoted) || SENSITIVE_REL_PATH_RE.test(unquoted)) return false;
  const segments = unquoted.split("/");
  return !segments.some((seg) => {
    const t = seg.trim();
    return t === ".." || /^\.{2,}$/.test(t.replace(/\s+/g, ""));
  });
}

export function isSafeSkillArgs(args: string | undefined): boolean {
  if (args === undefined) return true;
  if (typeof args !== "string" || args.length > 400) return false;
  for (const variant of collectDecodedVariants(args)) {
    if (CTRL_OR_NEWLINE_RE.test(variant) || SKILL_ARGS_SHELL_RE.test(variant) || ENCODED_TRAVERSAL_RE.test(variant)) {
      return false;
    }
    for (const token of variant.trim().split(/\s+/)) {
      if (!token) continue;
      if (!isSafeArgValue(token)) return false;
      const eqIdx = token.indexOf("=");
      if (eqIdx >= 0 && !isSafeArgValue(token.slice(eqIdx + 1))) return false;
    }
  }
  return true;
}

export function isSafeNavRoute(route: string): route is UiNavRouteTarget {
  return typeof route === "string" && NAV_ROUTES.has(route);
}

export function interpolateUiSpecTemplate(
  template: string,
  state: Readonly<Record<string, UiSpecStateValue>>,
): string {
  return template.replace(/\{\{\s*state\.([a-zA-Z0-9_]{1,48})\s*\}\}/g, (_m, key: string) =>
    isSafeStateKey(key) && Object.hasOwn(state, key) && isSafeStateValue(state[key]) ? String(state[key]) : "",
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
    if (typeof action.prompt !== "string" || action.prompt.length > 4000 || PROMPT_CTRL_RE.test(action.prompt)) {
      return blockAction(host, "提示词包含非法控制字符或超出长度限制，已拦截", "Blocked malformed or oversized prompt");
    }
    const prompt = interpolateUiSpecTemplate(action.prompt, state).trim();
    if (!prompt || prompt.length > 2000 || PROMPT_CTRL_RE.test(prompt)) {
      return blockAction(host, "提示词为空或超出长度限制，已拦截", "Blocked empty or oversized prompt");
    }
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
    if (typeof action.text !== "string" || action.text.length > 8000 || PROMPT_CTRL_RE.test(action.text)) {
      return blockAction(host, "复制内容包含非法字符或超出限制", "Blocked malformed or oversized copy payload");
    }
    const text = interpolateUiSpecTemplate(action.text, state);
    if (!text.trim() || text.length > 4000 || PROMPT_CTRL_RE.test(text)) {
      return blockAction(host, "复制内容为空或超出限制", "Blocked empty or oversized copy payload");
    }
    if (host.onCopyText) await host.onCopyText(text);
    else await Clipboard.writeText(text).catch(() => "failed");
    pushNotice(host, zh ? "已复制到剪贴板" : "Copied to clipboard", "success");
    return { ok: true };
  }
  if (!isSafeStateKey(action.key)) return blockAction(host, "已拦截非法状态键名", "Blocked invalid state key");
  if (action.value !== undefined && !isSafeStateValue(action.value)) {
    return blockAction(host, "已拦截非法状态值类型", "Blocked invalid state value");
  }
  host.onToggleState?.(action.key, action.value);
  return { ok: true };
}
