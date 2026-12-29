import { Scroll, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  fieldStyle,
  InlineCount,
  inputFocusStyle,
  SlidingTabBar,
  UiIcon,
  V2Button,
  type UiIconName,
} from "../../primitives";
import { focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { SettingsDomainId } from "./helpers";
import { iaT } from "./strings-ia";
import { settingsT } from "./strings";

/** Shared geometry of the settings pane (rail flush left, content fills the rest). */
export const SETTINGS_LAYOUT = {
  railWidth: 220,
  railPad: SPACE.lg,
  contentPadX: 28,
  contentPadTop: SPACE.xl,
  sectionGap: SPACE.lg,
  formMaxWidth: 1040,
} as const;

export interface SettingsNavItem {
  readonly id: SettingsDomainId;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: UiIconName;
  readonly badge?: number;
}

/**
 * The six settings domains in rail order, with live counts where they help. Skills & extensions and
 * ACP & MCP live in the sidebar's 资源库 (Resources) page.
 */
export function buildSettingsNavItems(counts: { readonly enabledModels: number }): SettingsNavItem[] {
  return [
    { id: "appearance", label: iaT("navAppearance"), shortLabel: iaT("navAppearanceShort"), icon: "sliders" },
    { id: "models", label: iaT("navModels"), shortLabel: iaT("navModelsShort"), icon: "bot", badge: counts.enabledModels },
    { id: "usage", label: iaT("navUsage"), shortLabel: iaT("navUsageShort"), icon: "clock" },
    { id: "sync", label: iaT("navSync"), shortLabel: iaT("navSyncShort"), icon: "globe" },
    { id: "harness", label: iaT("navCustomize"), shortLabel: iaT("navCustomizeShort"), icon: "layers" },
    { id: "about", label: iaT("navAbout"), shortLabel: iaT("navAboutShort"), icon: "file-text" },
  ];
}

export function SettingsSearchField(props: {
  query: string;
  onChange: (next: string) => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Input
        testID="settings-search-input"
        value={props.query}
        placeholder={settingsT("searchPlaceholder")}
        onChange={(e) => props.onChange(e.value)}
        focusVisibleStyle={inputFocusStyle()}
        style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
      />
      <If when={Boolean(props.query.trim())}>
        <V2Button
          testID="settings-search-clear"
          variant="ghost"
          size="xs"
          onPress={() => props.onChange("")}
        >
          {settingsT("searchClear")}
        </V2Button>
      </If>
    </View>
  );
}

export function SettingsWideNavRail(props: {
  items: readonly SettingsNavItem[];
  currentDomain: SettingsDomainId;
  searchQuery: string;
  onSearchChange: (next: string) => void;
  onSelectDomain: (id: SettingsDomainId) => void;
}) {
  return (
    <View
      testID="settings-left-nav"
      accessibilityLabel={settingsT("tabsAria")}
      style={{
        width: SETTINGS_LAYOUT.railWidth,
        flexShrink: 0,
        alignSelf: "stretch",
        borderRightWidth: 1,
        borderRightColor: palette().border,
        paddingHorizontal: SETTINGS_LAYOUT.railPad,
        paddingTop: SETTINGS_LAYOUT.contentPadTop,
        paddingBottom: SETTINGS_LAYOUT.railPad,
        gap: 12,
      }}
    >
      <SettingsSearchField query={props.searchQuery} onChange={props.onSearchChange} />

      <View style={{ gap: 2 }}>
        <Each of={props.items} key={(item) => item.id}>
          {(item) => {
            const active = () => props.currentDomain === item().id;
            return (
              <Button
                testID={`settings-nav-${item().id}`}
                selected={active()}
                onPress={() => props.onSelectDomain(item().id)}
                focusVisibleStyle={focusRingStyle()}
                hoverStyle={active() ? undefined : { backgroundColor: palette().surfaceHover }}
                activeStyle={{ backgroundColor: palette().surfaceSubtle }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: SPACE.sm,
                  paddingHorizontal: SPACE.mdOptical,
                  paddingVertical: SPACE.sm,
                  borderRadius: RADIUS.control,
                  backgroundColor: active() ? palette().surfaceHover : "transparent",
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
                  <UiIcon
                    name={item().icon}
                    size={14}
                    color={active() ? palette().ink : palette().inkMuted}
                    strokeWidth={1.7}
                  />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: active() ? "600" : "400",
                      color: active() ? palette().ink : palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item().label}
                  </Text>
                </View>
                <If when={item().badge !== undefined}>
                  <InlineCount
                    testID={`settings-nav-badge-${item().id}`}
                    count={item().badge!}
                    size="dense"
                    tone={active() ? "default" : "muted"}
                  />
                </If>
              </Button>
            );
          }}
        </Each>
      </View>
    </View>
  );
}

export function SettingsCompactNav(props: {
  items: readonly SettingsNavItem[];
  currentDomain: SettingsDomainId;
  searchQuery: string;
  onSearchChange: (next: string) => void;
  onSelectDomain: (id: SettingsDomainId) => void;
}) {
  return (
    <View style={{ gap: SPACE.md }}>
      <Scroll
        testID="settings-compact-nav-scroll"
        horizontal={true}
        scrollbar={false}
        style={{ width: "100%" }}
        contentStyle={{ flexDirection: "row", alignItems: "center", paddingRight: SPACE.md }}
      >
        <SlidingTabBar<SettingsDomainId>
          testID="settings-compact-nav"
          ariaLabel={settingsT("tabsAria")}
          size="sm"
          value={props.currentDomain}
          onChange={props.onSelectDomain}
          tabs={props.items.map((item) => ({
            id: item.id,
            label: item.shortLabel,
            icon: item.icon,
            testID: `settings-nav-${item.id}`,
          }))}
        />
      </Scroll>
      <SettingsSearchField query={props.searchQuery} onChange={props.onSearchChange} />
    </View>
  );
}
