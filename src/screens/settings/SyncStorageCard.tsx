import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, Switch, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette } from "../../theme";
import { extractErrorMessage, validateWebdavUrl } from "./helpers";
import { SettingsSectionCard } from "./SettingsSectionCard";
import { settingsT } from "./strings";
import { iaT } from "./strings-ia";

export interface WebdavPatch {
  url: string;
  username: string;
  passwordSet: boolean;
  enabled: boolean;
}

export interface SyncStorageCardProps {
  readonly client: DroneClient;
  readonly webdavUrl: string;
  readonly webdavUsername: string;
  readonly webdavPasswordSet: boolean;
  readonly webdavEnabled: boolean;
  readonly onWebdavChange: (patch: WebdavPatch) => void;
}

/** 同步: knowledge folder WebDAV two-way sync (endpoint, credentials, save / test / sync now). */
export function SyncStorageCard(props: SyncStorageCardProps) {
  const isZh = () => language() === "zh";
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

  return (
    <SettingsSectionCard testID="settings-webdav-card" title={iaT("syncGroup")} subtitle={iaT("syncGroupHint")}>
      <View style={{ gap: 12 }}>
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
            <Input focusVisibleStyle={inputFocusStyle()}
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
              <Input focusVisibleStyle={inputFocusStyle()}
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
              <Input focusVisibleStyle={inputFocusStyle()}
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
    </SettingsSectionCard>
  );
}
