import { effect, Text, untracked, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import type { ComputeHost } from "../../client/types";
import { language } from "../../i18n";
import { droneFontSize, palette, scaledFontSize } from "../../theme";
import { workbenchWindowRegistry, type WorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  TERMINAL_RING_BUFFER_BYTES,
  terminalControllerRegistry,
  trimTerminalRingBuffer,
  type TerminalControllerRegistry,
} from "./terminal-controller-registry";
import { registerTerminalStrip, splitTerminalPane } from "./terminal-panes";
import { createTerminalTabController, type TerminalSpawnDeps, type TerminalTabController } from "./terminal-tab-controller";
import { TerminalFallbackHint, TerminalTabStrip } from "./TerminalTabStrip";

export { TERMINAL_RING_BUFFER_BYTES, trimTerminalRingBuffer };
export {
  createTerminalTabController,
  parseSshHostAddress,
  type EmbeddedTerminalTab,
  type TerminalSpawnDeps,
  type TerminalTabController,
  type TransferableTerminalTab,
} from "./terminal-tab-controller";

export interface EmbeddedTerminalPanelProps extends TerminalSpawnDeps {
  readonly activeCwd?: string;
  readonly computeHosts?: readonly ComputeHost[];
  /** The pane's last terminal closed (its tabs were all closed or moved away): fold the pane. */
  readonly onAllTabsClosed?: () => void;
  /** Draw the tab strip inside the panel (stand-alone windows); DockArea hosts show it in their tab bar. */
  readonly inlineStrip?: boolean;
  readonly testID?: string;
  /** Dock panel key owning this terminal's PTYs (default `"terminal"`). */
  readonly panelKey?: string;
  /** Cross-window ownership probe (default: app `workbenchWindowRegistry`). */
  readonly lifecycle?: TerminalPanelLifecycle;
  /** PTY controller store (default: app `terminalControllerRegistry`). */
  readonly controllerRegistry?: TerminalControllerRegistry;
}

export type TerminalPanelLifecycle = Pick<WorkbenchWindowRegistry, "isPanelRelocating" | "ownerOf" | "finishRelocation">;

/**
 * Unmount policy (Orca #68808): a view unmounting while its panel is relocating or still owned by some
 * window only detaches; PTYs die only when the panel was explicitly closed (no owner anywhere).
 */
export function resolveTerminalUnmountMode(lifecycle: TerminalPanelLifecycle, panelKey: string): "detach" | "dispose" {
  return lifecycle.isPanelRelocating(panelKey) || lifecycle.ownerOf(panelKey) !== null ? "detach" : "dispose";
}

/** Native embedded `<Terminal>` panel (0 WebView) backed by Rust `TerminalPty`. */
export function EmbeddedTerminalPanel(props: EmbeddedTerminalPanelProps) {
  const panelKey = props.panelKey ?? "terminal";
  const lifecycle = props.lifecycle ?? workbenchWindowRegistry;
  const controllers = props.controllerRegistry ?? terminalControllerRegistry;
  const { controller: ctrl, created } = controllers.acquire(panelKey, () =>
    createTerminalTabController({ spawnLocal: props.spawnLocal, spawnSsh: props.spawnSsh }),
  );
  const isZh = () => language() === "zh";
  const viewRefs = new Map<string, TerminalRef>();
  const attachViewRef = (tabId: string, ref: TerminalRef | null) => {
    if (ref) {
      viewRefs.set(tabId, ref);
      ctrl.attachTerminalRef(tabId, ref);
      return;
    }
    const prev = viewRefs.get(tabId);
    viewRefs.delete(tabId);
    if (prev) ctrl.detachTerminalRef(tabId, prev);
  };

  const initialCwd = props.activeCwd ?? "";
  let initialOpened = false;
  let unmounting = false;
  let hadTabs = false;
  effect(() => {
    const count = ctrl.tabs().length;
    if (count > 0) hadTabs = true;
    else if (hadTabs && !unmounting) {
      hadTabs = false;
      untracked(() => props.onAllTabsClosed?.());
    }
  });
  effect(() => {
    if (!initialOpened) {
      initialOpened = true;
      untracked(() => {
        lifecycle.finishRelocation(panelKey);
        if (created || ctrl.tabs().length === 0) ctrl.openLocalTab(initialCwd);
      });
    }
    return () => {
      unmounting = true;
      if (untracked(() => resolveTerminalUnmountMode(lifecycle, panelKey)) === "dispose") {
        controllers.release(panelKey, "dispose");
      } else {
        for (const [tabId, ref] of viewRefs) ctrl.detachTerminalRef(tabId, ref);
      }
      viewRefs.clear();
    };
  });

  const splitTab = (tabId: string, side: "right" | "bottom") => {
    const source = ctrl.tabs().find((t) => t.id === tabId);
    splitTerminalPane(panelKey, side, (next) => {
      if (source?.kind === "ssh" && source.host) next.openSshTab(source.host);
      else next.openLocalTab(source?.cwd ?? props.activeCwd ?? "");
    });
  };
  const strip = (embedded: boolean) => (
    <TerminalTabStrip
      ctrl={ctrl}
      paneKey={panelKey}
      isZh={isZh()}
      embedded={embedded}
      computeHosts={props.computeHosts}
      onNewLocal={() => ctrl.openLocalTab(props.activeCwd ?? "")}
      onSplit={splitTab}
    />
  );
  effect(() => (props.inlineStrip === false ? registerTerminalStrip(panelKey, () => strip(true)) : undefined));

  const tt = () => palette().terminalTheme;
  const termFontSize = () => Math.max(12, droneFontSize() - 1);
  const termLineHeight = () => Math.round(termFontSize() * 1.38);

  return (
    <View testID={props.testID ?? "dock-panel-terminal"} style={{ flex: 1, minHeight: 0, backgroundColor: tt().background, flexDirection: "column" }}>
      <If when={props.inlineStrip !== false}>{strip(false)}</If>

      <View style={{ flex: 1, minHeight: 0 }}>
        <Each of={ctrl.tabs()} key={(t) => t.id}>
          {(tab) => (
            <View style={{ flex: 1, minHeight: 0, flexDirection: "column", display: ctrl.activeTabId() === tab().id ? "flex" : "none" }}>
              <If when={Boolean(tab().error && !tab().session)}>
                <View style={{ padding: 12, gap: 4 }}>
                  <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: tt().foreground }}>{`${tab().title} (${props.activeCwd || "~"})`}</Text>
                  <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>{tab().error ?? ""}</Text>
                </View>
              </If>
              <If when={Boolean(tab().fallbackNotice)}>
                <TerminalFallbackHint tabId={tab().id} dir={tab().fallbackNotice ?? ""} isZh={isZh()} />
              </If>
              <If when={Boolean(tab().session)}>
                <Terminal
                  testID={`native-terminal-${tab().id}`}
                  ref={(r) => attachViewRef(tab().id, r)}
                  scrollback={2000}
                  fontSize={termFontSize()}
                  lineHeight={termLineHeight()}
                  cursorStyle={{ backgroundColor: tt().cursor }}
                  onData={(e) => tab().session?.write(e.data)}
                  onResize={(e) => tab().session?.resize(e.cols, e.rows)}
                  style={{ flex: 1, backgroundColor: tt().background, paddingHorizontal: 10, paddingVertical: 6 }}
                />
              </If>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
