import { platform, signal, Text, View } from "nsh";
import { titleBar as desktopTitleBar } from "nsh/desktop";
import type { DroneClient } from "../client";
import { language } from "../i18n";
import { UiIcon, V2Button } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { palette, SPACE, TYPOGRAPHY } from "../theme";
import { uiOverridesStore, type UiSafeModeReasonExtended } from "./ui-overrides-store";

export interface SafeModeBannerProps {
  readonly client: DroneClient;
  readonly activeProjectCwd?: string;
  readonly testID?: string;
}

function safeModeReasonCopy(reason: UiSafeModeReasonExtended, zh: boolean): string {
  switch (reason) {
    case "boot_crash_guard":
      return zh
        ? "检测到连续 2 次在 10 秒启动健康心跳前异常退出，已自动跳过全部自定义外观与布局。"
        : "Detected 2 consecutive exits before the 10s boot heartbeat. All UI customizations are bypassed.";
    case "shift_key":
      return zh
        ? "启动时按住了 Shift 键，已进入安全模式并暂时屏蔽全部自定义外观、布局与快捷卡。"
        : "Shift key held at startup. All custom themes, layouts, and shortcut cards are bypassed.";
    case "env_var":
    case "cli_flag":
      return zh
        ? "已以安全模式参数启动，当前完全屏蔽自定义主题、布局与首页快捷卡。"
        : "Launched with safe-mode flag. Custom theme, layout, and home shortcut overrides are bypassed.";
    default:
      return zh
        ? "当前处于安全模式，已临时停用工作台自定义覆写。"
        : "Safe Mode is active; workbench customizations are temporarily disabled.";
  }
}

/**
 * Quiet warm-amber top hairline bar shown exclusively in Safe Mode (or tamper fail-closed).
 * Offers one-click rollback to the latest stable snapshot and normal startup recovery.
 */
function safeMacTrafficLightPadding(): number {
  if (platform?.os !== "macos") return SPACE.lg;
  try {
    const left = desktopTitleBar().left;
    if (Number.isFinite(left) && left > 0) return Math.max(80, Math.ceil(left / 4) * 4);
  } catch { /* fallback in headless tests */ }
  return 80;
}

export function SafeModeBanner(props: SafeModeBannerProps) {
  const busy = signal(false);
  const zh = () => language() === "zh";
  const isSafeMode = () => uiOverridesStore.safeMode();
  const isTampered = () => !isSafeMode() && uiOverridesStore.snapshot()?.status === "tampered";
  const latestHistory = () => uiOverridesStore.snapshot()?.history?.[0] ?? null;

  const handleRollback = async () => {
    if (busy()) return;
    busy.set(true);
    try {
      const target = latestHistory();
      const restored = target
        ? await uiOverridesStore.rollback(props.client, target.scope, target.id, props.activeProjectCwd)
        : await uiOverridesStore.reset(props.client, "global", props.activeProjectCwd);
      if (!restored) {
        droneToast.push({
          title: zh() ? "恢复配置失败，请重试" : "Failed to restore configuration",
          description: uiOverridesStore.error() ?? undefined,
          tone: "error",
        });
        return;
      }
      await uiOverridesStore.exitSafeMode(props.client, props.activeProjectCwd);
      const stillSafe = uiOverridesStore.safeMode();
      droneToast.push({
        title: target
          ? (zh() ? "已回滚到上一稳定版本" : "Rolled back to last stable snapshot")
          : (zh() ? "已恢复官方默认工作台配置" : "Restored default workbench settings"),
        description: stillSafe
          ? (zh() ? "请重新启动 Drone（不按住 Shift 或 --safe-mode）以退出安全模式。" : "Relaunch Drone without Shift or --safe-mode to exit Safe Mode.")
          : undefined,
        tone: "success",
      });
    } finally {
      busy.set(false);
    }
  };

  const handleResumeNormal = async () => {
    if (busy()) return;
    busy.set(true);
    try {
      await uiOverridesStore.exitSafeMode(props.client, props.activeProjectCwd);
      if (uiOverridesStore.safeMode()) {
        droneToast.push({
          title: zh() ? "已重置崩溃计数，需重启退出安全模式" : "Boot counter cleared; relaunch to exit Safe Mode",
          description: zh()
            ? "当前进程以安全模式参数或 Shift 键启动，请重新打开 Drone 恢复自定义。"
            : "This process was launched with Shift or --safe-mode. Relaunch Drone normally to resume.",
          tone: "info",
        });
      } else {
        droneToast.push({
          title: zh() ? "已恢复正常启动模式" : "Normal startup mode restored",
          tone: "info",
        });
      }
    } finally {
      busy.set(false);
    }
  };

  return (
    <View>
      <If when={isSafeMode() || isTampered()}>
        <View
          testID={props.testID ?? "safe-mode-banner"}
          accessibilityLiveRegion="polite"
          style={{
            width: "100%",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: SPACE.sm,
            paddingLeft: safeMacTrafficLightPadding(),
            paddingRight: SPACE.lg,
            paddingVertical: SPACE.sm,
            minHeight: 40,
            backgroundColor: palette().warnSurface,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <View style={{ flex: 1, minWidth: 240, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <UiIcon name="alert-triangle" size={14} color={palette().warn} strokeWidth={1.8} />
            <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
              <Text
                testID="safe-mode-banner-title"
                style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}
              >
                {isTampered()
                  ? (zh() ? "检测到工作台配置签名异常，已自动退回默认界面" : "Workbench config seal mismatch; reverted to defaults")
                  : (zh() ? "安全模式 · 已屏蔽自定义外观与布局" : "Safe Mode · Customizations paused")}
              </Text>
              <Text
                testID="safe-mode-banner-detail"
                style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}
              >
                {isTampered()
                  ? (uiOverridesStore.snapshot()?.tamperReason ?? (zh() ? "文件校验未通过，可一键恢复默认或回滚历史快照。" : "Integrity verification failed. Reset or roll back a verified snapshot."))
                  : safeModeReasonCopy(uiOverridesStore.safeModeReason(), zh())}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
            <V2Button
              testID="safe-mode-rollback-btn"
              variant="secondary"
              size="xs"
              disabled={busy()}
              onPress={() => void handleRollback()}
            >
              {latestHistory()
                ? (zh() ? "一键回滚上一稳定版本" : "Rollback Last Stable")
                : (zh() ? "恢复官方默认" : "Restore Defaults")}
            </V2Button>
            <If when={isSafeMode()}>
              <V2Button
                testID="safe-mode-resume-btn"
                variant="ghost"
                size="xs"
                disabled={busy()}
                onPress={() => void handleResumeNormal()}
              >
                {zh() ? "恢复正常启动" : "Resume Normal"}
              </V2Button>
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}
