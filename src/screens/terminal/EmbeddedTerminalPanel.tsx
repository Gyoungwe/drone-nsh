import { effect, signal, Text, untracked, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import type { ComputeHost } from "../../client/types";
import { language } from "../../i18n";
import { droneFontSize, palette, RADIUS, scaledFontSize, SPACE, TYPOGRAPHY } from "../../theme";
import { workbenchWindowRegistry, type WorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  buildScopedTerminalKey,
  DEFAULT_MAX_SCOPED_TERMINALS,
  TERMINAL_RING_BUFFER_BYTES,
  terminalControllerRegistry,
  trimTerminalRingBuffer,
  type TerminalControllerRegistry,
} from "./terminal-controller-registry";
import { registerTerminalStrip, splitTerminalPane } from "./terminal-panes";
import { createTerminalTabController, type TerminalSpawnDeps, type TerminalTabController } from "./terminal-tab-controller";
import { TerminalFallbackHint, TerminalTabStrip } from "./TerminalTabStrip";

export { buildScopedTerminalKey, DEFAULT_MAX_SCOPED_TERMINALS, TERMINAL_RING_BUFFER_BYTES, trimTerminalRingBuffer };
export {
  createTerminalTabController,
  parseSshHostAddress,
  type EmbeddedTerminalTab,
  type OpenLocalTabMeta,
  type TerminalSpawnDeps,
  type TerminalTabController,
  type TransferableTerminalTab,
} from "./terminal-tab-controller";

export interface EmbeddedTerminalPanelProps extends TerminalSpawnDeps {
  /** Active main session id whose terminal bucket this panel should follow (when `followSessionScope !== false`). */
  readonly activeSessionId?: string | null;
  readonly activeCwd?: string;
  /** Optional display label for the followed project/directory shown quietly in the terminal top bar. */
  readonly projectLabel?: string | null;
  /** Follow the active main session/project scope (defaults to `true` for `"terminal"`, `false` for split panes). */
  readonly followSessionScope?: boolean;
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

function formatScopeBadge(label: string | null | undefined, cwd: string): string {
  const cleanLabel = label?.trim();
  if (cleanLabel) return cleanLabel;
  const cleanCwd = cwd.trim();
  if (!cleanCwd || cleanCwd === "~") return "~";
  const parts = cleanCwd.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? cleanCwd;
}

/** Native embedded `<Terminal>` panel (0 WebView) backed by Rust `TerminalPty`, strictly scoped to the active main session. */
export function EmbeddedTerminalPanel(props: EmbeddedTerminalPanelProps) {
  const panelKey = props.panelKey ?? "terminal";
  const followScope = props.followSessionScope ?? panelKey === "terminal";
  const lifecycle = props.lifecycle ?? workbenchWindowRegistry;
  const controllers = props.controllerRegistry ?? terminalControllerRegistry;
  const isZh = () => language() === "zh";

  const effectiveCwd = () => {
    const raw = (props.activeCwd ?? "").trim();
    return raw === "~" ? "" : raw;
  };
  const scopeKey = () =>
    followScope
      ? buildScopedTerminalKey(panelKey, { sessionId: props.activeSessionId, projectCwd: effectiveCwd() })
      : panelKey;

  const acquireForKey = (key: string) =>
    controllers.acquire(key, () =>
      createTerminalTabController({ spawnLocal: props.spawnLocal, spawnSsh: props.spawnSsh }),
    );

  const initialKey = untracked(scopeKey);
  const initialCwd = untracked(effectiveCwd);
  const initialSessionId = untracked(() => props.activeSessionId ?? null);
  const initialEntry = acquireForKey(initialKey);
  controllers.setActiveKey(panelKey, initialKey);
  if (initialEntry.created || initialEntry.controller.tabs().length === 0) {
    initialEntry.controller.openLocalTab(initialCwd, { ownerSessionId: initialSessionId });
  }

  const activeCtrlKey = signal<string>(initialKey);
  const currentCtrl = signal<TerminalTabController>(initialEntry.controller);
  const viewRefs = new Map<string, TerminalRef>();
  const detachAllCurrentRefs = (ctrl: TerminalTabController) => {
    for (const [tabId, ref] of viewRefs) ctrl.detachTerminalRef(tabId, ref);
    viewRefs.clear();
  };

  const attachViewRef = (ctrl: TerminalTabController, tabId: string, ref: TerminalRef | null) => {
    if (ref) {
      viewRefs.set(tabId, ref);
      ctrl.attachTerminalRef(tabId, ref);
      return;
    }
    const prev = viewRefs.get(tabId);
    viewRefs.delete(tabId);
    if (prev) ctrl.detachTerminalRef(tabId, prev);
  };

  let unmounting = false;
  let hadTabs = initialEntry.controller.tabs().length > 0;
  let switchingScope = false;

  // Switch cleanly between session/project-scoped terminal buckets without killing background PTYs.
  effect(() => {
    const nextKey = scopeKey();
    const cwd = effectiveCwd();
    const sid = props.activeSessionId ?? null;
    if (nextKey === untracked(activeCtrlKey)) return;
    untracked(() => {
      switchingScope = true;
      try {
        detachAllCurrentRefs(currentCtrl());
        const nextEntry = acquireForKey(nextKey);
        if (nextEntry.created || nextEntry.controller.tabs().length === 0) {
          nextEntry.controller.openLocalTab(cwd, { ownerSessionId: sid });
        }
        controllers.setActiveKey(panelKey, nextKey);
        hadTabs = nextEntry.controller.tabs().length > 0;
        activeCtrlKey.set(nextKey);
        currentCtrl.set(nextEntry.controller);
      } finally {
        switchingScope = false;
      }
    });
  });

  // Fold the pane only when the user closes the last tab of the currently active controller (never mid-switch).
  effect(() => {
    const ctrl = currentCtrl();
    const count = ctrl.tabs().length;
    if (switchingScope) return;
    if (count > 0) hadTabs = true;
    else if (hadTabs && !unmounting) {
      hadTabs = false;
      untracked(() => props.onAllTabsClosed?.());
    }
  });

  effect(() => {
    untracked(() => lifecycle.finishRelocation(panelKey));
    return () => {
      unmounting = true;
      const ctrl = untracked(currentCtrl);
      if (untracked(() => resolveTerminalUnmountMode(lifecycle, panelKey)) === "dispose") {
        controllers.releasePanel(panelKey, "dispose");
        viewRefs.clear();
      } else {
        detachAllCurrentRefs(ctrl);
      }
    };
  });

  const splitTab = (tabId: string, side: "right" | "bottom") => {
    const ctrl = currentCtrl();
    const source = ctrl.tabs().find((t) => t.id === tabId);
    splitTerminalPane(panelKey, side, (next) => {
      if (source?.kind === "ssh" && source.host) next.openSshTab(source.host);
      else next.openLocalTab(source?.cwd ?? effectiveCwd(), { ownerSessionId: source?.ownerSessionId ?? props.activeSessionId ?? null });
    });
  };

  const scopeBadgeText = () => {
    if (!followScope) {
      const active = currentCtrl().activeTab();
      if (active?.kind === "ssh" && active.hostLabel) return active.hostLabel;
      if (active?.cwd) return formatScopeBadge(null, active.cwd);
    }
    return formatScopeBadge(props.projectLabel, effectiveCwd());
  };

  const strip = (embedded: boolean) => (
    <View
      testID="terminal-strip-frame"
      style={{
        flexDirection: "row",
        alignItems: "center",
        minWidth: 0,
        gap: 6,
        ...(embedded
          ? { flex: 1, height: "100%", paddingRight: 8 }
          : { paddingRight: 8, height: 32, flexShrink: 0, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface }),
      }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" }}>
        <TerminalTabStrip
          ctrl={currentCtrl()}
          paneKey={activeCtrlKey()}
          isZh={isZh()}
          embedded={true}
          computeHosts={props.computeHosts}
          onNewLocal={() => {
            const active = currentCtrl().activeTab();
            const targetCwd = followScope ? effectiveCwd() : (active?.cwd ?? effectiveCwd());
            const targetSid = followScope
              ? (props.activeSessionId ?? null)
              : (active?.ownerSessionId ?? props.activeSessionId ?? null);
            currentCtrl().openLocalTab(targetCwd, { ownerSessionId: targetSid });
          }}
          onSplit={splitTab}
        />
      </View>
      <View
        testID="terminal-scope-badge"
        style={{
          flexShrink: 0,
          maxWidth: 150,
          height: 20,
          paddingHorizontal: SPACE.sm,
          borderRadius: RADIUS.tag,
          backgroundColor: palette().paperTint,
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            color: palette().inkSubtle,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {scopeBadgeText()}
        </Text>
      </View>
    </View>
  );
  effect(() => (props.inlineStrip === false ? registerTerminalStrip(panelKey, () => strip(true)) : undefined));

  const tt = () => palette().terminalTheme;
  const termFontSize = () => Math.max(12, droneFontSize() - 1);
  const termLineHeight = () => Math.round(termFontSize() * 1.38);

  return (
    <View testID={props.testID ?? "dock-panel-terminal"} style={{ flex: 1, minHeight: 0, backgroundColor: tt().background, flexDirection: "column" }}>
      <If when={props.inlineStrip !== false}>{strip(false)}</If>

      <View style={{ flex: 1, minHeight: 0 }}>
        <Each of={currentCtrl().tabs()} key={(t) => `${activeCtrlKey()}:${t.id}`}>
          {(tab) => {
            const boundCtrl = currentCtrl();
            return (
              <View style={{ flex: 1, minHeight: 0, flexDirection: "column", display: currentCtrl().activeTabId() === tab().id ? "flex" : "none" }}>
                <If when={Boolean(tab().error && !tab().session)}>
                  <View style={{ padding: 12, gap: 4 }}>
                    <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: tt().foreground }}>{`${tab().title} (${tab().cwd || (followScope ? effectiveCwd() : "") || "~"})`}</Text>
                    <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>{tab().error ?? ""}</Text>
                  </View>
                </If>
                <If when={Boolean(tab().fallbackNotice)}>
                  <TerminalFallbackHint tabId={tab().id} dir={tab().fallbackNotice ?? ""} isZh={isZh()} />
                </If>
                <If when={Boolean(tab().session)}>
                  <Terminal
                    testID={`native-terminal-${tab().id}`}
                    ref={(r) => attachViewRef(boundCtrl, tab().id, r)}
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
            );
          }}
        </Each>
      </View>
    </View>
  );
}
