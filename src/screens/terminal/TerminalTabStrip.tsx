import { signal, Text, View } from "nsh";
import { Button, Popover } from "nsh/base";
import type { ComputeHost } from "../../client/types";
import { motionTransition } from "../../motion";
import { UiIcon } from "../../primitives";
import { floatingSolid, palette, RADIUS } from "../../theme";
import { PaneTabCapsule } from "../shell/PaneTabCapsule";
import type { TerminalTabController } from "./EmbeddedTerminalPanel";

function GhostAction(props: { readonly testID: string; readonly label: string; readonly onPress: () => void }) {
  return (
    <Button
      testID={props.testID}
      onPress={props.onPress}
      style={{ paddingHorizontal: 8, height: 22, borderRadius: RADIUS.control, justifyContent: "center", backgroundColor: "transparent", ...motionTransition("colors", "micro") }}
      hoverStyle={{ backgroundColor: palette().surfaceHover }}
    >
      <Text style={{ fontSize: 11.5, color: palette().inkMuted }}>{props.label}</Text>
    </Button>
  );
}

/**
 * Terminal tab strip on the pane's own paper surface (no grey band, hairline bottom), terminal tabs as
 * `PaneTabCapsule`s (`×` on hover only), and quiet ghost actions for "send to chat" and "hide".
 */
export function TerminalTabStrip(props: {
  readonly ctrl: TerminalTabController;
  readonly isZh: boolean;
  readonly computeHosts?: readonly ComputeHost[];
  readonly onNewLocal: () => void;
  readonly onSendToChat: () => void;
  readonly onHideDock?: () => void;
}) {
  const sshMenuOpen = signal(false);
  return (
    <View
      testID="terminal-tab-strip"
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, height: 32, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface, gap: 6 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flex: 1, minWidth: 0 }}>
        <Each of={props.ctrl.tabs()} key={(t) => t.id}>
          {(tab) => (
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
            popupStyle={{ ...floatingSolid(), borderRadius: RADIUS.overlay, borderWidth: 1, padding: 6, minWidth: 180, gap: 3 }}
            trigger={<GhostAction testID="terminal-ssh-menu-btn" label="SSH ▾" onPress={() => sshMenuOpen.set(!sshMenuOpen())} />}
          >
            <View testID="terminal-ssh-menu" style={{ gap: 2 }}>
              <Each of={props.computeHosts ?? []} key={(h) => h.id}>
                {(host) => (
                  <Button testID={`terminal-ssh-host-${host().id}`} onPress={() => { sshMenuOpen.set(false); props.ctrl.openSshTab(host()); }} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
                    <Text style={{ fontSize: 11.5, color: palette().ink }}>{`${host().label || host().address} (${host().address})`}</Text>
                  </Button>
                )}
              </Each>
            </View>
          </Popover>
        </If>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
        <GhostAction testID="terminal-send-to-chat-btn" label={props.isZh ? "发给当前对话排错" : "Send to Chat"} onPress={props.onSendToChat} />
        <If when={Boolean(props.onHideDock)}>
          <GhostAction testID="terminal-hide-dock-btn" label={props.isZh ? "收起 ⌘`" : "Hide ⌘`"} onPress={() => props.onHideDock?.()} />
        </If>
      </View>
    </View>
  );
}

/** One quiet dismissible line (not a persistent grey banner) for the "project folder missing" fallback. */
export function TerminalFallbackHint(props: { readonly tabId: string; readonly dir: string; readonly isZh: boolean }) {
  const dismissed = signal(false);
  return (
    <If when={!dismissed()}>
      <View testID={`terminal-fallback-notice-${props.tabId}`} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 2 }}>
        <Text style={{ flex: 1, fontSize: 10.5, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.isZh ? `目录 ${props.dir} 不存在，已在 ~ 启动` : `${props.dir} missing; started in ~`}
        </Text>
        <Button testID={`terminal-fallback-dismiss-${props.tabId}`} accessibilityLabel={props.isZh ? "关闭提示" : "Dismiss"} onPress={() => dismissed.set(true)} style={{ padding: 2, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
          <UiIcon name="x" size={10} color={palette().inkSubtle} strokeWidth={1.8} />
        </Button>
      </View>
    </If>
  );
}
