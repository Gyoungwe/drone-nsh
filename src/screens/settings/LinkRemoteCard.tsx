import { Clipboard, signal, Text, View } from "nsh";
import type { DroneClient, MobileAccessMode, MobileLinkStatus } from "../../client";
import { language } from "../../i18n";
import { CopyActionButton, InlineBanner, LabelTooltip, Segmented, StatusChip, Switch, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { SettingsSectionCard, settingsInsetStyle } from "./SettingsSectionCard";
import { settingsT } from "./strings";
import { iaT } from "./strings-ia";

export interface LinkRemoteCardProps {
  readonly client: DroneClient;
  readonly mobileLink: MobileLinkStatus | null;
  readonly onMobileLinkChange: (next: MobileLinkStatus) => void;
  readonly onOpenMobilePreview?: () => void;
}

type MobileAction = "prefs" | "rotate" | "revoke";

const UNAVAILABLE: Record<MobileAction, readonly [string, string]> = {
  prefs: ["当前后台暂不支持修改手机互联设置。", "Updating Mobile Link preferences is unavailable."],
  rotate: ["当前后台暂不支持刷新配对码。", "Rotating pairing code is unavailable."],
  revoke: ["当前后台暂不支持移除设备。", "Revoking paired devices is unavailable."],
};

/** 互联: remote phone access (switch, access mode, pairing code, paired devices) in one card. */
export function LinkRemoteCard(props: LinkRemoteCardProps) {
  const isZh = () => language() === "zh";
  const mobileBusy = signal(false);
  const mobileNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const runMobile = async (
    action: MobileAction,
    call: (() => Promise<MobileLinkStatus>) | null,
    failZh: string,
    failEn: string,
  ) => {
    if (!call) {
      const [zh, en] = UNAVAILABLE[action];
      mobileNotice.set({ tone: "err", text: isZh() ? zh : en });
      return;
    }
    mobileBusy.set(true);
    mobileNotice.set(null);
    try {
      props.onMobileLinkChange(await call());
    } catch (err) {
      mobileNotice.set({ tone: "err", text: extractErrorMessage(err, failZh, failEn) });
    } finally {
      mobileBusy.set(false);
    }
  };

  const settings = () => props.client.settings;
  const handleToggleMobile = (enabled: boolean) => {
    const set = settings().setMobileLinkPrefs;
    return runMobile("prefs", set ? () => set({ enabled }) : null, "更新手机互联开关失败", "Failed to update Mobile Link state");
  };
  const handleMobileAccessMode = (accessMode: MobileAccessMode) => {
    const set = settings().setMobileLinkPrefs;
    return runMobile("prefs", set ? () => set({ accessMode }) : null, "切换访问模式失败", "Failed to switch access mode");
  };
  const handleRotatePairing = () => {
    const rotate = settings().rotateMobilePairing;
    return runMobile("rotate", rotate ? () => rotate() : null, "刷新配对码失败", "Failed to rotate pairing code");
  };
  const handleRevokeDevice = (deviceId: string) => {
    const revoke = settings().revokeMobileDevice;
    return runMobile("revoke", revoke ? () => revoke(deviceId) : null, "移除设备失败", "Failed to revoke device");
  };

  const mobile = () => props.mobileLink;
  const devices = () => mobile()?.devices ?? [];

  return (
    <SettingsSectionCard testID="settings-mobile-link-card" title={iaT("linkGroup")} subtitle={iaT("linkGroupHint")}>
      <View style={{ gap: 12 }}>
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
            <View testID="settings-mobile-pairing-block" style={settingsInsetStyle()}>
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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <If when={Boolean(mobile()?.pairingCode)}>
                    <CopyActionButton
                      testID="settings-mobile-copy-code-btn"
                      variant="secondary"
                      size="xs"
                      resetKey={mobile()?.pairingCode ?? ""}
                      label={isZh() ? "复制配对码" : "Copy Code"}
                      copiedLabel={isZh() ? "已复制" : "Copied"}
                      accessibilityLabel={isZh() ? "复制配对码" : "Copy pairing code"}
                      onCopy={async () => {
                        const code = mobile()?.pairingCode;
                        if (!code) return false;
                        const res = await Clipboard.writeText(code);
                        return res === "written" || res === undefined;
                      }}
                    />
                  </If>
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
              </View>
              <If when={Boolean(mobile()?.pairingUrl || mobile()?.gatewayOrigin)}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <Text
                    testID="settings-mobile-pairing-url"
                    style={{ flex: 1, minWidth: 0, fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}
                  >
                    {mobile()?.pairingUrl || mobile()?.gatewayOrigin || ""}
                  </Text>
                  <CopyActionButton
                    testID="settings-mobile-copy-url-btn"
                    variant="ghost"
                    size="xs"
                    iconOnly
                    resetKey={mobile()?.pairingUrl || mobile()?.gatewayOrigin || ""}
                    accessibilityLabel={isZh() ? "复制配对链接" : "Copy pairing link"}
                    copiedAccessibilityLabel={isZh() ? "已复制" : "Copied"}
                    tooltip={<LabelTooltip label={isZh() ? "复制配对链接" : "Copy pairing link"} />}
                    onCopy={async () => {
                      const url = mobile()?.pairingUrl || mobile()?.gatewayOrigin;
                      if (!url) return false;
                      const res = await Clipboard.writeText(url);
                      return res === "written" || res === undefined;
                    }}
                  />
                </View>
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
    </SettingsSectionCard>
  );
}
