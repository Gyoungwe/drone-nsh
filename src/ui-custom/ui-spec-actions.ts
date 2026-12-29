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
const URL_UNSAFE_RE = /[\s\u0000-\u001f\u007f-\u009f\p{Cf}\\]/u;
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

const INTERNAL_HOST_SUFFIXES: readonly string[] = [
  ".localhost", ".local", ".internal", ".lan", ".home.arpa", ".home", ".localdomain", ".intranet", ".corp", ".arpa",
];
const CANONICAL_IPV4_RE = /^(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})$/;
const NUMERIC_LIKE_HOST_RE = /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$/i;
const PUBLIC_DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PUBLIC_DNS_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;

function isBlockedIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if (a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255) return true;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function parseIpv6Groups(raw: string): number[] | null {
  let body = raw.toLowerCase();
  if (body.startsWith("[") && body.endsWith("]")) body = body.slice(1, -1);
  if (!body || body.includes("%") || body.includes(":::")) return null;
  const lastColon = body.lastIndexOf(":");
  if (lastColon >= 0 && body.slice(lastColon + 1).includes(".")) {
    const v4Part = body.slice(lastColon + 1);
    if (!CANONICAL_IPV4_RE.test(v4Part)) return null;
    const octets = v4Part.split(".").map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return null;
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
    body = `${body.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = body.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const parsePart = (part: string) => (/^[0-9a-f]{1,4}$/.test(part) ? Number.parseInt(part, 16) : -1);
  const leftNums = left.map(parsePart);
  const rightNums = right.map(parsePart);
  if (leftNums.some((n) => n < 0) || rightNums.some((n) => n < 0)) return null;
  if (halves.length === 1) return leftNums.length === 8 ? leftNums : null;
  const missing = 8 - leftNums.length - rightNums.length;
  if (missing < 1) return null;
  return [...leftNums, ...Array<number>(missing).fill(0), ...rightNums];
}

function isPublicGlobalIpv6(host: string): boolean {
  const g = parseIpv6Groups(host);
  if (!g) return false;
  // Require strictly global unicast 2000::/3 (blocks ::, ::1, ::ffff:*, fe80::/10, fc00::/7, ff00::/8, 64:ff9b::/96, etc.)
  if ((g[0]! & 0xe000) !== 0x2000) return false;
  // Block Teredo (2001:0::/32), documentation (2001:db8::/32), and 6to4 (2002::/16)
  if (g[0] === 0x2001 && (g[1] === 0x0000 || g[1] === 0x0db8)) return false;
  if (g[0] === 0x2002) return false;
  return true;
}

function isValidPortString(portPart: string): boolean {
  if (!/^[1-9]\d{0,4}$/.test(portPart)) return false;
  const n = Number(portPart);
  return Number.isInteger(n) && n >= 1 && n <= 65535;
}

function extractRawAuthorityHost(authority: string): string | null {
  if (!authority || authority.includes("@") || authority.includes("%")) return null;
  if (authority.startsWith("[")) {
    const closeIdx = authority.indexOf("]");
    if (closeIdx < 2) return null;
    const rest = authority.slice(closeIdx + 1);
    if (rest && (!rest.startsWith(":") || !isValidPortString(rest.slice(1)))) return null;
    return authority.slice(0, closeIdx + 1);
  }
  const colonIdx = authority.indexOf(":");
  if (colonIdx >= 0) {
    const portPart = authority.slice(colonIdx + 1);
    if (!isValidPortString(portPart)) return null;
    return authority.slice(0, colonIdx);
  }
  return authority;
}

function isPublicSafeHost(rawHost: string): boolean {
  const lower = rawHost.toLowerCase();
  if (!lower || lower.includes("%")) return false;
  if (lower.startsWith("[") || lower.includes(":")) return isPublicGlobalIpv6(lower);
  const host = lower.endsWith(".") ? lower.slice(0, -1) : lower;
  if (!host || host.length > 253 || host.startsWith(".") || host.includes("..")) return false;
  if (host === "localhost" || INTERNAL_HOST_SUFFIXES.some((s) => host.endsWith(s))) return false;
  if (NUMERIC_LIKE_HOST_RE.test(host)) {
    if (!CANONICAL_IPV4_RE.test(host)) return false;
    const [a, b, c, d] = host.split(".").map(Number) as [number, number, number, number];
    return !isBlockedIpv4Octets(a, b, c, d);
  }
  const labels = host.split(".");
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1]!;
  if (!PUBLIC_DNS_TLD_RE.test(tld)) return false;
  return labels.every((lbl) => PUBLIC_DNS_LABEL_RE.test(lbl));
}

/**
 * Strictly allows only credential-free public `https://` URLs.
 * Rejects non-HTTPS schemes, userinfo, loopback, RFC1918/CGNAT/link-local/ULA/IPv4-mapped IPv6,
 * single-label & internal hostnames (`.local`/`.internal`/`.lan`/`.home.arpa`), and integer/octal/hex IP obfuscations.
 */
export function isSafeHttpsHref(href: string): boolean {
  if (typeof href !== "string" || href.length < 9 || href.length > 512) return false;
  if (URL_UNSAFE_RE.test(href) || !/^https:\/\//i.test(href)) return false;
  const authority = href.slice(8).split(/[/?#]/, 1)[0] ?? "";
  const rawHost = extractRawAuthorityHost(authority);
  if (!rawHost || !isPublicSafeHost(rawHost)) return false;
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return false;
    return isPublicSafeHost(parsed.hostname);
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
