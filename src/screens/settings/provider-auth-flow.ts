import { cleanup, signal } from "nsh";
import type { DroneClient, ProviderAuthInfo } from "../../client";
import { canonicalProviderId } from "../../client/model-options";
import {
  formatAuthErrorMessage,
  validateSafeAuthUrl,
  type OAuthModalState,
} from "./auth-helpers";
import { authT } from "./strings-auth";

interface OptionalAuthEvent {
  readonly type?: string;
  readonly provider?: string;
  readonly url?: string;
  readonly authUrl?: string;
  readonly promptId?: string;
  readonly message?: string;
  readonly placeholder?: string;
}

type OptionalAuthSettings = {
  cancelAuthorize?: (provider: string) => Promise<void>;
  respondAuthPrompt?: (promptId: string, value: string) => Promise<void>;
};

/**
 * Manages the OAuth waiting modal state machine:
 * - Default browser-loopback `waiting` mode (never renders a paste/receipt input).
 * - Optional `auth_url` event updates the subtle safe `https://` fallback link row.
 * - Explicit `auth_prompt` event expands the manual code/URL input (headless/remote fallback).
 */
export function createOAuthModalController(deps: {
  readonly client: () => DroneClient;
  readonly onCancelled: () => void;
}) {
  const authModal = signal<OAuthModalState | null>(null);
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
    authModal.set(null);
    promptDraft.set("");
    promptError.set(null);
  };

  const begin = (provider: ProviderAuthInfo): number => {
    const seq = ++authSeq;
    teardownListener();
    promptDraft.set("");
    promptError.set(null);
    if (provider.authKind !== "oauth") return seq;

    const client = deps.client();
    authModal.set({
      attemptId: seq,
      mode: "waiting",
      provider,
      isSwitchingAccount: provider.connected,
      authUrl: null,
      promptId: null,
      promptMessage: null,
      promptPlaceholder: null,
      submittingPrompt: false,
    });
    if (client.events?.subscribe) {
      const targetProvider = canonicalProviderId(provider.provider);
      unsubscribeAuthEvents = client.events.subscribe((rawEvent) => {
        if (seq !== authSeq) return;
        const ev = rawEvent as unknown as OptionalAuthEvent;
        if (!ev || typeof ev !== "object") return;
        if (ev.provider && canonicalProviderId(ev.provider) !== targetProvider) return;
        const cur = authModal();
        if (!cur) return;
        if (ev.type === "auth_url") {
          const safe = validateSafeAuthUrl(ev.url ?? ev.authUrl);
          if (safe) authModal.set({ ...cur, authUrl: safe });
        } else if (ev.type === "auth_prompt") {
          authModal.set({
            ...cur,
            mode: "prompt",
            promptId: ev.promptId ?? null,
            promptMessage: ev.message ?? null,
            promptPlaceholder: ev.placeholder ?? null,
            submittingPrompt: false,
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

  const cancel = () => {
    const active = authModal();
    authSeq += 1;
    reset();
    deps.onCancelled();
    if (active) {
      const ext = deps.client().settings as unknown as OptionalAuthSettings;
      void Promise.resolve()
        .then(() => ext.cancelAuthorize?.(active.provider.provider))
        .catch(() => {});
    }
  };

  cleanup(() => {
    authSeq += 1;
    teardownListener();
  });

  const submitPrompt = async () => {
    const active = authModal();
    if (!active || active.mode !== "prompt" || active.submittingPrompt) return;
    const value = promptDraft().trim();
    if (!value) {
      promptError.set(authT("promptEmptyErr"));
      return;
    }
    const ext = deps.client().settings as unknown as OptionalAuthSettings;
    if (!ext.respondAuthPrompt) {
      promptError.set(authT("promptUnsupportedErr"));
      return;
    }
    const seq = authSeq;
    promptError.set(null);
    authModal.set({ ...active, submittingPrompt: true });
    try {
      await ext.respondAuthPrompt(active.promptId ?? "", value);
      if (seq !== authSeq) return;
      const cur = authModal();
      if (cur && cur.mode === "prompt") {
        authModal.set({ ...cur, mode: "waiting", submittingPrompt: false });
      }
      promptDraft.set("");
    } catch (err) {
      if (seq !== authSeq) return;
      const cur = authModal();
      if (cur) authModal.set({ ...cur, submittingPrompt: false });
      promptError.set(formatAuthErrorMessage(err, "授权码提交失败", "Failed to submit code"));
    }
  };

  return {
    authModal,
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
