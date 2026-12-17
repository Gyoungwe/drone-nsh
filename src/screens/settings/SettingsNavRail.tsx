import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { fieldStyle, UnderlineTabs, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import type { SettingsDomainId } from "./helpers";
import { harnessT } from "./harness-strings";
import { settingsT } from "./strings";

/** Shared geometry of the settings pane (rail flush left, content fills the rest). */
export const SETTINGS_LAYOUT = {
  railWidth: 220,
  railPad: 14,
  contentPadX: 28,
  contentPadTop: 20,
  sectionGap: 14,
  formMaxWidth: 1040,
} as const;

export interface SettingsNavItem {
  readonly id: SettingsDomainId;
  readonly label: string;
  readonly shortLabel: string;
  readonly badge?: number;
}

/** The seven settings domains in rail order, with live counts where they help. */
export function buildSettingsNavItems(counts: {
  readonly enabledModels: number;
  readonly skills: number;
  readonly integrations: number;
}): SettingsNavItem[] {
  return [
    { id: "models", label: settingsT("navModels"), shortLabel: settingsT("navModelsShort"), badge: counts.enabledModels },
    { id: "skills", label: settingsT("navSkills"), shortLabel: settingsT("navSkillsShort"), badge: counts.skills },
    {
      id: "integrations",
      label: settingsT("navIntegrations"),
      shortLabel: settingsT("navIntegrationsShort"),
      badge: counts.integrations,
    },
    { id: "usage", label: settingsT("navUsage"), shortLabel: settingsT("navUsageShort") },
    { id: "fastbrain", label: settingsT("navGeneral"), shortLabel: settingsT("navGeneralShort") },
    { id: "harness", label: harnessT("navLabel"), shortLabel: harnessT("navShortLabel") },
    { id: "sync", label: settingsT("navSync"), shortLabel: settingsT("navSyncShort") },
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
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: RADIUS.control,
                  backgroundColor: active() ? palette().surfaceHover : "transparent",
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: active() ? "600" : "400",
                    color: active() ? palette().ink : palette().inkMuted,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {item().label}
                </Text>
                <If when={item().badge !== undefined}>
                  <Text
                    testID={`settings-nav-badge-${item().id}`}
                    style={{
                      fontSize: 11,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      color: active() ? palette().ink : palette().inkSubtle,
                    }}
                  >
                    {String(item().badge)}
                  </Text>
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
    <View style={{ gap: 12 }}>
      <UnderlineTabs<SettingsDomainId>
        testID="settings-compact-nav"
        ariaLabel={settingsT("tabsAria")}
        value={props.currentDomain}
        onChange={props.onSelectDomain}
        tabs={props.items.map((item) => ({
          id: item.id,
          label: item.shortLabel,
          testID: `settings-nav-${item.id}`,
        }))}
      />
      <SettingsSearchField query={props.searchQuery} onChange={props.onSearchChange} />
    </View>
  );
}
