import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, MobileAccessMode, MobileLinkStatus } from "../../client";
import { language } from "../../i18n";
import {
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage, validateWebdavUrl } from "./helpers";
import { settingsT } from "./strings";

export interface LinkSyncSectionProps {
  readonly client: DroneClient;
  readonly mobileLink: MobileLinkStatus | null;
  readonly webdavUrl: string;
  readonly webdavUsername: string;
  readonly webdavPasswordSet: boolean;
  readonly webdavEnabled: boolean;
  readonly onMobileLinkChange: (next: MobileLinkStatus) => void;
  readonly onWebdavChange: (patch: {
    url: string;
    username: string;
    passwordSet: boolean;
    enabled: boolean;
  }) => void;
  readonly onOpenMobilePreview?: () => void;
}

export function LinkSyncSection(props: LinkSyncSectionProps) {
  const isZh = () => language() === "zh";

  // Mobile Link state
  const mobileBusy = signal(false);
  const mobileNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  // WebDAV state
  const urlDraft = signal(props.webdavUrl);
  const usernameDraft = signal(props.webdavUsername);
  const passwordDraft = signal("");
  const enabledDraft = signal(props.webdavEnabled);
  const webdavBusy = signal(false);
  const webdavSaved = signal(false);
  const webdavSyncNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const webdavError = signal<string | null>(null);

  effect(() => {
    urlDraft.set(props.webdavUrl);
    usernameDraft.set(props.webdavUsername);
    enabledDraft.set(props.webdavEnabled);
  });

  const handleToggleMobile = async (enabled: boolean) => {
    if (!props.client.settings.setMobileLinkPrefs) {
      mobileNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持修改手机互联设置。" : "Updating Mobile Link preferences is unavailable.",
      });
      return;
    }
    mobileBusy.set(true);
    mobileNotice.set(null);
    try {
      const next = await props.client.settings.setMobileLinkPrefs({ enabled });
      props.onMobileLinkChange(next);
    } catch (err) {
      mobileNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "更新手机互联开关失败", "Failed to update Mobile Link state"),
      });
    } finally {
      mobileBusy.set(false);
    }
  };

  const handleMobileAccessMode = async (accessMode: MobileAccessMode) => {
    if (!props.client.settings.setMobileLinkPrefs) {
      mobileNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持切换手机访问模式。" : "Changing Mobile Link access mode is unavailable.",
      });
      return;
    }
    mobileBusy.set(true);
    mobileNotice.set(null);
    try {
      const next = await props.client.settings.setMobileLinkPrefs({ accessMode });
      props.onMobileLinkChange(next);
    } catch (err) {
      mobileNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "切换访问模式失败", "Failed to switch access mode"),
      });
    } finally {
      mobileBusy.set(false);
    }
  };

  const handleRotatePairing = async () => {
    if (!props.client.settings.rotateMobilePairing) {
      mobileNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持刷新配对码。" : "Rotating pairing code is unavailable.",
      });
      return;
    }
    mobileBusy.set(true);
    mobileNotice.set(null);
    try {
      const next = await props.client.settings.rotateMobilePairing();
      props.onMobileLinkChange(next);
    } catch (err) {
      mobileNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "刷新配对码失败", "Failed to rotate pairing code"),
      });
    } finally {
      mobileBusy.set(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!props.client.settings.revokeMobileDevice) {
      mobileNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持移除设备。" : "Revoking paired devices is unavailable.",
      });
      return;
    }
    mobileBusy.set(true);
    mobileNotice.set(null);
    try {
      const next = await props.client.settings.revokeMobileDevice(deviceId);
      props.onMobileLinkChange(next);
    } catch (err) {
      mobileNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "移除设备失败", "Failed to revoke device"),
      });
    } finally {
      mobileBusy.set(false);
    }
  };

  const handleSaveWebdav = async () => {
    webdavSaved.set(false);
    webdavError.set(null);
    webdavSyncNotice.set(null);

    const url = urlDraft().trim();
    const enabled = enabledDraft();
    const validation = validateWebdavUrl(url, enabled);
    if (validation === "required") {
      webdavError.set(settingsT("webdavUrlRequired"));
      return;
    }
    if (validation === "invalid") {
      webdavError.set(settingsT("webdavUrlInvalid"));
      return;
    }

    webdavBusy.set(true);
    try {
      if (props.client.settings.saveWebdavCredentials) {
        const res = await props.client.settings.saveWebdavCredentials({
          url,
          username: usernameDraft().trim(),
          password: passwordDraft().trim() || undefined,
          enabled,
        });
        props.onWebdavChange({
          url: res.url,
          username: res.username,
          passwordSet: Boolean(res.passwordSet),
          enabled: res.enabled,
        });
      } else {
        await props.client.settings.patch({
          webdavUrl: url,
          webdavUsername: usernameDraft().trim(),
          webdavEnabled: enabled,
        });
        props.onWebdavChange({
          url,
          username: usernameDraft().trim(),
          passwordSet: props.webdavPasswordSet || Boolean(passwordDraft().trim()),
          enabled,
        });
      }
      passwordDraft.set("");
      webdavSaved.set(true);
    } catch (err) {
      webdavError.set(
        extractErrorMessage(err, "保存 WebDAV 同步配置失败", "Failed to save WebDAV settings"),
      );
    } finally {
      webdavBusy.set(false);
    }
  };

  const handleTestWebdav = async () => {
    if (!props.client.settings.testWebdav) {
      webdavError.set(isZh() ? "当前后台暂不支持 WebDAV 连通测试。" : "WebDAV connectivity test is unavailable.");
      return;
    }
    webdavBusy.set(true);
    webdavError.set(null);
    webdavSyncNotice.set(null);
    try {
      const res = await props.client.settings.testWebdav();
      webdavSyncNotice.set({
        tone: res.ok ? "ok" : "err",
        text: res.message,
      });
    } catch (err) {
      webdavError.set(extractErrorMessage(err, "WebDAV 连通测试失败", "WebDAV test failed"));
    } finally {
      webdavBusy.set(false);
    }
  };

  const handleSyncWebdavNow = async () => {
    if (!props.client.settings.syncWebdavNow) {
      webdavError.set(isZh() ? "当前后台暂不支持立即同步。" : "Immediate WebDAV sync is unavailable.");
      return;
    }
    webdavBusy.set(true);
    webdavError.set(null);
    webdavSyncNotice.set(null);
    try {
      const res = await props.client.settings.syncWebdavNow();
      webdavSyncNotice.set({
        tone: res.ok ? "ok" : "err",
        text: res.message || res.detail || (res.ok ? settingsT("webdavSavedNotice") : ""),
      });
    } catch (err) {
      webdavError.set(extractErrorMessage(err, "WebDAV 立即同步失败", "WebDAV sync failed"));
    } finally {
      webdavBusy.set(false);
    }
  };

  const mobile = () => props.mobileLink;
  const devices = () => mobile()?.devices ?? [];

  return (
    <View testID="settings-tab-sync" style={{ gap: 20 }}>
      {/* 1. Mobile Link */}
      <View testID="settings-mobile-link-card" style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <View style={{ gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                {settingsT("sectionMobileLink")}
              </Text>
              <StatusChip testID="settings-mobile-status" tone={mobile()?.enabled ? "ok" : "idle"}>
                {mobile()?.enabled
                  ? settingsT("mobileLinkOn", { count: mobile()?.connectedDevices ?? 0 })
                  : settingsT("mobileLinkOff")}
              </StatusChip>
            </View>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("mobileLinkDesc")}
            </Text>
          </View>

          <Switch
            testID="settings-mobile-enabled-switch"
            checked={Boolean(mobile()?.enabled)}
            disabled={mobileBusy()}
            onCheckedChange={(v) => void handleToggleMobile(v)}
            accessibilityLabel={settingsT("mobileLinkEnabled")}
          />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <V2Button
            testID="open-iphone16pro-preview"
            variant="secondary"
            size="sm"
            onPress={() => props.onOpenMobilePreview?.()}
          >
            {isZh()
              ? "打开 iPhone 16 Pro 手机端预览 (393×852)"
              : "Open iPhone 16 Pro Mobile Preview (393×852)"}
          </V2Button>
        </View>

        <If when={mobileNotice() !== null}>
          <InlineBanner
            testID="settings-mobile-notice"
            tone={mobileNotice()!.tone}
            title={mobileNotice()!.text}
          />
        </If>

        <If when={Boolean(mobile()?.enabled)}>
          <View style={{ gap: 12 }}>
            {/* Access mode row */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
                {settingsT("mobileAccessModeLabel")}
              </Text>
              <Segmented<MobileAccessMode>
                testID="settings-mobile-access-mode"
                label={settingsT("mobileAccessModeLabel")}
                value={mobile()?.accessMode ?? "collaborate"}
                onChange={(mode) => void handleMobileAccessMode(mode)}
                options={[
                  { value: "collaborate", label: settingsT("mobileModeCollaborate"), disabled: mobileBusy() },
                  { value: "readonly", label: settingsT("mobileModeReadonly"), disabled: mobileBusy() },
                ]}
              />
            </View>

            {/* 6-digit pairing code + URL */}
            <View
              style={{
                backgroundColor: palette().surface,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                padding: 12,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <View style={{ gap: 2 }}>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("mobilePairingCodeLabel")}
                  </Text>
                  <Text
                    testID="settings-mobile-pairing-code"
                    style={{
                      fontSize: 20,
                      fontWeight: "700",
                      letterSpacing: 2,
                      fontFamily: "monospace",
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      color: palette().ink,
                    }}
                  >
                    {mobile()?.pairingCode || "—"}
                  </Text>
                </View>
                <V2Button
                  testID="settings-mobile-rotate-btn"
                  variant="secondary"
                  size="xs"
                  disabled={mobileBusy()}
                  onPress={() => void handleRotatePairing()}
                >
                  {settingsT("mobileRotateBtn")}
                </V2Button>
              </View>
              <If when={Boolean(mobile()?.pairingUrl || mobile()?.gatewayOrigin)}>
                <Text
                  testID="settings-mobile-pairing-url"
                  style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}
                >
                  {mobile()?.pairingUrl || mobile()?.gatewayOrigin || ""}
                </Text>
              </If>
            </View>

            {/* Paired Devices List */}
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
                {settingsT("mobileDevicesLabel")}
              </Text>
              <If when={devices().length === 0}>
                <Text testID="settings-mobile-devices-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
                  {settingsT("mobileDevicesEmpty")}
                </Text>
              </If>
              <Each of={devices()} key={(d) => d.id}>
                {(dev, idx) => (
                  <View
                    testID={`settings-mobile-device-${dev().id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      paddingVertical: 8,
                      borderTopWidth: idx() === 0 ? 0 : 1,
                      borderTopColor: palette().border,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                          {dev().name}
                        </Text>
                        <StatusChip tone={dev().online ? "ok" : "idle"}>
                          {dev().online ? settingsT("mobileDeviceOnline") : settingsT("mobileDeviceOffline")}
                        </StatusChip>
                      </View>
                      <If when={dev().lastSeenAt !== undefined}>
                        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                          {String(dev().lastSeenAt)}
                        </Text>
                      </If>
                    </View>
                    <V2Button
                      testID={`settings-mobile-revoke-${dev().id}`}
                      variant="ghost"
                      size="xs"
                      disabled={mobileBusy()}
                      onPress={() => void handleRevokeDevice(dev().id)}
                    >
                      {settingsT("mobileRevokeBtn")}
                    </V2Button>
                  </View>
                )}
              </Each>
            </View>
          </View>
        </If>
      </View>

      {/* 2. Knowledge Base WebDAV Two-Way Sync */}
      <View
        testID="settings-webdav-card"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 16,
          gap: 12,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("sectionWebdav")}
            </Text>
            <If when={props.webdavPasswordSet}>
              <MetaTag tone="accent">{isZh() ? "凭证已加密保存" : "Credentials saved"}</MetaTag>
            </If>
          </View>
          <Switch
            testID="settings-webdav-switch"
            checked={enabledDraft()}
            onCheckedChange={(v) => {
              enabledDraft.set(v);
              webdavSaved.set(false);
              webdavError.set(null);
            }}
            accessibilityLabel={settingsT("webdavEnabledLabel")}
          />
        </View>

        <View style={{ gap: 8 }}>
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("webdavUrlLabel")}
            </Text>
            <Input
              testID="settings-webdav-url-input"
              value={urlDraft()}
              placeholder={settingsT("webdavUrlPlaceholder")}
              onChange={(e) => {
                urlDraft.set(e.value);
                webdavSaved.set(false);
                webdavError.set(null);
              }}
              style={fieldStyle({ density: "compact", tone: "surface" })}
            />
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 160, gap: 4 }}>
              <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
                {settingsT("webdavUserLabel")}
              </Text>
              <Input
                testID="settings-webdav-username-input"
                value={usernameDraft()}
                placeholder={settingsT("webdavUserPlaceholder")}
                onChange={(e) => {
                  usernameDraft.set(e.value);
                  webdavSaved.set(false);
                }}
                style={fieldStyle({ density: "compact", tone: "surface" })}
              />
            </View>
            <View style={{ flex: 1, minWidth: 160, gap: 4 }}>
              <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
                {settingsT("webdavPassLabel")}
              </Text>
              <Input
                testID="settings-webdav-password-input"
                value={passwordDraft()}
                masked={true}
                autoComplete="off"
                autoCorrect={false}
                placeholder={
                  props.webdavPasswordSet
                    ? settingsT("webdavPassSavedPlaceholder")
                    : settingsT("webdavPassPlaceholder")
                }
                onChange={(e) => {
                  passwordDraft.set(e.value);
                  webdavSaved.set(false);
                }}
                style={fieldStyle({ density: "compact", tone: "surface" })}
              />
            </View>
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <V2Button
            testID="settings-webdav-save-btn"
            variant="primary"
            size="sm"
            disabled={webdavBusy()}
            onPress={() => void handleSaveWebdav()}
          >
            {settingsT("webdavSaveButton")}
          </V2Button>
          <V2Button
            testID="settings-webdav-test-btn"
            variant="secondary"
            size="sm"
            disabled={webdavBusy()}
            onPress={() => void handleTestWebdav()}
          >
            {settingsT("webdavTestButton")}
          </V2Button>
          <V2Button
            testID="settings-webdav-sync-btn"
            variant="secondary"
            size="sm"
            disabled={webdavBusy()}
            onPress={() => void handleSyncWebdavNow()}
          >
            {settingsT("webdavSyncNowButton")}
          </V2Button>
        </View>

        <If when={webdavError() !== null}>
          <InlineBanner
            testID="settings-webdav-error-banner"
            tone="err"
            title={webdavError()!}
          />
        </If>

        <If when={webdavSaved()}>
          <InlineBanner
            testID="settings-webdav-saved-banner"
            tone="ok"
            title={settingsT("webdavSavedNotice")}
          />
        </If>

        <If when={webdavSyncNotice() !== null}>
          <InlineBanner
            testID="settings-webdav-sync-banner"
            tone={webdavSyncNotice()!.tone}
            title={webdavSyncNotice()!.text}
          />
        </If>
      </View>
    </View>
  );
}
