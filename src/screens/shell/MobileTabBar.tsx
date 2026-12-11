import { safeArea, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "../../i18n";
import { palette, TYPOGRAPHY } from "../../theme";
import type { ShellRoute } from "./SidebarPane";
import { shellStr } from "./strings";

export interface MobileTabBarProps {
  /** Active top-level route. */
  route: ShellRoute;
  /** Switch route. */
  onRouteChange: (route: ShellRoute) => void;
  /** Open Ops drawer (5th tab in compact bottom bar). */
  onOpenOpsDrawer?: () => void;
  testID?: string;
}

const COMPACT_TABS: readonly {
  id: ShellRoute;
  i18nKey: "nav.home" | "nav.conversation" | "nav.knowledge" | "nav.literature";
}[] = [
  { id: "home", i18nKey: "nav.home" },
  { id: "conversation", i18nKey: "nav.conversation" },
  { id: "knowledge", i18nKey: "nav.knowledge" },
  { id: "literature", i18nKey: "nav.literature" },
];

/**
 * Compact / mobile bottom navigation bar (4 routes + Ops).
 * Every touch target strictly enforces `minHeight >= 44pt` (`TYPOGRAPHY.touchMinHeight`).
 */
export function MobileTabBar(props: MobileTabBarProps) {
  return (
    <View
      testID={props.testID ?? "mobile-tab-bar"}
      accessibilityLabel={shellStr("mobile.navLabel")}
      style={{
        flexDirection: "row",
        alignItems: "stretch",
        backgroundColor: palette().surface,
        borderTopWidth: 1,
        borderTopColor: palette().border,
        paddingBottom: Math.max(4, safeArea().bottom),
      }}
    >
      <Each of={COMPACT_TABS} key={(tab) => tab.id}>
        {(tab) => {
          const isSelected = () => props.route === tab().id;
          return (
            <Button
              testID={`mobile-tab-${tab().id}`}
              selected={isSelected()}
              accessibilityLabel={t(tab().i18nKey)}
              onPress={() => props.onRouteChange(tab().id)}
              style={{
                flex: 1,
                minHeight: TYPOGRAPHY.touchMinHeight,
                alignItems: "center",
                justifyContent: "center",
                borderTopWidth: 2,
                borderTopColor: isSelected() ? palette().ink : "transparent",
                paddingHorizontal: 4,
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: isSelected() ? "600" : "400",
                  color: isSelected() ? palette().ink : palette().inkMuted,
                }}
              >
                {t(tab().i18nKey)}
              </Text>
            </Button>
          );
        }}
      </Each>

      <Button
        testID="mobile-tab-ops"
        accessibilityLabel={shellStr("sidebar.ops")}
        onPress={() => props.onOpenOpsDrawer?.()}
        style={{
          flex: 1,
          minHeight: TYPOGRAPHY.touchMinHeight,
          alignItems: "center",
          justifyContent: "center",
          borderTopWidth: 2,
          borderTopColor: "transparent",
          paddingHorizontal: 4,
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "500",
            color: palette().inkMuted,
          }}
        >
          {shellStr("sidebar.ops")}
        </Text>
      </Button>
    </View>
  );
}
