import { Text, View } from "nsh";
import { Input, Tab, Tabs, Toggle } from "nsh/base";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { formatBadgeCount, inputFocusStyle, UiIcon, V2Button } from "../../primitives";
import {
  accentSoft,
  editorialTitleStyle,
  focusRingStyle,
  palette,
  RADIUS,
  TYPOGRAPHY,
} from "../../theme";
import type { ResourceLibraryTab } from "./ResourceLibraryScreen";
import { PAGE_HEADER_METRICS } from "./ShelfListHeader";

export interface ResourceShelfTabSpec {
  readonly id: ResourceLibraryTab;
  readonly label: string;
  readonly count: number;
  readonly testID: string;
}

export interface ResourceLibraryHeaderProps {
  readonly activeTab: ResourceLibraryTab;
  readonly tabs: readonly ResourceShelfTabSpec[];
  readonly searchQuery: string;
  readonly onlyActive: boolean;
  readonly onlyActiveLabel: string;
  readonly refreshingAcp: boolean;
  readonly narrow: boolean;
  readonly onSelectTab: (next: ResourceLibraryTab) => void;
  readonly onSearchChange: (next: string) => void;
  readonly onToggleOnlyActive: () => void;
  readonly onPrimaryAction: () => void;
}

/**
 * Single-row editorial header for 资源库 (Plan A):
 * left = serif title + 4 compact shelf tabs with accent counts;
 * right = inline search + 「仅看启用 / 仅看已装」 toggle + single primary CTA.
 */
export function ResourceLibraryHeader(props: ResourceLibraryHeaderProps) {
  const zh = () => language() === "zh";

  const searchPlaceholder = () => {
    switch (props.activeTab) {
      case "skill":
        return zh() ? "过滤技能、仓库或简介…" : "Filter skills, repos…";
      case "mcp":
        return zh() ? "过滤 MCP、地址或命令…" : "Filter MCP, URLs…";
      case "extensions":
        return zh() ? "过滤扩展名称或路径…" : "Filter extensions…";
      case "acp":
        return zh() ? "过滤代理名称或路径…" : "Filter ACP agents…";
    }
  };

  const ctaSpec = () => {
    switch (props.activeTab) {
      case "skill":
        return { label: zh() ? "+ 发现技能" : "+ Discover", testID: "settings-skills-discover-btn", busy: false };
      case "mcp":
        return { label: zh() ? "+ 添加 MCP" : "+ Add MCP", testID: "settings-mcp-add-btn", busy: false };
      case "extensions":
        return { label: zh() ? "+ 安装拓展" : "+ Install", testID: "settings-local-ext-pick-btn", busy: false };
      case "acp":
        return {
          label: props.refreshingAcp ? (zh() ? "扫描中…" : "Scanning…") : (zh() ? "↻ 扫描本机" : "↻ Scan"),
          testID: "resources-acp-refresh-btn",
          busy: props.refreshingAcp,
        };
    }
  };

  const searchTestID = () => {
    switch (props.activeTab) {
      case "skill":
        return "resources-skill-search";
      case "mcp":
        return "resources-mcp-search";
      case "extensions":
        return "resources-extensions-search";
      case "acp":
        return "resources-acp-search";
    }
  };

  return (
    <View
      testID="resources-header"
      style={{
        minHeight: PAGE_HEADER_METRICS.resourceBarMinHeight,
        paddingHorizontal: props.narrow ? PAGE_HEADER_METRICS.resourceBarPadXNarrow : PAGE_HEADER_METRICS.resourceBarPadXWide,
        paddingVertical: PAGE_HEADER_METRICS.resourceBarPadY,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        columnGap: 14,
        rowGap: 8,
        backgroundColor: palette().stageCard,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 14, rowGap: 6, minWidth: 0 }}>
        <Text
          testID="resources-header-title"
          style={{
            ...editorialTitleStyle("lg"),
            lineHeight: PAGE_HEADER_METRICS.titleLineHeight,
            color: palette().ink,
          }}
        >
          {zh() ? "资源库" : "Resources"}
        </Text>

        <Tabs
          orientation="horizontal"
          accessibilityLabel={zh() ? "资源库分栏" : "Resource shelves"}
          testID="resources-tabs"
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 2,
          }}
          indicatorStyle={{ height: 0, backgroundColor: "transparent" }}
        >
          <Each of={props.tabs} key={(t) => t.id}>
            {(tab) => {
              const active = () => props.activeTab === tab().id;
              return (
                <Tab
                  testID={tab().testID}
                  selected={active()}
                  onPress={() => props.onSelectTab(tab().id)}
                  focusVisibleStyle={focusRingStyle({ offset: 1 })}
                  hoverStyle={active() ? undefined : { backgroundColor: palette().paperTint }}
                  style={{
                    height: 30,
                    paddingHorizontal: 9,
                    borderRadius: RADIUS.control,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    backgroundColor: active() ? palette().surfaceHover : "transparent",
                    ...motionTransition("colors", "micro"),
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: active() ? "600" : "500",
                      color: active() ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {tab().label}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      color: active() ? palette().accent : palette().inkSubtle,
                      fontWeight: active() ? "600" : "400",
                    }}
                  >
                    {formatBadgeCount(tab().count).display}
                  </Text>
                </Tab>
              );
            }}
          </Each>
        </Tabs>
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          minWidth: 0,
        }}
      >
        <View style={{ position: "relative", justifyContent: "center" }}>
          <View style={{ position: "absolute", left: 9, zIndex: 1, pointerEvents: "none" }}>
            <UiIcon name="search" size={13} color={palette().inkSubtle} />
          </View>
          <Input
            testID={searchTestID()}
            value={props.searchQuery}
            placeholder={searchPlaceholder()}
            onChange={(e) => props.onSearchChange(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={{
              width: props.narrow ? 156 : 192,
              height: 30,
              paddingLeft: 28,
              paddingRight: 10,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().paperTint,
              color: palette().ink,
              fontSize: TYPOGRAPHY.fontSize.xs,
            }}
          />
        </View>

        <Toggle
          testID="resources-filter-only-active"
          pressed={props.onlyActive}
          onChange={() => props.onToggleOnlyActive()}
          focusVisibleStyle={focusRingStyle({ offset: 1 })}
          hoverStyle={props.onlyActive ? undefined : { backgroundColor: palette().paperTint }}
          style={{
            height: 30,
            paddingHorizontal: 10,
            borderRadius: RADIUS.control,
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            backgroundColor: props.onlyActive ? accentSoft() : "transparent",
            ...motionTransition("colors", "micro"),
          }}
        >
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: props.onlyActive ? "600" : "500",
              color: props.onlyActive ? palette().accent : palette().inkMuted,
            }}
          >
            {props.onlyActiveLabel}
          </Text>
        </Toggle>

        <V2Button
          testID={ctaSpec().testID}
          variant="primary"
          size="xs"
          height={30}
          busy={ctaSpec().busy}
          disabled={ctaSpec().busy}
          onPress={props.onPrimaryAction}
        >
          {ctaSpec().label}
        </V2Button>
      </View>
    </View>
  );
}
