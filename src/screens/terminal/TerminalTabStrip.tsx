import { popupStart, popupEnd } from "../../motion/popup";
import { signal, Text, View } from "nsh";
import { Button, Popover } from "nsh/base";
import type { ComputeHost } from "../../client/types";
import { motionTransition } from "../../motion";
import { ContextMenu, menuPopupStyle, UiIcon, type ContextMenuItemSpec } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { PaneTabCapsule } from "../shell/PaneTabCapsule";
import { sessionDragSourceProps } from "../shell/session-split-drag";
import { terminalDragId } from "./terminal-panes";
import type { TerminalTabController } from "./terminal-tab-controller";

function GhostAction(props: { readonly testID: string; readonly label: string; readonly onPress: () => void }) {
  return (
    <Button
      testID={props.testID}
      onPress={props.onPress}
      style={{ paddingHorizontal: 8, height: 22, borderRadius: RADIUS.control, justifyContent: "center", backgroundColor: "transparent", ...motionTransition("colors", "micro") }}
      hoverStyle={{ backgroundColor: palette().surfaceHover }}
    >
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>{props.label}</Text>
    </Button>
  );
}

/** Right-click menu of a terminal tab: split it right / down into a new pane, close it or the others. */
export function buildTerminalTabMenuGroups(input: {
  readonly tabId: string;
  readonly tabCount: number;
  readonly isZh: boolean;
  readonly onSplit: (tabId: string, side: "right" | "bottom") => void;
  readonly onClose: (tabId: string) => void;
  readonly onCloseOthers: (tabId: string) => void;
}): readonly (readonly ContextMenuItemSpec[])[] {
  const { isZh, tabId } = input;
  const close: ContextMenuItemSpec[] = [{ id: `term-close-${tabId}`, label: isZh ? "关闭终端" : "Close Terminal", danger: true, onSelect: () => input.onClose(tabId) }];
  if (input.tabCount > 1) close.push({ id: `term-close-others-${tabId}`, label: isZh ? "关闭其他终端" : "Close Other Terminals", onSelect: () => input.onCloseOthers(tabId) });
  return [
    [
      { id: `term-split-right-${tabId}`, label: isZh ? "向右拆分终端" : "Split Terminal Right", onSelect: () => input.onSplit(tabId, "right") },
      { id: `term-split-down-${tabId}`, label: isZh ? "向下拆分终端" : "Split Terminal Down", onSelect: () => input.onSplit(tabId, "bottom") },
    ],
    close,
  ];
}

/**
 * The terminal pane's single top row: tab capsules (`×` on hover, right-click split / close, drag to
 * split or merge like a session), a `+` and `SSH ▾`. In a DockArea it sits in the pane's tab bar
 * (`embedded`), so no second row ever stacks above it.
 */
export function TerminalTabStrip(props: {
  readonly ctrl: TerminalTabController;
  readonly paneKey: string;
  readonly isZh: boolean;
  readonly computeHosts?: readonly ComputeHost[];
  readonly embedded?: boolean;
  readonly onNewLocal: () => void;
  readonly onSplit: (tabId: string, side: "right" | "bottom") => void;
}) {
  const sshMenuOpen = signal(false);
  return (
    <View
      testID="terminal-tab-strip"
      style={{
        flexDirection: "row", alignItems: "center", gap: 2, flex: 1, minWidth: 0,
        ...(props.embedded ? { height: "100%" } : { paddingHorizontal: 8, height: 32, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface }),
      }}
    >
      <Each of={props.ctrl.tabs()} key={(t) => t.id}>
        {(tab) => (
          <ContextMenu
            testID={`terminal-tab-menu-${tab().id}`}
            groups={buildTerminalTabMenuGroups({
              tabId: tab().id, tabCount: props.ctrl.tabs().length, isZh: props.isZh, onSplit: props.onSplit,
              onClose: (id) => props.ctrl.closeTab(id), onCloseOthers: (id) => props.ctrl.closeOtherTabs(id),
            })}
            trigger={
              <View {...sessionDragSourceProps(() => ({ sessionId: terminalDragId(props.paneKey, tab().id), title: tab().title }))}>
                <PaneTabCapsule
                  testID={`terminal-tab-chip-${tab().id}`}
                  labelTestID={`terminal-tab-label-${tab().id}`}
                  closeTestID={`terminal-tab-close-${tab().id}`}
                  label={tab().title}
                  selected={props.ctrl.activeTabId() === tab().id}
                  closable={true}
                  closeLabel={props.isZh ? "关闭终端标签" : "Close terminal tab"}
                  onPress={() => props.ctrl.selectTab(tab().id)}
                  onClose={() => props.ctrl.closeTab(tab().id)}
                  maxLabelWidth={160}
                />
              </View>
            }
          />
        )}
      </Each>
      <Button testID="terminal-new-local-btn" accessibilityLabel={props.isZh ? "新建本地终端" : "New Local Terminal"} onPress={props.onNewLocal} style={{ padding: 4, borderRadius: RADIUS.control }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
        <UiIcon name="plus" size={12} color={palette().inkMuted} strokeWidth={1.8} />
      </Button>
      <If when={(props.computeHosts?.length ?? 0) > 0}>
        <Popover
          open={sshMenuOpen()}
          onOpenChange={(e) => sshMenuOpen.set(e.open)}
          placement="top"
          offset={4}
          popupStartingStyle={popupStart(4)}
          popupEndingStyle={popupEnd()}
          popupStyle={{ ...menuPopupStyle(), gap: 2 }}
          trigger={<GhostAction testID="terminal-ssh-menu-btn" label="SSH ▾" onPress={() => sshMenuOpen.set(!sshMenuOpen())} />}
        >
          <View testID="terminal-ssh-menu" style={{ gap: 2 }}>
            <Each of={props.computeHosts ?? []} key={(h) => h.id}>
              {(host) => (
                <Button testID={`terminal-ssh-host-${host().id}`} onPress={() => { sshMenuOpen.set(false); props.ctrl.openSshTab(host()); }} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{`${host().label || host().address} (${host().address})`}</Text>
                </Button>
              )}
            </Each>
          </View>
        </Popover>
      </If>
    </View>
  );
}

/** One quiet dismissible line (not a persistent grey banner) for the "project folder missing" fallback. */
export function TerminalFallbackHint(props: { readonly tabId: string; readonly dir: string; readonly isZh: boolean }) {
  const dismissed = signal(false);
  return (
    <If when={!dismissed()}>
      <View testID={`terminal-fallback-notice-${props.tabId}`} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 2 }}>
        <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.isZh ? `目录 ${props.dir} 不存在，已在 ~ 启动` : `${props.dir} missing; started in ~`}
        </Text>
        <Button testID={`terminal-fallback-dismiss-${props.tabId}`} accessibilityLabel={props.isZh ? "关闭提示" : "Dismiss"} onPress={() => dismissed.set(true)} style={{ padding: 2, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
          <UiIcon name="x" size={10} color={palette().inkSubtle} strokeWidth={1.8} />
        </Button>
      </View>
    </If>
  );
}
