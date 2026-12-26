import { cleanup, Clipboard, openUrl, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { canonicalProviderId } from "../../client/model-options";
import { BusySpinner } from "../../motion/BusySpinner";
import { fieldStyle, inputFocusStyle, InlineBanner, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { openSafeAuthUrl, validateSafeAuthUrl, type OAuthInlineState } from "./auth-helpers";
import { settingsInsetStyle } from "./SettingsSectionCard";
import { authT } from "./strings-auth";

export interface OAuthInlinePanelProps {
  readonly state: OAuthInlineState;
  readonly promptDraft: string;
  readonly promptError: string | null;
  readonly onPromptDraftChange: (value: string) => void;
  readonly onSubmitPrompt: (overrideValue?: string) => void;
  readonly onCancel: () => void;
  readonly onSwitchMode: (manualCallback: boolean) => void;
}

/**
 * Non-blocking inline OAuth panel rendered directly inside the active provider card.
 * Always surfaces the callback URL / authorization code input alongside safe browser
 * open/copy controls, optional device code display, and Antigravity manual mode switch.
 */
export function OAuthInlinePanel(props: OAuthInlinePanelProps) {
  const copiedMark = signal<{ readonly attemptId: number; readonly kind: "url" | "code"; readonly value: string } | null>(null);
  const openFailedMark = signal<{ readonly attemptId: number; readonly url: string } | null>(null);
  let copyTimer: number | undefined;
  let disposed = false;
  let openSeq = 0;
  let copySeq = 0;

  const s = () => props.state;
  const safeAuthUrl = () => validateSafeAuthUrl(s().authUrl);
  const safeVerifyUrl = () => validateSafeAuthUrl(s().deviceCode?.verificationUri);
  const isSelectPrompt = () =>
    s().promptInputKind === "select" && Array.isArray(s().promptOptions) && (s().promptOptions?.length ?? 0) > 0;
  const showModeSwitch = () => canonicalProviderId(s().provider.provider) === "antigravity";

  const statusText = () => {
    const cur = s();
    if (cur.statusMessage) return cur.statusMessage;
    if (cur.submittedWaiting) return authT("inlineSubmittedWaitingStatus");
    return cur.flowMode === "manual" ? authT("inlineManualWaitingStatus") : authT("inlineWaitingStatus");
  };

  const promptLabel = () => s().promptMessage || s().instructions || authT("inlineCallbackPromptDefault");

  const isCopied = (kind: "url" | "code", value: string | null) => {
    const mark = copiedMark();
    return mark !== null && value !== null && mark.attemptId === s().attemptId && mark.kind === kind && mark.value === value;
  };

  const openFailedFor = (url: string | null) => {
    const mark = openFailedMark();
    return mark !== null && url !== null && mark.attemptId === s().attemptId && mark.url === url;
  };

  const openExternal = (url: string | null) => {
    const safe = validateSafeAuthUrl(url);
    if (!safe) return;
    const attemptId = s().attemptId;
    const seq = ++openSeq;
    openFailedMark.set(null);
    void openSafeAuthUrl(safe, openUrl).then((ok) => {
      if (disposed || seq !== openSeq || s().attemptId !== attemptId) return;
      if (!ok) openFailedMark.set({ attemptId, url: safe });
    });
  };

  const copyValue = (kind: "url" | "code", value: string | null) => {
    const safe = kind === "url" ? validateSafeAuthUrl(value) : value;
    if (!safe) return;
    const attemptId = s().attemptId;
    const seq = ++copySeq;
    void Promise.resolve()
      .then(() => Clipboard.writeText(safe))
      .then(() => {
        if (disposed || seq !== copySeq || s().attemptId !== attemptId) return;
        copiedMark.set({ attemptId, kind, value: safe });
        if (copyTimer !== undefined) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copyTimer = undefined;
          if (!disposed) copiedMark.set(null);
        }, 1800);
      })
      .catch(() => {});
  };

  cleanup(() => {
    disposed = true;
    openSeq += 1;
    copySeq += 1;
    if (copyTimer !== undefined) {
      clearTimeout(copyTimer);
      copyTimer = undefined;
    }
  });

  return (
    <View testID={`settings-oauth-inline-${s().provider.provider}`} style={{ ...settingsInsetStyle(), padding: 14, gap: 10 }}>
      {/* Top status bar */}
      <View testID="settings-oauth-status-row" style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <View style={{ paddingTop: 2 }}><BusySpinner color={palette().primary} /></View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text testID="settings-oauth-status-text" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, fontWeight: "600", color: palette().ink }}>
              {statusText()}
            </Text>
            <If when={s().isSwitchingAccount}>
              <Text testID="settings-oauth-switch-hint" style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().inkMuted }}>
                {authT("switchAccountHint")}
              </Text>
            </If>
          </View>
        </View>
        <V2Button testID="settings-oauth-cancel-btn" variant="ghost" size="xs" onPress={props.onCancel}>
          {authT("inlineCancelBtn")}
        </V2Button>
      </View>

      {/* Safe https:// authorization URL actions */}
      <If when={safeAuthUrl() !== null}>
        <View testID="settings-oauth-link-row" style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <V2Button testID="settings-oauth-open-link-btn" variant="secondary" size="xs" onPress={() => openExternal(safeAuthUrl())}>
              {authT("openAuthPageBtn")}
            </V2Button>
            <V2Button testID="settings-oauth-copy-link-btn" variant="ghost" size="xs" onPress={() => copyValue("url", safeAuthUrl())}>
              {isCopied("url", safeAuthUrl()) ? authT("copiedLinkBtn") : authT("copyAuthLinkBtn")}
            </V2Button>
          </View>
          <If when={openFailedFor(safeAuthUrl())}>
            <Text testID="settings-oauth-open-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().warn }}>
              {authT("openLinkFailed")}
            </Text>
          </If>
        </View>
      </If>

      <If when={s().unsafeUrlBlocked}>
        <Text testID="settings-oauth-unsafe-url-notice" style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().warn }}>
          {authT("unsafeAuthUrlBlocked")}
        </Text>
      </If>

      {/* Device code row (only when auth_device_code received) */}
      <If when={s().deviceCode !== null}>
        <View style={{ gap: 6 }}>
          <View testID="settings-oauth-device-code-row" style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{authT("deviceCodeLabel")}</Text>
            <View style={{ backgroundColor: palette().surface, borderRadius: RADIUS.control, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text
                testID="settings-oauth-device-code"
                style={{ fontFamily: "monospace", fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700", letterSpacing: 1.2, color: palette().primary }}
              >
                {s().deviceCode!.userCode}
              </Text>
            </View>
            <V2Button
              testID="settings-oauth-copy-code-btn"
              variant="ghost"
              size="xs"
              onPress={() => copyValue("code", s().deviceCode?.userCode ?? null)}
            >
              {isCopied("code", s().deviceCode?.userCode ?? null) ? authT("copiedLinkBtn") : authT("copyDeviceCodeBtn")}
            </V2Button>
            <If when={safeVerifyUrl() !== null}>
              <V2Button
                testID="settings-oauth-open-verify-btn"
                variant="secondary"
                size="xs"
                onPress={() => openExternal(safeVerifyUrl())}
              >
                {authT("openVerificationPageBtn")}
              </V2Button>
            </If>
          </View>
          <If when={openFailedFor(safeVerifyUrl())}>
            <Text
              testID="settings-oauth-verify-open-error"
              style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().warn }}
            >
              {authT("openVerifyLinkFailed")}
            </Text>
          </If>
        </View>
      </If>

      {/* Always-visible callback URL / authorization code paste section */}
      <View testID="settings-oauth-callback-section" style={{ gap: 6 }}>
        <Text
          testID="settings-oauth-prompt-label"
          style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 17, color: palette().inkMuted }}
        >
          {promptLabel()}
        </Text>
        <If when={isSelectPrompt()}>
          <View testID="settings-oauth-select-options" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Each of={s().promptOptions ?? []} key={(opt) => opt.id}>
              {(opt) => (
                <V2Button
                  testID={`settings-oauth-option-${opt().id}`}
                  variant="secondary"
                  size="xs"
                  disabled={s().submittingPrompt}
                  onPress={() => props.onSubmitPrompt(opt().id)}
                >
                  {opt().label}
                </V2Button>
              )}
            </Each>
          </View>
        </If>
        <If when={!isSelectPrompt()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="settings-oauth-callback-input"
              value={props.promptDraft}
              placeholder={s().promptPlaceholder ?? authT("inlineCallbackPlaceholder")}
              masked={s().promptInputKind === "secret"}
              onChange={(e) => props.onPromptDraftChange(e.value)}
              onSubmit={() => props.onSubmitPrompt()}
              style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 0 }}
            />
            <V2Button
              testID="settings-oauth-submit-btn"
              variant="primary"
              size="sm"
              busy={s().submittingPrompt}
              disabled={s().submittingPrompt}
              onPress={() => props.onSubmitPrompt()}
            >
              {s().submittingPrompt ? authT("promptSubmittingBtn") : authT("completeLoginBtn")}
            </V2Button>
          </View>
        </If>
        <If when={props.promptError !== null}>
          <InlineBanner testID="settings-oauth-prompt-error" tone="err" title={props.promptError!} />
        </If>
      </View>

      {/* Antigravity manual callback mode switch */}
      <If when={showModeSwitch()}>
        <View testID="settings-oauth-mode-switch-row" style={{ flexDirection: "row", alignItems: "center" }}>
          <V2Button
            testID="settings-oauth-mode-switch-btn"
            variant="link"
            size="xs"
            disabled={s().submittingPrompt}
            onPress={() => props.onSwitchMode(s().flowMode !== "manual")}
          >
            {s().flowMode === "manual" ? authT("switchToAutoModeBtn") : authT("switchToManualModeBtn")}
          </V2Button>
        </View>
      </If>
    </View>
  );
}
