import { Clipboard, Text, View, type JSX } from "nsh";
import { ContextMenu as BaseContextMenu, MenuItem, MenuSeparator } from "nsh/base";
import { language } from "../i18n";
import { palette, RADIUS, scaledFontSize, surfaceProps } from "../theme";
import { droneToast } from "./ToastHost";

export type EntityKind = "file" | "note" | "paper" | "script" | "job" | "session";

export interface EntityContextTarget {
  readonly kind: EntityKind;
  readonly id: string;
  readonly label: string;
  readonly path?: string;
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
  /** Custom copy-path handler (defaults to Clipboard + toast when `target.path` exists). */
  readonly onCopyPath?: (target: EntityContextTarget) => void;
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
  if (actions.onCopyPath || target.path) {
    utility.push({
      id: "entity:copy-path",
      label: zh ? "复制路径" : "Copy Path",
      onSelect: () => {
        if (actions.onCopyPath) {
          actions.onCopyPath(target);
          return;
        }
        if (target.path) {
          try {
            void Clipboard.writeText(target.path);
          } catch {
            // Ignore clipboard unavailability in headless tests
          }
          droneToast.push({
            title: zh ? "已复制路径" : "Path Copied",
            description: target.path,
            tone: "success",
            durationMs: 2400,
          });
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
 * Uses `surfaceProps("floating")` for Warm Alabaster / Soft Light Glass visual consistency.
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
      popupStyle={{
        ...surfaceProps("floating"),
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        padding: 4,
        minWidth: 196,
      }}
    >
      <Each of={groups()} key="index">
        {(group, groupIdx) => (
          <View>
            <If when={groupIdx() > 0}>
              <MenuSeparator
                style={{
                  height: 1,
                  backgroundColor: palette().border,
                  marginVertical: 4,
                }}
              />
            </If>
            <Each of={group()} key={(item) => item.id}>
              {(item) => (
                <MenuItem
                  testID={`${props.testID ?? "entity-ctx"}-${item().id}`}
                  disabled={item().disabled}
                  destructive={item().danger}
                  onSelect={item().onSelect}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: RADIUS.tag,
                    opacity: item().disabled ? 0.45 : 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: scaledFontSize(12),
                      fontWeight: "500",
                      color: item().danger ? palette().destructive : palette().ink,
                    }}
                  >
                    {item().label}
                  </Text>
                </MenuItem>
              )}
            </Each>
          </View>
        )}
      </Each>
    </BaseContextMenu>
  );
}
