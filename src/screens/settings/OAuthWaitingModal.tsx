import { cleanup, Clipboard, openUrl, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { providerTitle } from "../../client/model-options";
import { BusySpinner } from "../../motion/BusySpinner";
import { EditorialModal, fieldStyle, InlineBanner, ProviderLogo, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { openSafeAuthUrl, validateSafeAuthUrl, type OAuthModalState } from "./auth-helpers";
import { authT } from "./strings-auth";

export interface OAuthWaitingModalProps {
  readonly state: OAuthModalState | null;
  readonly promptDraft: string;
  readonly promptError: string | null;
  readonly onPromptDraftChange: (value: string) => void;
  readonly onSubmitPrompt: () => void;
  readonly onCancel: () => void;
}

/**
 * Calm Quire editorial modal for browser loopback OAuth sign-in.
 *
 * Default `waiting` mode NEVER shows a paste/receipt input field — it displays a
 * soft spinner, clear browser-redirect instructions, and an optional safe `https://`
 * fallback link row. Only when the host explicitly requests manual input (`prompt`
 * mode for headless/remote setups) does the code/URL field expand.
 */
export function OAuthWaitingModal(props: OAuthWaitingModalProps) {
  const copiedMark = signal<{ readonly attemptId: number | undefined; readonly url: string } | null>(null);
  const openFailedMark = signal<{ readonly attemptId: number | undefined; readonly url: string } | null>(null);
  let copyTimer: number | undefined;
  let openSeq = 0;
  let copySeq = 0;

  const current = () => props.state;
  const safeAuthUrl = () => validateSafeAuthUrl(current()?.authUrl);
  const isPrompt = () => current()?.mode === "prompt";
  const label = () => {
    const s = current();
    return s ? providerTitle(s.provider.provider, s.provider.label) : "";
  };
  const copied = () => {
    const mark = copiedMark();
    const s = current();
    const url = safeAuthUrl();
    return mark !== null && s !== null && url !== null && mark.attemptId === s.attemptId && mark.url === url;
  };
  const openFailed = () => {
    const mark = openFailedMark();
    const s = current();
    const url = safeAuthUrl();
    return mark !== null && s !== null && url !== null && mark.attemptId === s.attemptId && mark.url === url;
  };

  const handleOpenLink = () => {
    const s = current();
    const url = safeAuthUrl();
    if (!s || !url) return;
    const attemptId = s.attemptId;
    const seq = ++openSeq;
    openFailedMark.set(null);
    void openSafeAuthUrl(url, openUrl).then((ok) => {
      if (seq === openSeq && !ok) openFailedMark.set({ attemptId, url });
    });
  };

  const handleCopyLink = () => {
    const s = current();
    const url = safeAuthUrl();
    if (!s || !url) return;
    const attemptId = s.attemptId;
    const seq = ++copySeq;
    void Promise.resolve()
      .then(() => Clipboard.writeText(url))
      .then(() => {
        if (seq !== copySeq) return;
        copiedMark.set({ attemptId, url });
        if (copyTimer !== undefined) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copiedMark.set(null);
          copyTimer = undefined;
        }, 1800);
      })
      .catch(() => {});
  };

  cleanup(() => {
    if (copyTimer !== undefined) {
      clearTimeout(copyTimer);
      copyTimer = undefined;
    }
  });

  return (
    <EditorialModal
      testID="settings-oauth-modal"
      open={current() !== null}
      size="sm"
      title={isPrompt() ? authT("promptTitle") : authT("waitingTitle")}
      subtitle={
        isPrompt()
          ? (current()?.promptMessage?.trim() || authT("promptDefaultMessage"))
          : authT("waitingSubtitle")
      }
      closeOnBackdropClick={false}
      onClose={props.onCancel}
      closeTestID="settings-oauth-close"
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="settings-oauth-cancel-btn"
            variant={isPrompt() ? "ghost" : "secondary"}
            size="sm"
            onPress={props.onCancel}
          >
            {authT("cancelAuthBtn")}
          </V2Button>
          <If when={isPrompt()}>
            <V2Button
              testID="settings-oauth-submit-btn"
              variant="primary"
              size="sm"
              busy={Boolean(current()?.submittingPrompt)}
              disabled={Boolean(current()?.submittingPrompt)}
              onPress={props.onSubmitPrompt}
            >
              {current()?.submittingPrompt ? authT("promptSubmittingBtn") : authT("promptSubmitBtn")}
            </V2Button>
          </If>
        </View>
      }
    >
      <If when={current() !== null}>
        <View style={{ gap: 12 }}>
          <View
            testID="settings-oauth-waiting-row"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: RADIUS.control,
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <If when={!isPrompt()}>
              <BusySpinner color={palette().primary} />
            </If>
            <ProviderLogo
              providerId={current()!.provider.provider}
              name={label()}
              size={18}
              testID="settings-oauth-provider-logo"
            />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {label()}
              </Text>
              <If when={current()!.isSwitchingAccount}>
                <Text
                  testID="settings-oauth-switch-hint"
                  style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}
                >
                  {authT("switchAccountHint")}
                </Text>
              </If>
              <If when={!current()!.isSwitchingAccount && Boolean(current()!.provider.accountHint)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                  {current()!.provider.accountHint!}
                </Text>
              </If>
            </View>
          </View>

          <If when={isPrompt()}>
            <View testID="settings-oauth-prompt-section" style={{ gap: 6 }}>
              <Input
                testID="settings-oauth-prompt-input"
                value={props.promptDraft}
                placeholder={current()?.promptPlaceholder?.trim() || authT("promptPlaceholder")}
                onChange={(e) => props.onPromptDraftChange(e.value)}
                onSubmit={props.onSubmitPrompt}
                style={{ ...fieldStyle({ density: "normal" }), width: "100%" }}
              />
              <If when={props.promptError !== null}>
                <InlineBanner
                  testID="settings-oauth-prompt-error"
                  tone="err"
                  title={props.promptError!}
                />
              </If>
            </View>
          </If>

          <If when={safeAuthUrl() !== null}>
            <View
              testID="settings-oauth-fallback-link-row"
              style={{
                flexDirection: "row",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 6,
                paddingTop: 2,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {authT("browserFallbackLead")}
              </Text>
              <V2Button
                testID="settings-oauth-open-link-btn"
                variant="link"
                size="xs"
                onPress={handleOpenLink}
              >
                {authT("openLinkBtn")}
              </V2Button>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>·</Text>
              <V2Button
                testID="settings-oauth-copy-link-btn"
                variant="ghost"
                size="xs"
                onPress={handleCopyLink}
              >
                {copied() ? authT("copiedLinkBtn") : authT("copyLinkBtn")}
              </V2Button>
            </View>
          </If>

          <If when={openFailed() && safeAuthUrl() !== null}>
            <Text
              testID="settings-oauth-open-error"
              style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().warn }}
            >
              {authT("openLinkFailed")}
            </Text>
          </If>
        </View>
      </If>
    </EditorialModal>
  );
}
