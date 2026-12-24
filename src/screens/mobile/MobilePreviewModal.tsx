import { effect, signal, Text, View, windowSize } from "nsh";
import type { SessionSummary } from "../../client";
import { language } from "../../i18n";
import { EditorialModal } from "../../primitives";
import { devicePreviewTokens, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { IPHONE_16_PRO } from "./constants";
import { MobileAppShell, type MobileAppShellProps } from "./MobileAppShell";

export interface MobilePreviewModalProps
  extends Omit<MobileAppShellProps, "inPreviewFrame" | "testID" | "onSelectSession" | "onNewSession" | "onNewSessionInProject"> {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Optional legacy callbacks; intentionally unused so simulator navigation never hijacks desktop state. */
  readonly onSelectSession?: (sessionId: string) => void;
  readonly onNewSession?: () => Promise<SessionSummary | string | null | undefined> | void;
  readonly onNewSessionInProject?: (cwd: string) => Promise<SessionSummary | string | null | undefined> | void;
  readonly testID?: string;
}

/**
 * Centered desktop live interactive preview modal framed at iPhone 16 Pro
 * logical dimensions (393 × 852 pt) with Dynamic Island (59pt top safe area),
 * Home Indicator (34pt bottom safe area), and live `<MobileAppShell>` inside.
 *
 * State isolation: maintains local `previewSessionId` and `previewCwd` signals
 * initialized from desktop on modal open (`false -> true`) so switching or creating
 * sessions inside the simulator never mutates desktop's active session or route.
 * Eliminates outer `<Scroll>` double-nesting so `MobileChatView`'s inner stream
 * gets a real bounded height and scrolls smoothly.
 */
export function MobilePreviewModal(props: MobilePreviewModalProps) {
  const isZh = () => language() === "zh";
  const preview = () => devicePreviewTokens(palette());
  const previewSessionId = signal<string | null>(props.activeSessionId);
  const previewCwd = signal<string>(props.activeCwd);
  const localSessions = signal<readonly SessionSummary[]>([]);
  let wasOpen = false;
  let userPicked = false;
  let openEpoch = 0;

  effect(() => {
    const isOpen = props.open;
    if (isOpen && !wasOpen) {
      openEpoch += 1;
      userPicked = false;
      previewSessionId.set(props.activeSessionId);
      previewCwd.set(props.activeCwd);
    } else if (!isOpen && wasOpen) {
      openEpoch += 1;
    } else if (isOpen && !userPicked && previewSessionId() === null && props.activeSessionId !== null) {
      previewSessionId.set(props.activeSessionId);
      previewCwd.set(props.activeCwd);
    }
    wasOpen = isOpen;
  });

  const mergedSessions = (): readonly SessionSummary[] => {
    const extras = localSessions();
    if (extras.length === 0) return props.sessions;
    const propIds = new Set(props.sessions.map((s) => s.id));
    const localOnly = extras.filter((s) => !propIds.has(s.id));
    return localOnly.length > 0 ? [...localOnly, ...props.sessions] : props.sessions;
  };

  const handlePreviewSelectSession = (sid: string) => {
    userPicked = true;
    previewSessionId.set(sid);
    const found = mergedSessions().find((s) => s.id === sid);
    if (found) previewCwd.set(found.cwd);
  };

  const handlePreviewNewSession = async (cwd?: string) => {
    const epoch = openEpoch;
    userPicked = true;
    const targetCwd = cwd ?? previewCwd();
    try {
      const created = await props.client.sessions.create({ cwd: targetCwd });
      if (epoch !== openEpoch) return created;
      localSessions.update((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      previewSessionId.set(created.id);
      previewCwd.set(created.cwd);
      try {
        const refreshed = await props.client.sessions.list();
        if (epoch !== openEpoch) return created;
        const propIds = new Set(props.sessions.map((s) => s.id));
        const refreshedOnly = refreshed.filter((s) => !propIds.has(s.id));
        if (refreshedOnly.length > 0) {
          localSessions.set(refreshedOnly);
        }
      } catch {
        // Keep optimistic local session entry
      }
      return created;
    } catch {
      return null;
    }
  };

  const fitsFullPhone = () => windowSize().height >= 960;
  const deviceHeight = () =>
    fitsFullPhone()
      ? IPHONE_16_PRO.height
      : Math.max(480, Math.min(IPHONE_16_PRO.height, Math.floor(windowSize().height * 0.92) - 116));

  return (
    <EditorialModal
      open={props.open}
      size="md"
      maxHeight={fitsFullPhone() ? "98%" : "94%"}
      title={`${IPHONE_16_PRO.label} pt`}
      subtitle={isZh() ? "实时交互预览" : "Live Interactive"}
      onClose={props.onClose}
      closeTestID="mobile-preview-close"
      testID={props.testID ?? "mobile-preview-modal"}
    >
      <View
        testID="mobile-preview-viewport"
        style={{ flex: 1, minHeight: 0, width: "100%", alignItems: "center", justifyContent: "center" }}
      >
        {/* Outer Titanium-style Bezel */}
        <View
          style={{
            padding: 8,
            borderRadius: preview().outerRadius,
            backgroundColor: preview().bezelBg,
            borderWidth: 2,
            borderColor: preview().bezelBorder,
          }}
        >
          {/* Bounded iPhone 16 Pro Logical Viewport */}
          <View
            testID="mobile-preview-device-frame"
            style={{
              width: IPHONE_16_PRO.width,
              height: deviceHeight(),
              borderRadius: preview().screenRadius,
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
                flexShrink: 0,
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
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
                  backgroundColor: preview().islandBg,
                }}
              />
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().ink,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                5G 100%
              </Text>
            </View>

            {/* Live Mobile App Shell (isolated session state) */}
            <View style={{ flex: 1, minHeight: 0 }}>
              <MobileAppShell
                testID="mobile-preview-app-shell"
                client={props.client}
                sessions={mergedSessions()}
                projects={props.projects}
                activeSessionId={previewSessionId()}
                activeCwd={previewCwd()}
                models={props.models}
                selectedModelId={props.selectedModelId}
                memoryProposals={props.memoryProposals}
                knowledgeProposals={props.knowledgeProposals}
                onSelectSession={handlePreviewSelectSession}
                onNewSession={() => handlePreviewNewSession()}
                onNewSessionInProject={(cwd) => handlePreviewNewSession(cwd)}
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
                flexShrink: 0,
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
    </EditorialModal>
  );
}
