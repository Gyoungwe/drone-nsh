import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { isAvailable, Window } from "nsh/desktop";
import type { ComputeHost, DroneClient } from "../client";
import { language } from "../i18n";
import { UiIcon } from "../primitives";
import { collectLayoutPanelKeys } from "../screens/shell/window-layout-ops";
import {
  defaultPanelTitle,
  workbenchWindowRegistry,
  type DropQuadrant,
  type SecondaryWindowRecord,
  type WindowId,
  type WorkbenchWindowRegistry,
} from "../screens/shell/workbench-window-registry";
import { palette, RADIUS, scaledFontSize, surfaceProps } from "../theme";
import { SecondaryWindowDockPane } from "./SecondaryWindowDockPane";
import { saveDirtyPanels, UnsavedCloseDialog } from "./UnsavedCloseDialog";

export type TearOffWindowKind = "literature" | "knowledge" | "terminal" | "inspector";
export interface TearOffWindowSpec {
  readonly id: string;
  readonly kind: TearOffWindowKind;
  readonly title: string;
  readonly paperId?: string;
  readonly notePath?: string;
  readonly position?: { readonly x: number; readonly y: number } | null;
}

export interface TearOffWindowsHostProps {
  readonly client: DroneClient;
  readonly registry?: WorkbenchWindowRegistry;
  readonly activeCwd?: string;
  readonly computeHosts?: readonly ComputeHost[];
  readonly windows?: readonly TearOffWindowSpec[];
  readonly onCloseWindow?: (id: string) => void;
  readonly onAnnotationsChanged?: (paperId: string) => void;
  readonly onNoteSaved?: (notePath: string) => void;
  readonly onSendTerminalOutputToChat?: (tabTitle: string, output: string) => void;
  readonly testID?: string;
}

const legacyWindowsSignal = signal<readonly TearOffWindowSpec[]>([]);
let litTearOffHandler: ((paperId?: string) => void) | null = null;

function isOwnedBySecondary(kind: TearOffWindowKind): boolean {
  const owner = workbenchWindowRegistry.ownerOf(kind);
  return owner !== null && owner !== "main";
}

function pruneLegacySpecs(): void {
  const cur = legacyWindowsSignal();
  if (cur.length === 0) return;
  const alive = cur.filter((w) => isOwnedBySecondary(w.kind));
  if (alive.length !== cur.length) legacyWindowsSignal.set(alive);
}

/** Reactive compatibility view of detached windows, strictly synchronized with `workbenchWindowRegistry`. */
export const tearOffWindows = () => legacyWindowsSignal().filter((w) => isOwnedBySecondary(w.kind));

export function buildTearOffWindowId(kind: TearOffWindowKind, target?: string): string {
  const safe = (target ?? "default").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64) || "default";
  return `tearoff-${kind}-${safe}`;
}

export function openTearOffWindow(input: Omit<TearOffWindowSpec, "id"> & { readonly id?: string }): TearOffWindowSpec {
  const id = input.id ?? buildTearOffWindowId(input.kind, input.paperId ?? input.notePath ?? input.kind);
  const spec: TearOffWindowSpec = { ...input, id };
  workbenchWindowRegistry.openPanelInSecondaryWindow(
    input.kind,
    { title: input.title, paperId: input.paperId, notePath: input.notePath },
    input.position ?? null,
  );
  legacyWindowsSignal.update((list) => {
    const pruned = list.filter((w) => w.kind !== input.kind && isOwnedBySecondary(w.kind));
    return [...pruned, spec];
  });
  return spec;
}

export function closeTearOffWindow(id: string): void {
  const removed = legacyWindowsSignal().find((w) => w.id === id);
  if (removed) {
    workbenchWindowRegistry.closePanel(removed.kind);
  } else if (id.startsWith("sec-")) {
    workbenchWindowRegistry.closeSecondaryWindow(id as WindowId, { force: true });
  }
  legacyWindowsSignal.update((list) => list.filter((w) => w.id !== id && isOwnedBySecondary(w.kind)));
}

export function closeAllTearOffWindows(): void {
  legacyWindowsSignal.set([]);
  for (const win of workbenchWindowRegistry.secondaryWindows()) {
    workbenchWindowRegistry.closeSecondaryWindow(win.id, { force: true });
  }
}

export function registerLiteratureTearOffListener(handler: (paperId?: string) => void): () => void {
  litTearOffHandler = handler;
  return () => { if (litTearOffHandler === handler) litTearOffHandler = null; };
}

export function requestLiteratureTearOff(paperId?: string): void {
  if (litTearOffHandler) { litTearOffHandler(paperId); return; }
  openTearOffWindow({ kind: "literature", title: language() === "zh" ? "文献独立阅读窗" : "Literature Window", paperId });
}

interface PendingUnsavedClose {
  readonly scope: "window" | "panel";
  readonly action: "close" | "dock-back";
  readonly windowId: WindowId;
  readonly panelKey?: string;
  readonly quadrant?: DropQuadrant;
  readonly dirtyPanels: readonly string[];
}

function resolveDirtyLabels(registry: WorkbenchWindowRegistry, keys: readonly string[]): string[] {
  return keys.map((key) => {
    const meta = registry.metaFor(key);
    return meta?.title || meta?.notePath || defaultPanelTitle(key);
  });
}

function SecondaryWindowShell(props: {
  readonly record: SecondaryWindowRecord;
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly activeCwd?: string;
  readonly computeHosts?: readonly ComputeHost[];
  readonly refreshRevision: number;
  readonly onAnnotationsChanged?: (paperId: string) => void;
  readonly onNoteSaved?: (notePath: string) => void;
  readonly onSendTerminalOutputToChat?: (tabTitle: string, output: string) => void;
  readonly onRequestCloseWindow: (id: WindowId) => void;
  readonly onRequestClosePanel: (id: WindowId, panelKey: string) => void;
  readonly onRequestDockBackPanel: (id: WindowId, panelKey: string, quadrant?: DropQuadrant) => void;
  readonly onDockAllBack: (record: SecondaryWindowRecord) => void;
}) {
  const isZh = () => language() === "zh";
  const dirtyCount = () => props.registry.dirtyPanelsInWindow(props.record.id).length;

  return (
    <View
      testID={`secondary-window-shell-${props.record.id}`}
      style={{ ...surfaceProps("stage"), flex: 1, width: "100%", height: "100%", flexDirection: "column" }}
    >
      <View
        testID={`secondary-window-header-${props.record.id}`}
        style={{
          height: 32,
          paddingHorizontal: 10,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          backgroundColor: palette().surfaceSubtle,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: palette().ink }}>
            {props.record.title}
          </Text>
          <If when={dirtyCount() > 0}>
            <Text testID={`secondary-dirty-badge-${props.record.id}`} style={{ fontSize: 11, color: palette().primary }}>
              {isZh() ? `${dirtyCount()} 项未保存` : `${dirtyCount()} unsaved`}
            </Text>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Button
            testID={`secondary-header-dock-back-${props.record.id}`}
            accessibilityLabel={isZh() ? "全部归位主窗" : "Dock All Back to Main"}
            onPress={() => props.onDockAllBack(props.record)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: RADIUS.tag,
              backgroundColor: "transparent",
            }}
            hoverStyle={{ backgroundColor: palette().surfaceHover }}
          >
            <UiIcon name="panel-left" size={11} color={palette().inkMuted} strokeWidth={1.7} />
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>{isZh() ? "归位主窗" : "Dock Back"}</Text>
          </Button>
          <Button
            testID={`secondary-header-close-${props.record.id}`}
            accessibilityLabel={isZh() ? "关闭副窗" : "Close Window"}
            onPress={() => props.onRequestCloseWindow(props.record.id)}
            style={{
              width: 24,
              height: 24,
              borderRadius: RADIUS.tag,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "transparent",
            }}
            hoverStyle={{ backgroundColor: palette().surfaceHover }}
          >
            <UiIcon name="x" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
          </Button>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
        <SecondaryWindowDockPane
          record={props.record}
          registry={props.registry}
          client={props.client}
          activeCwd={props.activeCwd}
          computeHosts={props.computeHosts}
          refreshRevision={props.refreshRevision}
          onAnnotationsChanged={props.onAnnotationsChanged}
          onNoteSaved={props.onNoteSaved}
          onSendTerminalOutputToChat={props.onSendTerminalOutputToChat}
          onRequestClosePanel={(panelKey) => props.onRequestClosePanel(props.record.id, panelKey)}
          onRequestDockBackPanel={(panelKey, quadrant) => props.onRequestDockBackPanel(props.record.id, panelKey, quadrant)}
        />
      </View>
    </View>
  );
}

/**
 * Multi-`<Window>` secondary workbench host backed by `WorkbenchWindowRegistry`.
 * Every secondary window hosts a full `<DockArea>` (multi-panel splits + drag-back to main),
 * reports screen bounds & focus Z-order, intercepts unsaved edits, and guarantees 0 idle WebViews.
 */
export function TearOffWindowsHost(props: TearOffWindowsHostProps) {
  const reg = () => props.registry ?? workbenchWindowRegistry;
  const pendingClose = signal<PendingUnsavedClose | null>(null);
  const refreshRevision = signal(0);

  effect(() => {
    return reg().onFocusRefresh((ev) => {
      if (ev.windowId !== "main" && ev.reason === "focus") {
        refreshRevision.update((n) => n + 1);
      }
    });
  });

  const handleRequestCloseWindow = (id: WindowId) => {
    const res = reg().closeSecondaryWindow(id);
    if (!res.closed && res.dirtyPanels.length > 0) {
      pendingClose.set({ scope: "window", action: "close", windowId: id, dirtyPanels: res.dirtyPanels });
      return;
    }
    if (res.closed) {
      if (reg() === workbenchWindowRegistry) pruneLegacySpecs();
      props.onCloseWindow?.(id);
    }
  };

  const handleRequestClosePanel = (windowId: WindowId, panelKey: string) => {
    if (reg().isPanelDirty(panelKey)) {
      pendingClose.set({ scope: "panel", action: "close", windowId, panelKey, dirtyPanels: [panelKey] });
      return;
    }
    reg().closePanel(panelKey);
    if (reg() === workbenchWindowRegistry) pruneLegacySpecs();
  };

  const handleRequestDockBackPanel = (windowId: WindowId, panelKey: string, quadrant?: DropQuadrant) => {
    if (reg().isPanelDirty(panelKey)) {
      pendingClose.set({ scope: "panel", action: "dock-back", windowId, panelKey, quadrant, dirtyPanels: [panelKey] });
      return;
    }
    reg().dockPanelBackToMain(windowId, panelKey, quadrant);
    if (reg() === workbenchWindowRegistry) pruneLegacySpecs();
  };

  const handleDockAllBack = (record: SecondaryWindowRecord) => {
    const dirty = reg().dirtyPanelsInWindow(record.id);
    if (dirty.length > 0) {
      pendingClose.set({ scope: "window", action: "dock-back", windowId: record.id, dirtyPanels: dirty });
      return;
    }
    for (const key of collectLayoutPanelKeys(record.layout)) reg().dockPanelBackToMain(record.id, key);
    if (reg() === workbenchWindowRegistry) pruneLegacySpecs();
  };

  const finalizePendingAction = (pending: PendingUnsavedClose) => {
    for (const key of pending.dirtyPanels) reg().setPanelDirty(key, false);
    if (pending.action === "dock-back") {
      if (pending.scope === "panel" && pending.panelKey) {
        reg().dockPanelBackToMain(pending.windowId, pending.panelKey, pending.quadrant);
      } else {
        const win = reg().secondaryWindow(pending.windowId);
        if (win) for (const key of collectLayoutPanelKeys(win.layout)) reg().dockPanelBackToMain(pending.windowId, key);
      }
    } else if (pending.scope === "panel" && pending.panelKey) {
      reg().closePanel(pending.panelKey);
    } else {
      reg().closeSecondaryWindow(pending.windowId, { force: true });
      props.onCloseWindow?.(pending.windowId);
    }
    if (reg() === workbenchWindowRegistry) pruneLegacySpecs();
    pendingClose.set(null);
  };

  const handleSaveAndClose = async () => {
    const pending = pendingClose();
    if (!pending) return;
    const saved = await saveDirtyPanels(pending.dirtyPanels);
    if (!saved) return;
    finalizePendingAction(pending);
  };

  const handleDiscardAndClose = () => {
    const pending = pendingClose();
    if (!pending) return;
    finalizePendingAction(pending);
  };

  return (
    <View testID={props.testID ?? "tearoff-windows-host"}>
      <Each of={reg().secondaryWindows()} key={(item) => item.id}>
        {(item) => {
          const content = (
            <SecondaryWindowShell
              record={item()}
              registry={reg()}
              client={props.client}
              activeCwd={props.activeCwd}
              computeHosts={props.computeHosts}
              refreshRevision={refreshRevision()}
              onAnnotationsChanged={props.onAnnotationsChanged}
              onNoteSaved={props.onNoteSaved}
              onSendTerminalOutputToChat={props.onSendTerminalOutputToChat}
              onRequestCloseWindow={handleRequestCloseWindow}
              onRequestClosePanel={handleRequestClosePanel}
              onRequestDockBackPanel={handleRequestDockBackPanel}
              onDockAllBack={handleDockAllBack}
            />
          );
          if (isAvailable) {
            return (
              <Window
                id={item().id}
                open={true}
                title={item().title}
                defaultSize={item().defaultSize}
                defaultPosition={item().defaultPosition}
                minSize={{ width: 420, height: 360 }}
                closeOnPress={false}
                ref={(node) => reg().registerWindowRef(item().id, node)}
                onBoundsChange={(e) => reg().updateWindowBounds(item().id, e.bounds)}
                onFocusChange={(e) => reg().markWindowFocused(item().id, e.focused)}
                onClosePress={() => handleRequestCloseWindow(item().id)}
                onOpenChange={(ev) => { if (!ev.open) handleRequestCloseWindow(item().id); }}
              >
                <View style={{ flex: 1, width: "100%", height: "100%" }}>
                  {content}
                  <If when={pendingClose()?.windowId === item().id}>
                    <UnsavedCloseDialog
                      testID={`unsaved-close-dialog-${item().id}`}
                      open={true}
                      scope={pendingClose()?.scope ?? "window"}
                      action={pendingClose()?.action ?? "close"}
                      dirtyPanelLabels={resolveDirtyLabels(reg(), pendingClose()?.dirtyPanels ?? [])}
                      onSaveAndClose={handleSaveAndClose}
                      onDiscardAndClose={handleDiscardAndClose}
                      onCancel={() => pendingClose.set(null)}
                    />
                  </If>
                </View>
              </Window>
            );
          }
          return (
            <View testID={`tearoff-window-${item().id}`} style={{ borderRadius: RADIUS.panel, overflow: "hidden" }}>
              {content}
            </View>
          );
        }}
      </Each>

      <If when={!isAvailable && Boolean(pendingClose())}>
        <UnsavedCloseDialog
          testID="unsaved-close-dialog-headless"
          open={true}
          scope={pendingClose()?.scope ?? "window"}
          action={pendingClose()?.action ?? "close"}
          dirtyPanelLabels={resolveDirtyLabels(reg(), pendingClose()?.dirtyPanels ?? [])}
          onSaveAndClose={handleSaveAndClose}
          onDiscardAndClose={handleDiscardAndClose}
          onCancel={() => pendingClose.set(null)}
        />
      </If>
    </View>
  );
}
