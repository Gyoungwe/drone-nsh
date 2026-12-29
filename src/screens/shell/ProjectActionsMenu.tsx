import { effect, keymap, signal, Text, View, type ViewRef } from "nsh";
import { Button, Popover } from "nsh/base";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { popupEnd, popupStart } from "../../motion/popup";
import { LabelTooltip, UiIcon } from "../../primitives";
import {
  menuHintStyle,
  menuItemHoverStyle,
  menuItemStyle,
  menuLabelStyle,
  menuPopupStyle,
  menuSeparatorStyle,
} from "../../primitives/menu-style";
import { focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { ProjectSortMode, SidebarProjectPrefs } from "./sidebar-projects";
import { shellStr } from "./strings";

/** Batch-update `collapsedCwds` for the given visible group keys, leaving all other keys intact. */
export function setGroupsCollapsed(
  prefs: SidebarProjectPrefs,
  keys: readonly string[],
  collapsed: boolean,
): SidebarProjectPrefs {
  const next = new Set(prefs.collapsedCwds);
  for (const key of keys) {
    if (collapsed) next.add(key);
    else next.delete(key);
  }
  return { ...prefs, collapsedCwds: [...next] };
}

const SORT_MODES = ["recent", "name", "count", "manual"] as const;
const MENU_ACTIONS = ["new", ...SORT_MODES, "expand", "collapse"] as const;
export type ProjectMenuAction = (typeof MENU_ACTIONS)[number];

export function projectActionLabel(action: ProjectMenuAction): string {
  const zh = language() === "zh";
  switch (action) {
    case "new":
      return shellStr("sidebar.project.newProject");
    case "recent":
      return zh ? "最近活跃" : "Recent activity";
    case "name":
      return zh ? "按名称" : "Name";
    case "count":
      return zh ? "按会话数" : "Session count";
    case "manual":
      return zh ? "手动排序" : "Manual";
    case "expand":
      return zh ? "展开全部项目" : "Expand all projects";
    case "collapse":
      return zh ? "折叠全部项目" : "Collapse all projects";
  }
}

export interface ProjectActionsMenuProps {
  readonly sort: ProjectSortMode;
  readonly setSort: (mode: ProjectSortMode) => void;
  readonly onNewProject: () => void;
  readonly disabled: boolean;
  readonly onCollapse: (collapsed: boolean) => void;
}

const MENU_POPUP_WIDTH = 216;

export function ProjectActionsMenu(props: ProjectActionsMenuProps) {
  const open = signal(false);
  const activeIndex = signal(0);
  const triggerLabel = () => {
    const zh = language() === "zh";
    return `${zh ? "项目菜单" : "Project menu"} · ${shellStr("sidebar.project.sortLabel")}${zh ? "：" : ": "}${projectActionLabel(props.sort)}`;
  };

  let triggerRef: ViewRef | undefined;
  const rowRefs: (ViewRef | undefined)[] = [];

  const enabledCount = () => MENU_ACTIONS.length - (props.disabled ? 2 : 0);

  const focusRow = (idx: number) => {
    const count = enabledCount();
    if (count <= 0) return;
    const target = ((idx % count) + count) % count;
    activeIndex.set(target);
    rowRefs[target]?.focus();
  };

  const closeMenu = (restoreFocus: boolean) => {
    open.set(false);
    if (restoreFocus) triggerRef?.focus();
  };

  const handleOpenChange = (event: { open: boolean; reason: string }) => {
    if (event.open) {
      activeIndex.set(0);
      open.set(true);
      return;
    }
    const outside = event.reason === "pressOutside" || event.reason === "backdropPress";
    closeMenu(!outside);
  };

  const selectAction = (action: ProjectMenuAction) => {
    if (action === "new") {
      closeMenu(false);
      props.onNewProject();
      return;
    }
    closeMenu(true);
    if (action === "expand" || action === "collapse") {
      props.onCollapse(action === "collapse");
    } else {
      props.setSort(action);
    }
  };

  effect(() => {
    if (!open()) return;
    return keymap.bind(
      {
        down: () => focusRow(activeIndex() + 1),
        up: () => focusRow(activeIndex() - 1),
        home: () => focusRow(0),
        end: () => focusRow(enabledCount() - 1),
        enter: () => {
          const idx = activeIndex();
          const count = enabledCount();
          if (idx >= 0 && idx < count) selectAction(MENU_ACTIONS[idx]!);
        },
        escape: () => closeMenu(true),
      },
      { when: "always", overFocused: true, repeat: true },
    );
  });

  return (
    <Popover
      open={open()}
      onOpenChange={handleOpenChange}
      onOpen={() => focusRow(0)}
      placement="bottom"
      align="end"
      offset={6}
      margin={8}
      popupStartingStyle={popupStart(-4)}
      popupEndingStyle={popupEnd()}
      popupStyle={{ ...menuPopupStyle(), width: MENU_POPUP_WIDTH }}
      trigger={
        <Button
          ref={(node) => { triggerRef = node; }}
          testID="sidebar-project-sort"
          accessibilityLabel={triggerLabel()}
          tooltip={<LabelTooltip label={triggerLabel()} />}
          hasPopup
          expanded={open()}
          style={{
            width: 26,
            height: 26,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: RADIUS.control,
            backgroundColor: open() ? palette().surfaceHover : "transparent",
            ...motionTransition("colors, transform", "micro"),
          }}
          hoverStyle={menuItemHoverStyle()}
          activeStyle={{ backgroundColor: palette().surfaceHover, transform: [{ scale: 0.97 }] }}
          focusVisibleStyle={focusRingStyle()}
        >
          <UiIcon
            name="sliders"
            size={14}
            strokeWidth={1.6}
            color={open() ? palette().accent : palette().inkMuted}
          />
        </Button>
      }
    >
      <View
        testID="sidebar-project-actions"
        role="menu"
        accessibilityLabel={language() === "zh" ? "项目与会话菜单" : "Projects and sessions menu"}
      >
        <Each of={MENU_ACTIONS} key="index">
          {(item, index) => {
            const isBulk = () => item() === "expand" || item() === "collapse";
            const isSort = () => item() !== "new" && !isBulk();
            const isDisabled = () => isBulk() && props.disabled;
            const checked = () => isSort() && props.sort === item();
            const highlighted = () => !isDisabled() && activeIndex() === index();
            return (
              <View onMouseEnter={() => { if (!isDisabled()) activeIndex.set(index()); }}>
                <If when={item() === "recent" || item() === "expand"}>
                  <View style={menuSeparatorStyle()} />
                </If>
                <If when={item() === "recent"}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      fontWeight: "600",
                      color: palette().inkSubtle,
                      paddingHorizontal: SPACE.mdOptical,
                      paddingTop: SPACE.xs,
                      paddingBottom: SPACE.xxs,
                    }}
                  >
                    {language() === "zh" ? "排序方式" : "Sort by"}
                  </Text>
                </If>
                <Button
                  ref={(node) => { rowRefs[index()] = node; }}
                  testID={`sidebar-project-action-${item()}`}
                  role={isSort() ? "menuitemradio" : "menuitem"}
                  accessibilityLabel={projectActionLabel(item())}
                  accessibilityState={isSort() ? { checked: checked(), selected: checked() } : undefined}
                  selected={checked()}
                  disabled={isDisabled()}
                  onPress={() => selectAction(item())}
                  style={{
                    ...menuItemStyle(isDisabled()),
                    gap: SPACE.smOptical,
                    ...(highlighted() ? menuItemHoverStyle() : {}),
                  }}
                  hoverStyle={menuItemHoverStyle()}
                  focusStyle={menuItemHoverStyle()}
                >
                  <If when={item() === "new"}>
                    <UiIcon name="plus" size={14} strokeWidth={1.6} color={palette().inkMuted} />
                  </If>
                  <Text style={{ ...menuLabelStyle(), flexGrow: 1 }}>
                    {projectActionLabel(item())}
                  </Text>
                  <If when={item() === "manual"}>
                    <Text style={menuHintStyle()}>
                      {language() === "zh" ? "支持拖拽调整" : "Drag to reorder"}
                    </Text>
                  </If>
                  <If when={checked()}>
                    <UiIcon
                      testID={`sidebar-project-check-${item()}`}
                      name="check"
                      size={14}
                      strokeWidth={1.8}
                      color={palette().accent}
                    />
                  </If>
                </Button>
              </View>
            );
          }}
        </Each>
      </View>
    </Popover>
  );
}
