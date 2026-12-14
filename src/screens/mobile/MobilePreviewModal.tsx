import { Scroll, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { IPHONE_16_PRO } from "./constants";
import { MobileAppShell, type MobileAppShellProps } from "./MobileAppShell";

export interface MobilePreviewModalProps extends Omit<MobileAppShellProps, "inPreviewFrame" | "testID"> {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly testID?: string;
}

/**
 * Centered desktop live interactive preview modal framed at exact iPhone 16 Pro
 * logical dimensions (393 × 852 pt) with Dynamic Island (59pt top safe area),
 * Home Indicator (34pt bottom safe area), and live `<MobileAppShell>` inside.
 * Automatically scrolls when desktop viewport height < 920pt so the bottom tab bar
 * is never clipped.
 */
export function MobilePreviewModal(props: MobilePreviewModalProps) {
  const isZh = () => language() === "zh";
  const needsScroll = () => windowSize().height < IPHONE_16_PRO.height + 96;

  const renderDeviceBezel = () => (
    <View style={{ alignItems: "center", gap: 10 }}>
      {/* Top Preview Chrome Header */}
      <View
        style={{
          width: IPHONE_16_PRO.width + 20,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text
            testID="mobile-preview-device-label"
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().surface,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${IPHONE_16_PRO.label} pt`}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: "#D4D4D0" }}>
            {isZh() ? "实时交互预览" : "Live Interactive"}
          </Text>
        </View>
        <V2Button
          testID="mobile-preview-close"
          variant="secondary"
          size="xs"
          accessibilityLabel={isZh() ? "关闭手机端预览" : "Close mobile preview"}
          onPress={props.onClose}
        >
          {isZh() ? "关闭 ✕" : "Close ✕"}
        </V2Button>
      </View>

      {/* Outer Titanium-style Bezel */}
      <View
        style={{
          padding: 10,
          borderRadius: 48,
          backgroundColor: "#141414",
          borderWidth: 2,
          borderColor: "#3A3A38",
        }}
      >
        {/* Exact 393 × 852 pt iPhone 16 Pro Logical Viewport */}
        <View
          testID="mobile-preview-device-frame"
          style={{
            width: IPHONE_16_PRO.width,
            height: IPHONE_16_PRO.height,
            borderRadius: 38,
            backgroundColor: palette().canvas,
            overflow: "hidden",
            flexDirection: "column",
          }}
        >
          {/* Top Safe Area (59pt) with Status Bar + Dynamic Island */}
          <View
            testID="mobile-preview-status-bar"
            style={{
              height: IPHONE_16_PRO.topSafeArea,
              backgroundColor: palette().surface,
              paddingHorizontal: 22,
              paddingTop: 12,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text
              style={{
                fontSize: 13,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              9:41
            </Text>
            <View
              testID="mobile-preview-dynamic-island"
              style={{
                width: 120,
                height: 32,
                borderRadius: RADIUS.pill,
                backgroundColor: "#0A0A0A",
              }}
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              5G 100%
            </Text>
          </View>

          {/* Live Mobile App Shell */}
          <View style={{ flex: 1, minHeight: 0 }}>
            <MobileAppShell
              testID="mobile-preview-app-shell"
              client={props.client}
              sessions={props.sessions}
              projects={props.projects}
              activeSessionId={props.activeSessionId}
              activeCwd={props.activeCwd}
              models={props.models}
              selectedModelId={props.selectedModelId}
              memoryProposals={props.memoryProposals}
              knowledgeProposals={props.knowledgeProposals}
              onSelectSession={props.onSelectSession}
              onNewSession={props.onNewSession}
              onNewSessionInProject={props.onNewSessionInProject}
              onSelectModel={props.onSelectModel}
              onResolveMemoryProposal={props.onResolveMemoryProposal}
              onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
              displayCwd={props.displayCwd}
              initialTab={props.initialTab}
              inPreviewFrame={true}
            />
          </View>

          {/* Bottom Home Indicator Safe Area (34pt) */}
          <View
            testID="mobile-preview-home-indicator"
            style={{
              height: IPHONE_16_PRO.bottomSafeArea,
              backgroundColor: palette().surface,
              alignItems: "center",
              justifyContent: "flex-end",
              paddingBottom: 8,
            }}
          >
            <View
              style={{
                width: 134,
                height: 5,
                borderRadius: RADIUS.pill,
                backgroundColor: palette().ink,
              }}
            />
          </View>
        </View>
      </View>
    </View>
  );

  return (
    <Dialog
      open={props.open}
      role="dialog"
      accessibilityLabel={IPHONE_16_PRO.label}
      closeOnBackdropPress={true}
      closeOnEscape={true}
      animation="fade"
      testID={props.testID ?? "mobile-preview-modal"}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      backdropStyle={{
        backgroundColor: "rgba(10, 10, 10, 0.72)",
      }}
      style={{
        width: "100%",
        height: "100%",
        maxWidth: "100%",
        maxHeight: "100%",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "transparent",
        paddingVertical: 16,
        paddingHorizontal: 16,
      }}
    >
      <If when={needsScroll()}>
        <Scroll
          testID="mobile-preview-scroll"
          style={{ width: "100%", maxHeight: "100%" }}
          contentStyle={{ alignItems: "center", paddingVertical: 12 }}
        >
          {renderDeviceBezel()}
        </Scroll>
      </If>
      <If when={!needsScroll()}>{renderDeviceBezel()}</If>
    </Dialog>
  );
}
