import { Text, View } from "nsh";
import { UiIcon, V2Button } from "../primitives";
import { copy } from "../screens/settings/plugins/strings-plugins";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import type { SidecarExportNotice } from "./sidecar-dataset-export";

export interface SidecarDatasetExportBannerProps {
  readonly notice: SidecarExportNotice;
  readonly onOpenFile: () => void;
  readonly onDismiss: () => void;
}

/**
 * Quiet Monochrome feedback banner for real disk `.xlsx` / `.csv` exports (`<= 120L`).
 * Uses soft low-saturation semantic fill with a hairline neutral border for success/warn states.
 */
export function SidecarDatasetExportBanner(props: SidecarDatasetExportBannerProps) {
  const tone = () => props.notice.tone;
  const accentColor = () =>
    tone() === "err" ? palette().destructive : tone() === "warn" ? palette().warn : palette().ok;
  const surfaceColor = () =>
    tone() === "err"
      ? palette().destructiveSurface
      : tone() === "warn"
        ? palette().warnSurface
        : palette().okSurface;
  const hairlineColor = () => (tone() === "err" ? palette().destructive : palette().border);

  return (
    <View style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm }}>
      <View
        testID="sidecar-export-notice"
        role={tone() === "err" ? "alert" : undefined}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.sm,
          borderRadius: RADIUS.overlay,
          borderWidth: 1,
          borderColor: hairlineColor(),
          backgroundColor: surfaceColor(),
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon
              name={tone() === "ok" ? "check-circle" : "alert-triangle"}
              size={13}
              color={accentColor()}
            />
            <Text
              testID="sidecar-export-title"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: accentColor(),
              }}
            >
              {props.notice.title}
            </Text>
            <If when={Boolean(props.notice.displayPath)}>
              <Text
                testID="sidecar-export-path"
                style={{
                  flexShrink: 1,
                  minWidth: 0,
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontFamily: EDITORIAL_MONO_FONT,
                  color: palette().ink,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {props.notice.displayPath ?? ""}
              </Text>
            </If>
          </View>
          <If when={Boolean(props.notice.truncationNote)}>
            <Text
              testID="sidecar-export-truncation-note"
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().warn }}
            >
              {props.notice.truncationNote ?? ""}
            </Text>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
          <If when={Boolean(props.notice.canOpen && props.notice.savedPath)}>
            <V2Button size="xs" variant="secondary" testID="sidecar-export-open-btn" onPress={props.onOpenFile}>
              {copy("sidecarExportOpenFile")}
            </V2Button>
          </If>
          <V2Button size="xs" variant="ghost" onPress={props.onDismiss}>
            {copy("sidecarDismiss")}
          </V2Button>
        </View>
      </View>
    </View>
  );
}
