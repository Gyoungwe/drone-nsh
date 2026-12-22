import type { ProviderAuthInfo } from "../../client";
import { language } from "../../i18n";
import { authT } from "./strings-auth";

export type OAuthModalMode = "waiting" | "prompt";

export interface OAuthModalState {
  readonly mode: OAuthModalMode;
  readonly provider: ProviderAuthInfo;
  readonly isSwitchingAccount: boolean;
  readonly authUrl: string | null;
  readonly promptId: string | null;
  readonly promptMessage: string | null;
  readonly promptPlaceholder: string | null;
  readonly submittingPrompt: boolean;
}

const MAX_AUTH_URL_LEN = 16_384;

function hasForbiddenUrlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

/**
 * Strict allowlist for OAuth browser fallback links shown in the waiting modal.
 * Only allows clean `https://` URLs with no embedded credentials or control characters.
 */
export function validateSafeAuthUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AUTH_URL_LEN || hasForbiddenUrlChar(trimmed)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  return parsed.toString();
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

export function formatAuthErrorMessage(
  err: unknown,
  fallbackZh: string,
  fallbackEn: string,
): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = raw.trim();
  if (cleaned) {
    if (isGoogleVerificationError(cleaned)) return authT("googleVerificationErr");
    if (isModelsJsonError(cleaned)) return authT("modelsConfigErr");
    if (/oauth callback timed out|登录超时|timed out/i.test(cleaned)) {
      return authT("authTimeoutErr");
    }
    if (/^(?:login cancelled|authorization cancelled|cancelled|canceled|已取消)$/i.test(cleaned)) {
      return authT("authCancelledNotice");
    }
    return cleaned;
  }
  return language() === "zh" ? fallbackZh : fallbackEn;
}
