import { popupStart, popupEnd } from "../motion/popup";
import { Text, View, type JSX } from "nsh";
import { ContextMenu as BaseContextMenu, MenuItem, MenuSeparator } from "nsh/base";
import { copyArtifactPathWithToast } from "../app/artifact-path-resolver";
import { language } from "../i18n";
import { openLocalAttachment } from "../screens/conversation/files";
import { scaledFontSize } from "../theme";
import { menuItemHoverStyle, menuItemStyle, menuLabelStyle, menuPopupStyle, menuSeparatorStyle } from "./menu-style";

export type EntityKind = "file" | "note" | "paper" | "script" | "job" | "session";

export interface EntityContextTarget {
  readonly kind: EntityKind;
  readonly id: string;
  readonly label: string;
  readonly path?: string;
  readonly workspaceCwd?: string;
}

export interface EntityContextExtraItem {
  readonly id: string;
  readonly label: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

export interface EntityContextActions {
  /** Insert @ citation into the active conversation composer. */
  readonly onCiteToConversation?: (target: EntityContextTarget) => void;
  /** Open the entity in a coplanar right split panel. */
  readonly onOpenRightSplit?: (target: EntityContextTarget) => void;
  /** Open the entity in the bottom dock panel. */
  readonly onOpenBottomDock?: (target: EntityContextTarget) => void;
  /** Distill or save the entity into the Knowledge vault. */
  readonly onSaveToKnowledge?: (target: EntityContextTarget) => void;
  /** Send logs, script, or diagnostics to the Analysis Assistant for troubleshooting. */
  readonly onSendToAnalysisBot?: (target: EntityContextTarget) => void;
  /** Custom copy-path handler (defaults to copying workspace-relative path + toast when `target.path` exists). */
  readonly onCopyPath?: (target: EntityContextTarget) => void;
  /** Optional custom handler for copying the absolute path. */
  readonly onCopyAbsolutePath?: (target: EntityContextTarget) => void;
  /** Optional custom handler for opening the entity in the OS default application. */
  readonly onOpenInSystemApp?: (target: EntityContextTarget) => void;
  /** Active workspace root used to compute workspace-relative display paths. */
  readonly workspaceCwd?: string;
  /** Additional module-specific context actions appended as a trailing group. */
  readonly extraItems?: readonly EntityContextExtraItem[];
}

export interface EntityContextMenuItem {
  readonly id: string;
  readonly label: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

export function buildEntityContextMenuGroups(
  target: EntityContextTarget,
  actions: EntityContextActions,
  zh = language() === "zh",
): EntityContextMenuItem[][] {
  const primary: EntityContextMenuItem[] = [];
  if (actions.onCiteToConversation) {
    primary.push({
      id: "entity:cite",
      label: zh ? "引用到当前对话" : "Cite in Conversation",
      onSelect: () => actions.onCiteToConversation?.(target),
    });
  }
  if (actions.onOpenRightSplit) {
    primary.push({
      id: "entity:right-split",
      label: zh ? "在右侧分屏打开" : "Open in Right Split",
      onSelect: () => actions.onOpenRightSplit?.(target),
    });
  }
  if (actions.onOpenBottomDock) {
    primary.push({
      id: "entity:bottom-dock",
      label: zh ? "在底部打开" : "Open in Bottom Panel",
      onSelect: () => actions.onOpenBottomDock?.(target),
    });
  }

  const workflow: EntityContextMenuItem[] = [];
  if (actions.onSaveToKnowledge) {
    workflow.push({
      id: "entity:save-knowledge",
      label: zh ? "沉淀入知识库" : "Save to Knowledge",
      onSelect: () => actions.onSaveToKnowledge?.(target),
    });
  }
  if (actions.onSendToAnalysisBot) {
    workflow.push({
      id: "entity:analysis-bot",
      label: zh ? "发给分析助手排错" : "Send to Analysis Assistant",
      onSelect: () => actions.onSendToAnalysisBot?.(target),
    });
  }

  const utility: EntityContextMenuItem[] = [];
  const cwd = target.workspaceCwd ?? actions.workspaceCwd;
  if (actions.onCopyPath || target.path) {
    utility.push({
      id: "entity:copy-path",
      label: zh ? "复制相对路径" : "Copy Relative Path",
      onSelect: () => {
        if (actions.onCopyPath) {
          actions.onCopyPath(target);
          return;
        }
        if (target.path) {
          copyArtifactPathWithToast(target.path, "relative", cwd, zh);
        }
      },
    });
  }
  if (actions.onCopyAbsolutePath || (!actions.onCopyPath && Boolean(target.path))) {
    utility.push({
      id: "entity:copy-abs-path",
      label: zh ? "复制绝对路径" : "Copy Absolute Path",
      onSelect: () => {
        if (actions.onCopyAbsolutePath) {
          actions.onCopyAbsolutePath(target);
          return;
        }
        if (target.path) {
          copyArtifactPathWithToast(target.path, "absolute", cwd, zh);
        }
      },
    });
  }
  if (actions.onOpenInSystemApp || (!actions.onCopyPath && Boolean(target.path))) {
    utility.push({
      id: "entity:open-system",
      label: zh ? "用系统默认应用打开" : "Open in System App",
      onSelect: () => {
        if (actions.onOpenInSystemApp) {
          actions.onOpenInSystemApp(target);
          return;
        }
        if (target.path) {
          void openLocalAttachment(target.path, { activeCwd: cwd });
        }
      },
    });
  }
  if (actions.extraItems && actions.extraItems.length > 0) {
    for (const item of actions.extraItems) {
      utility.push({
        id: item.id,
        label: item.label,
        danger: item.danger,
        disabled: item.disabled,
        onSelect: item.onSelect,
      });
    }
  }

  return [primary, workflow, utility].filter((g) => g.length > 0);
}

export interface EntityContextMenuProps {
  readonly target: EntityContextTarget;
  readonly actions: EntityContextActions;
  readonly trigger: JSX.Element;
  readonly disabled?: boolean;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly testID?: string;
}

/**
 * Unified cross-module native `ContextMenu` wrapper for files, notes, papers, scripts, jobs, and sessions.
 * Shares `menu-style.ts` with every other drawn menu (Warm Alabaster / Soft Light Glass).
 */
export function EntityContextMenu(props: EntityContextMenuProps) {
  const groups = () => buildEntityContextMenuGroups(props.target, props.actions);

  return (
    <BaseContextMenu
      testID={props.testID ?? `entity-ctx-${props.target.kind}-${props.target.id}`}
      open={props.open}
      disabled={props.disabled || groups().length === 0}
      trigger={props.trigger}
      onOpenChange={(e) => props.onOpenChange?.(e.open)}
      popupStartingStyle={popupStart()}
      popupEndingStyle={popupEnd()}
      popupStyle={menuPopupStyle()}
    >
      <Each of={groups()} key="index">
        {(group, groupIdx) => (
          <View>
            <If when={groupIdx() > 0}>
              <MenuSeparator style={menuSeparatorStyle()} />
            </If>
            <Each of={group()} key={(item) => item.id}>
              {(item) => (
                <MenuItem
                  testID={`${props.testID ?? "entity-ctx"}-${item().id}`}
                  disabled={item().disabled}
                  destructive={item().danger}
                  onSelect={item().onSelect}
                  style={menuItemStyle(item().disabled)}
                  hoverStyle={menuItemHoverStyle()}
                  focusStyle={menuItemHoverStyle()}
                >
                  <Text style={menuLabelStyle(item().danger, scaledFontSize(12))}>{item().label}</Text>
                </MenuItem>
              )}
            </Each>
          </View>
        )}
      </Each>
    </BaseContextMenu>
  );
}
