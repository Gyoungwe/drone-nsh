import { safeArea, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t, type I18nKey } from "../../i18n";
import { palette, TYPOGRAPHY } from "../../theme";
import type { ShellRoute } from "./SidebarPane";
import { shellStr } from "./strings";

export interface MobileTabBarProps {
  /** Active top-level route. */
  route: ShellRoute;
  /** Switch route. */
  onRouteChange: (route: ShellRoute) => void;
  testID?: string;
}

const COMPACT_TABS: readonly {
  id: ShellRoute;
  i18nKey: I18nKey;
}[] = [
  { id: "home", i18nKey: "nav.home" },
  { id: "projects", i18nKey: "nav.projects" },
  { id: "knowledge", i18nKey: "nav.knowledge" },
  { id: "literature", i18nKey: "nav.literature" },
  { id: "squadron", i18nKey: "nav.squadron" },
];

/**
 * Compact / mobile bottom navigation bar.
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
                  numberOfLines: 1,
                }}
              >
                {t(tab().i18nKey)}
              </Text>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}
