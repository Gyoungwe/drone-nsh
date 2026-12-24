import type { AuthLoginPromptOption, ProviderAuthInfo } from "../../client";
import { language } from "../../i18n";
import { authT } from "./strings-auth";

export type OAuthFlowMode = "loopback" | "manual";

export interface OAuthDeviceCode {
  readonly userCode: string;
  readonly verificationUri: string;
}

export interface OAuthInlineState {
  readonly attemptId: number;
  readonly provider: ProviderAuthInfo;
  readonly isSwitchingAccount: boolean;
  readonly loginId: string | null;
  readonly flowMode: OAuthFlowMode;
  readonly manualCallbackSupported: boolean;
  readonly statusMessage: string | null;
  readonly authUrl: string | null;
  readonly unsafeUrlBlocked: boolean;
  readonly instructions: string | null;
  readonly deviceCode: OAuthDeviceCode | null;
  readonly promptId: string | null;
  readonly promptMessage: string | null;
  readonly promptPlaceholder: string | null;
  readonly promptInputKind: "text" | "secret" | "select" | null;
  readonly promptOptions: readonly AuthLoginPromptOption[] | null;
  readonly submittingPrompt: boolean;
  readonly submittedWaiting: boolean;
}

const MAX_AUTH_URL_LEN = 16_384;
const EXPLICIT_HTTPS_PREFIX_RE = /^https:\/\//i;
const WHITESPACE_RE = /\s/u;

function hasForbiddenUrlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      code === 0xfeff
    ) {
      return true;
    }
  }
  return false;
}

function extractAuthority(rawHttpsUrl: string): string {
  const rest = rawHttpsUrl.slice("https://".length);
  const end = rest.search(/[/?#]/);
  return end >= 0 ? rest.slice(0, end) : rest;
}

/**
 * Strict allowlist for OAuth browser fallback links shown in the waiting modal.
 * Never trims input so leading/trailing `\r`, `\n`, tabs, or spaces are rejected;
 * only permits explicit `https://` URLs with a non-empty host and no userinfo,
 * backslashes in authority, whitespace, or control characters.
 */
export function validateSafeAuthUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > MAX_AUTH_URL_LEN) return null;
  if (hasForbiddenUrlChar(raw) || WHITESPACE_RE.test(raw)) return null;
  if (!EXPLICIT_HTTPS_PREFIX_RE.test(raw)) return null;
  const authority = extractAuthority(raw);
  if (!authority || authority.includes("@") || authority.includes("\\")) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return null;
  if (parsed.username || parsed.password) return null;
  return parsed.toString();
}

export type AuthUrlOpener = (url: string) => unknown;

/**
 * Validates and opens an OAuth fallback URL, normalizing synchronous throws,
 * rejected promises, and `{ opened: false }` results into `Promise<boolean>`.
 */
export async function openSafeAuthUrl(raw: unknown, opener: AuthUrlOpener): Promise<boolean> {
  const safe = validateSafeAuthUrl(raw);
  if (!safe) return false;
  try {
    const res = await Promise.resolve().then(() => opener(safe));
    if (res && typeof res === "object" && "opened" in res && (res as { opened?: unknown }).opened === false) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function hasConnectedOAuthProvider(providers: readonly ProviderAuthInfo[]): boolean {
  return providers.some((p) => p.connected && p.authKind !== "api-key");
}

export function isGoogleVerificationError(raw: string): boolean {
  return /account verification is required|verify your account|subscription_required|not eligible|ineligible|validation_required/i.test(
    raw,
  );
}

export function isModelsJsonError(raw: string): boolean {
  return /models\.json|invalid.*model.*config|failed to parse.*models/i.test(raw);
}

/**
 * Redacts OAuth tokens, authorization codes, bearer headers, JWTs, and API keys
 * before error text is surfaced in UI banners.
 */
export function redactAuthSecrets(text: string): string {
  return text
    .replace(/\b(Bearer)\s+\S+/gi, "$1 [REDACTED]")
    .replace(/((?:https?):\/\/)([^/\s@]+)@/gi, "$1[REDACTED]@")
    .replace(
      /([?&]?\\?["']?(?:access_token|refresh_token|id_token|client_secret|client_assertion|code_verifier|device_code|session_token|api_key|apikey|authorization_code|authorization|oauth_code|auth_code|user_code|code|state|token|secret|password)\\?["']?\s*[:=]\s*)(?:\\"(?:(?!\\").)*\\"|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"'&,;}{\\]+)/gi,
      (match, prefix: string) => {
        const value = match.slice(prefix.length);
        if (value.startsWith('\\"') && value.endsWith('\\"')) return `${prefix}\\"[REDACTED]\\"`;
        if (value.startsWith("\"") && value.endsWith("\"")) return `${prefix}"[REDACTED]"`;
        if (value.startsWith("'") && value.endsWith("'")) return `${prefix}'[REDACTED]'`;
        return `${prefix}[REDACTED]`;
      },
    )
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]")
    .replace(/\bya29\.[^\s"'&;]+/gi, "[REDACTED]")
    .replace(/(?<![A-Za-z0-9_])(?:AIza[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|4(?:\/|%2[Ff])[0-9][A-Za-z0-9._%-]{4,})/g, "[REDACTED]");
}

const CANCELLED_ERROR_RE = /^(?:(?:native |oauth (?:loopback )?)?(?:login |authorization )?cancell?ed|(?:授权)?已取消)$/i;
const INTERNAL_TRANSPORT_RE = /\b(?:pipe\s+(?:invoke|disconnected|closed|hello|request|response)|invalid\s+pipe|nsh(?:-host)?|stdio|node(?:\.js)?)\b/i;

export function formatAuthErrorMessage(
  err: unknown,
  fallbackZh: string,
  fallbackEn: string,
): string {
  const errCode =
    err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code.trim().toUpperCase()
      : "";
  if (errCode === "CANCELLED" || errCode === "CANCELED") {
    return authT("authCancelledNotice");
  }
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = raw.trim();
  if (cleaned) {
    if (isGoogleVerificationError(cleaned)) return authT("googleVerificationErr");
    if (isModelsJsonError(cleaned)) return authT("modelsConfigErr");
    if (CANCELLED_ERROR_RE.test(cleaned)) return authT("authCancelledNotice");
    if (/oauth callback timed out|pipe (?:invoke|hello) timeout|登录超时|timed out/i.test(cleaned)) {
      return authT("authTimeoutErr");
    }
    if (INTERNAL_TRANSPORT_RE.test(cleaned)) {
      return language() === "zh" ? fallbackZh : fallbackEn;
    }
    return redactAuthSecrets(cleaned);
  }
  return language() === "zh" ? fallbackZh : fallbackEn;
}
