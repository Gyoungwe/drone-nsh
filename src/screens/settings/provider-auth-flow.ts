import { cleanup, signal } from "nsh";
import type {
  AuthLoginPromptOption,
  AuthorizeProviderOptions,
  DroneClient,
  ProviderAuthInfo,
  RespondAuthPromptInput,
} from "../../client";
import { canonicalProviderId } from "../../client/model-options";
import {
  formatAuthErrorMessage,
  validateSafeAuthUrl,
  type OAuthInlineState,
} from "./auth-helpers";
import { authT } from "./strings-auth";

interface IncomingAuthEvent {
  readonly type?: string;
  readonly provider?: string;
  readonly loginId?: string;
  readonly url?: string;
  readonly authUrl?: string;
  readonly manualCallbackSupported?: boolean;
  readonly mode?: "loopback" | "manual";
  readonly instructions?: string;
  readonly promptId?: string;
  readonly message?: string;
  readonly placeholder?: string;
  readonly inputKind?: "text" | "secret" | "select";
  readonly options?: readonly AuthLoginPromptOption[];
  readonly verificationUri?: string;
  readonly userCode?: string;
}

/**
 * Race-safe inline OAuth state machine for Models settings:
 * - Filters all auth events by `(attemptId, canonicalProviderId(provider), loginId)`.
 * - Always exposes the inline callback URL / code input from the initial waiting state.
 * - Handles `auth_url`, `auth_prompt`, `auth_prompt_cleared`, `auth_device_code`, and `auth_progress`.
 */
export function createOAuthInlineController(deps: {
  readonly client: () => DroneClient;
  readonly onCancelled: () => void;
}) {
  const inlineAuth = signal<OAuthInlineState | null>(null);
  const promptDraft = signal<string>("");
  const promptError = signal<string | null>(null);
  let authSeq = 0;
  let unsubscribeAuthEvents: (() => void) | null = null;

  const teardownListener = () => {
    if (unsubscribeAuthEvents) {
      unsubscribeAuthEvents();
      unsubscribeAuthEvents = null;
    }
  };

  const reset = () => {
    teardownListener();
    inlineAuth.set(null);
    promptDraft.set("");
    promptError.set(null);
  };

  const begin = (provider: ProviderAuthInfo, options?: AuthorizeProviderOptions): number => {
    const seq = ++authSeq;
    teardownListener();
    promptDraft.set("");
    promptError.set(null);
    if (provider.authKind !== "oauth") return seq;

    const targetProvider = canonicalProviderId(provider.provider);
    inlineAuth.set({
      attemptId: seq,
      provider,
      isSwitchingAccount: provider.connected,
      loginId: null,
      flowMode: options?.manualCallback ? "manual" : "loopback",
      manualCallbackSupported: targetProvider === "antigravity",
      statusMessage: null,
      authUrl: null,
      instructions: null,
      deviceCode: null,
      promptId: null,
      promptMessage: null,
      promptPlaceholder: null,
      promptInputKind: null,
      promptOptions: null,
      submittingPrompt: false,
      submittedWaiting: false,
    });

    const client = deps.client();
    if (client.events?.subscribe) {
      unsubscribeAuthEvents = client.events.subscribe((rawEvent) => {
        if (seq !== authSeq) return;
        const ev = rawEvent as unknown as IncomingAuthEvent;
        if (!ev || typeof ev !== "object") return;
        if (
          ev.type !== "auth_url" &&
          ev.type !== "auth_prompt" &&
          ev.type !== "auth_prompt_cleared" &&
          ev.type !== "auth_device_code" &&
          ev.type !== "auth_progress"
        ) {
          return;
        }
        if (ev.provider && canonicalProviderId(ev.provider) !== targetProvider) return;
        const cur = inlineAuth();
        if (!cur || cur.attemptId !== seq) return;
        const evLoginId = typeof ev.loginId === "string" && ev.loginId.trim().length > 0 ? ev.loginId.trim() : null;
        if (cur.loginId && evLoginId && cur.loginId !== evLoginId) return;
        const nextLoginId = cur.loginId ?? evLoginId;

        if (ev.type === "auth_url") {
          const safe = validateSafeAuthUrl(ev.url ?? ev.authUrl);
          if (!safe) return;
          inlineAuth.set({
            ...cur,
            loginId: nextLoginId,
            authUrl: safe,
            flowMode: ev.mode === "manual" || ev.mode === "loopback" ? ev.mode : cur.flowMode,
            manualCallbackSupported:
              typeof ev.manualCallbackSupported === "boolean"
                ? ev.manualCallbackSupported
                : cur.manualCallbackSupported,
            instructions: typeof ev.instructions === "string" && ev.instructions.trim() ? ev.instructions.trim() : cur.instructions,
          });
        } else if (ev.type === "auth_prompt") {
          promptError.set(null);
          inlineAuth.set({
            ...cur,
            loginId: nextLoginId,
            promptId: ev.promptId ?? null,
            promptMessage: typeof ev.message === "string" && ev.message.trim() ? ev.message.trim() : null,
            promptPlaceholder: typeof ev.placeholder === "string" && ev.placeholder.trim() ? ev.placeholder.trim() : null,
            promptInputKind: ev.inputKind ?? "text",
            promptOptions: Array.isArray(ev.options) && ev.options.length > 0 ? ev.options : null,
            submittingPrompt: false,
            submittedWaiting: false,
          });
        } else if (ev.type === "auth_prompt_cleared") {
          if (cur.promptId && ev.promptId && cur.promptId !== ev.promptId) return;
          inlineAuth.set({
            ...cur,
            loginId: nextLoginId,
            promptId: null,
            promptMessage: null,
            promptPlaceholder: null,
            promptInputKind: null,
            promptOptions: null,
            submittingPrompt: false,
          });
        } else if (ev.type === "auth_device_code") {
          const userCode = typeof ev.userCode === "string" ? ev.userCode.trim() : "";
          const verificationUri = typeof ev.verificationUri === "string" ? ev.verificationUri.trim() : "";
          if (!userCode) return;
          inlineAuth.set({
            ...cur,
            loginId: nextLoginId,
            deviceCode: { userCode, verificationUri },
          });
        } else if (ev.type === "auth_progress") {
          const message = typeof ev.message === "string" ? ev.message.trim() : "";
          if (!message) return;
          inlineAuth.set({
            ...cur,
            loginId: nextLoginId,
            statusMessage: message,
          });
        }
      });
    }
    return seq;
  };

  const bump = (): number => {
    const seq = ++authSeq;
    reset();
    return seq;
  };

  const isCurrent = (seq: number) => seq === authSeq;

  const cancel = async (): Promise<void> => {
    const active = inlineAuth();
    authSeq += 1;
    reset();
    deps.onCancelled();
    if (active) {
      try {
        await deps.client().settings.cancelAuthorize?.(active.provider.provider);
      } catch {
        // Ignore cancel transport errors after local teardown
      }
    }
  };

  cleanup(() => {
    authSeq += 1;
    teardownListener();
  });

  const submitPrompt = async (overrideValue?: string) => {
    const active = inlineAuth();
    if (!active || active.submittingPrompt) return;
    const value = (overrideValue ?? promptDraft()).trim();
    if (!value) {
      promptError.set(authT("promptEmptyErr"));
      return;
    }
    const respondAuthPrompt = deps.client().settings.respondAuthPrompt;
    if (!respondAuthPrompt) {
      promptError.set(authT("promptUnsupportedErr"));
      return;
    }
    const seq = authSeq;
    promptError.set(null);
    inlineAuth.set({ ...active, submittingPrompt: true });
    try {
      const payload: RespondAuthPromptInput = {
        provider: active.provider.provider,
        ...(active.loginId ? { loginId: active.loginId } : {}),
        ...(active.promptId ? { promptId: active.promptId } : {}),
        value,
      };
      await respondAuthPrompt.call(deps.client().settings, payload);
      if (seq !== authSeq) return;
      const cur = inlineAuth();
      if (cur && cur.attemptId === seq) {
        inlineAuth.set({ ...cur, submittingPrompt: false, submittedWaiting: true });
      }
      promptDraft.set("");
    } catch (err) {
      if (seq !== authSeq) return;
      const cur = inlineAuth();
      if (cur && cur.attemptId === seq) {
        inlineAuth.set({ ...cur, submittingPrompt: false });
      }
      promptError.set(formatAuthErrorMessage(err, "回调或授权码提交失败", "Failed to submit callback or code"));
    }
  };

  return {
    inlineAuth,
    promptDraft,
    promptError,
    begin,
    bump,
    isCurrent,
    reset,
    cancel,
    submitPrompt,
  };
}
