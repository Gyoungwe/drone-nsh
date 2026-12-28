import { Text, View } from "nsh";
import { useGlobalUpdates } from "../../app/use-global-updates";
import { language } from "../../i18n";
import { LabelTooltip, PressableRow, UiIcon } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatVersionTag, resolveTargetClientVersion } from "../settings/update-summary-model";
import { isValidForwardUpdate, resolveRunningFloorVersion } from "../settings/update-helpers";
import { RAIL_BUTTON_SIZE } from "./ShellMotion";

export interface SidebarUpdatePillProps {
  readonly variant: "rail" | "row";
}

export function SidebarUpdatePill(props: SidebarUpdatePillProps) {
  const updates = useGlobalUpdates();
  const isZh = () => language() === "zh";
  const isRail = () => props.variant === "rail";

  const visible = () => {
    const st = updates.stage();
    if (updates.isSkipped()) return false;
    return st === "ready" || st === "cold-update-available" || st === "available";
  };

  const versionTag = () => {
    const snap = updates.snapshot();
    const check = updates.checkResult();
    const st = updates.stage();
    const isRolling = (snap?.channel ?? check?.channel) === "rolling";
    const runningVer = resolveRunningFloorVersion(snap?.runningVersion, snap?.shellVersion, snap?.currentVersion ?? check?.currentVersion);
    const runningSeq = snap?.runningSeq ?? 0;
    const raw =
      st === "cold-update-available"
        ? (resolveTargetClientVersion(check) ?? check?.latestVersion ?? null)
        : st === "ready"
          ? (snap?.stagedVersion ?? check?.latestVersion ?? null)
          : (check?.latestVersion ?? snap?.stagedVersion ?? null);
    const seq = st === "cold-update-available" ? 0 : (snap?.stagedSeq ?? check?.latestSeq ?? 0);
    if (!raw || !isValidForwardUpdate(runningVer, runningSeq, raw, seq, isRolling)) return "";
    return formatVersionTag(raw);
  };

  const label = () => {
    const st = updates.stage();
    if (st === "ready") return isZh() ? "重启以更新" : "Restart to Update";
    return isZh() ? "有新版本" : "Update Available";
  };

  const tooltipLabel = () => {
    const ver = versionTag();
    return ver ? `${label()} · ${ver}` : label();
  };

  return (
    <If when={visible()}>
      <PressableRow
        testID={`sidebar-update-pill-${props.variant}`}
        accessibilityLabel={tooltipLabel()}
        tooltip={isRail() ? <LabelTooltip label={tooltipLabel()} /> : undefined}
        onPress={updates.openModal}
        style={{
          width: isRail() ? RAIL_BUTTON_SIZE : "100%",
          height: isRail() ? RAIL_BUTTON_SIZE : 32,
          paddingHorizontal: isRail() ? 0 : 10,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: isRail() ? "center" : "space-between",
          gap: isRail() ? 0 : 8,
          borderRadius: RADIUS.control,
          backgroundColor: palette().infoSurface,
          borderWidth: 1,
          borderColor: palette().borderStrong,
          position: "relative",
        }}
        activeStyle={{ transform: [{ scale: 0.975 }] }}
      >
        <If when={isRail()}>
          <UiIcon
            testID="sidebar-update-pill-icon"
            name={updates.stage() === "ready" ? "refresh-cw" : "download"}
            size={15}
            color={palette().accent}
            strokeWidth={1.7}
          />
          <View
            testID="sidebar-update-pill-dot-rail"
            style={{
              position: "absolute",
              top: 6,
              right: 6,
              width: 6,
              height: 6,
              borderRadius: RADIUS.pill,
              backgroundColor: palette().primary,
            }}
          />
        </If>
        <If when={!isRail()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1, minWidth: 0 }}>
            <View
              testID="sidebar-update-pill-dot-row"
              style={{
                width: 6,
                height: 6,
                borderRadius: RADIUS.pill,
                backgroundColor: palette().primary,
                flexShrink: 0,
              }}
            />
            <Text
              testID="sidebar-update-pill-label"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
                flexShrink: 1,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {label()}
            </Text>
          </View>
          <If when={Boolean(versionTag())}>
            <Text
              testID="sidebar-update-pill-version"
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontFamily: "monospace",
                color: palette().inkMuted,
                flexShrink: 0,
              }}
            >
              {versionTag()}
            </Text>
          </If>
        </If>
      </PressableRow>
    </If>
  );
}
