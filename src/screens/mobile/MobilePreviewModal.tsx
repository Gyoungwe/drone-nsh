import { Scroll, Text, View, windowSize } from "nsh";
import { language } from "../../i18n";
import { EditorialModal } from "../../primitives";
import { DEVICE_PREVIEW_TOKENS, palette, RADIUS, TYPOGRAPHY } from "../../theme";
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
  const scrollHeight = () => Math.max(360, Math.min(windowSize().height - 140, IPHONE_16_PRO.height + 28));

  const renderDeviceBezel = () => (
    <View style={{ alignItems: "center", gap: 10 }}>
      {/* Outer Titanium-style Bezel */}
      <View
        style={{
          padding: 10,
          borderRadius: DEVICE_PREVIEW_TOKENS.outerRadius,
          backgroundColor: DEVICE_PREVIEW_TOKENS.bezelBg,
          borderWidth: 2,
          borderColor: DEVICE_PREVIEW_TOKENS.bezelBorder,
        }}
      >
        {/* Exact 393 × 852 pt iPhone 16 Pro Logical Viewport */}
        <View
          testID="mobile-preview-device-frame"
          style={{
            width: IPHONE_16_PRO.width,
            height: IPHONE_16_PRO.height,
            borderRadius: DEVICE_PREVIEW_TOKENS.screenRadius,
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
                backgroundColor: DEVICE_PREVIEW_TOKENS.islandBg,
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
    <EditorialModal
      open={props.open}
      size="md"
      title={`${IPHONE_16_PRO.label} pt`}
      subtitle={isZh() ? "实时交互预览" : "Live Interactive"}
      onClose={props.onClose}
      closeTestID="mobile-preview-close"
      testID={props.testID ?? "mobile-preview-modal"}
    >
      <Scroll
        testID="mobile-preview-scroll"
        style={{ width: "100%", maxHeight: scrollHeight() }}
        contentStyle={{ alignItems: "center", paddingVertical: 4 }}
      >
        {renderDeviceBezel()}
      </Scroll>
    </EditorialModal>
  );
}
