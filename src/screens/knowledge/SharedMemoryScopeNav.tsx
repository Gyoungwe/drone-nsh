import { Scroll, Text, View } from "nsh";
import type { ProjectSpace } from "../../client";
import { language } from "../../i18n";
import {
  CountBadge,
  NarrowSwitcherBar,
  narrowSwitcherItemStyle,
  PressableRow,
  selectableRowStyle,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export type MemoryScopeTarget =
  | { kind: "global" }
  | { kind: "project"; project: ProjectSpace };

export interface SharedMemoryScopeNavProps {
  readonly isWide: boolean;
  readonly projects: readonly ProjectSpace[];
  readonly selectedScope: MemoryScopeTarget;
  readonly scopeMenuOpen: boolean;
  readonly onScopeMenuOpenChange: (open: boolean) => void;
  readonly onSelectScope: (next: MemoryScopeTarget) => void;
  readonly activeScopeShortLabel: string;
  readonly scopedCount: number;
  readonly globalCount: number;
  readonly projectCount: (cwd: string) => number;
  readonly adding: boolean;
  readonly onToggleAdding: () => void;
  readonly onOpenGroom?: () => void;
}

/**
 * Responsive scope selector for SharedMemoryPane:
 * - Narrow (< 720px): compact single-row dropdown switcher + groom/add actions.
 * - Wide (>= 720px): 236px left scope sidebar aligned with Projects & KnowledgeTree.
 */
export function SharedMemoryScopeNav(props: SharedMemoryScopeNavProps) {
  const isZh = () => language() === "zh";

  if (!props.isWide) {
    return (
      <NarrowSwitcherBar
        testID="memory-narrow-switcher"
        triggerTestID="memory-scope-switcher-trigger"
        menuTestID="memory-scope-switcher-menu"
        label={props.activeScopeShortLabel}
        count={props.scopedCount}
        open={props.scopeMenuOpen}
        onOpenChange={props.onScopeMenuOpenChange}
        trailingAction={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={Boolean(props.onOpenGroom)}>
              <V2Button
                testID="memory-groom-open-btn"
                variant="secondary"
                size="xs"
                onPress={() => {
                  props.onScopeMenuOpenChange(false);
                  props.onOpenGroom?.();
                }}
              >
                {isZh() ? "园艺预览" : "Groom"}
              </V2Button>
            </If>
            <V2Button
              testID="memory-add-btn"
              variant="primary"
              size="xs"
              onPress={() => {
                props.onScopeMenuOpenChange(false);
                props.onToggleAdding();
              }}
            >
              {props.adding
                ? isZh() ? "收起新增" : "Close"
                : isZh() ? "+ 新增记忆" : "+ Add Memory"}
            </V2Button>
          </View>
        }
      >
        <PressableRow
          testID="memory-scope-global"
          selected={props.selectedScope.kind === "global"}
          onPress={() => props.onSelectScope({ kind: "global" })}
          style={narrowSwitcherItemStyle(props.selectedScope.kind === "global")}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
            <If when={props.selectedScope.kind === "global"}>
              <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
            </If>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "全局共享记忆" : "Global Memory"}
            </Text>
          </View>
          <CountBadge count={props.globalCount} />
        </PressableRow>

        <Each of={props.projects} key={(p) => p.id}>
          {(proj) => {
            const isSelected = () =>
              props.selectedScope.kind === "project" && props.selectedScope.project.id === proj().id;
            return (
              <PressableRow
                testID={`memory-scope-project-${proj().id}`}
                selected={isSelected()}
                onPress={() => props.onSelectScope({ kind: "project", project: proj() })}
                style={narrowSwitcherItemStyle(isSelected())}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                  <If when={isSelected()}>
                    <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                  </If>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: isSelected() ? "600" : "400",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {proj().name}
                  </Text>
                </View>
                <CountBadge count={props.projectCount(proj().cwd)} />
              </PressableRow>
            );
          }}
        </Each>
      </NarrowSwitcherBar>
    );
  }

  return (
    <View
      testID="memory-scope-sidebar"
      style={{
        width: 236,
        flexShrink: 0,
        backgroundColor: palette().surface,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 10,
        gap: 8,
      }}
    >
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
        {isZh() ? "全局记忆" : "Global Memory"}
      </Text>

      <PressableRow
        testID="memory-scope-global"
        selected={props.selectedScope.kind === "global"}
        onPress={() => props.onSelectScope({ kind: "global" })}
        style={{
          ...selectableRowStyle({ selected: props.selectedScope.kind === "global" }),
          alignItems: "stretch",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "全局共享记忆" : "Global Memory"}
          </Text>
          <CountBadge count={props.globalCount} />
        </View>
        <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
          {isZh() ? "适用于所有项目" : "All projects"}
        </Text>
      </PressableRow>

      <View
        style={{
          paddingTop: 8,
          borderTopWidth: 1,
          borderTopColor: palette().border,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
          {isZh() ? "项目共享记忆" : "Project Memories"}
        </Text>
        <CountBadge count={props.projects.length} />
      </View>

      <Scroll style={{ flex: 1 }} contentStyle={{ gap: 4 }}>
        <Each of={props.projects} key={(p) => p.id}>
          {(proj) => {
            const isSelected = () =>
              props.selectedScope.kind === "project" && props.selectedScope.project.id === proj().id;
            return (
              <PressableRow
                testID={`memory-scope-project-${proj().id}`}
                selected={isSelected()}
                onPress={() => props.onSelectScope({ kind: "project", project: proj() })}
                style={{
                  ...selectableRowStyle({ selected: isSelected() }),
                  alignItems: "stretch",
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: isSelected() ? "600" : "500",
                      color: palette().ink,
                      flex: 1,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {proj().name}
                  </Text>
                  <CountBadge count={props.projectCount(proj().cwd)} />
                </View>
                <Text
                  style={{
                    fontSize: 10,
                    fontFamily: "monospace",
                    color: palette().inkSubtle,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {proj().cwd}
                </Text>
              </PressableRow>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}
