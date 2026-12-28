import { cleanup, effect, signal, Text, View } from "nsh";
import { language } from "../i18n";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../primitives";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { panelKeyFor } from "../screens/shell/panel-registry";
import { workbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { droneThemePreset, palette, SPACE, TYPOGRAPHY } from "../theme";
import { closeSidecarInDock, consumeSidecarBootstrapTicket, getSidecarRecord, openSidecarInDock } from "./sidecar-layout";
import type { DroneAppController } from "./use-drone-app";

export interface SidecarDockPanelProps {
  readonly instanceId: string;
  readonly app: DroneAppController;
  readonly onReviewSnippet?: (payload: { readonly text: string; readonly locator?: string }) => void;
  readonly testID?: string;
}

export function SidecarDockPanel(props: SidecarDockPanelProps) {
  const isZh = () => language() === "zh";
  const blockedNotice = signal<string | null>(null);
  const restarting = signal(false);
  const record = () => getSidecarRecord(props.instanceId);

  // Stop sidecar when the panel is closed via Dock tab `×` or window close (preserve during tear-off/re-dock).
  effect(() => {
    const id = props.instanceId;
    const panelKey = panelKeyFor("sidecar", id);
    cleanup(() => {
      if (!workbenchWindowRegistry.ownerOf(panelKey) && !workbenchWindowRegistry.isPanelRelocating(panelKey)) {
        void closeSidecarInDock({
          registry: workbenchWindowRegistry,
          client: props.app.client(),
          instanceId: id,
        });
      }
    });
  });

  // Sync live status from host if the panel was restored from persisted layout without an in-memory ticket.
  const staleRestored = signal(false);
  effect(() => {
    if (record()) { staleRestored.set(false); return; }
    const api = props.app.client().plugins;
    if (!api) { staleRestored.set(true); return; }
    let cancelled = false;
    void api.sidecarStatus({ instanceId: props.instanceId }).then(
      () => { if (!cancelled) staleRestored.set(true); },
      () => { if (!cancelled) staleRestored.set(true); },
    );
    return () => { cancelled = true; };
  });

  const handleClose = () => {
    void closeSidecarInDock({
      registry: workbenchWindowRegistry,
      client: props.app.client(),
      instanceId: props.instanceId,
    });
  };

  const handleRestart = async () => {
    const rec = record();
    if (!rec || restarting()) return;
    restarting.set(true);
    blockedNotice.set(null);
    try {
      await closeSidecarInDock({
        registry: workbenchWindowRegistry,
        client: props.app.client(),
        instanceId: rec.instanceId,
      });
      await openSidecarInDock({
        registry: workbenchWindowRegistry,
        client: props.app.client(),
        pluginKey: rec.pluginKey,
        viewId: rec.viewId,
        cwd: rec.cwd || props.app.activeCwd(),
        sessionId: rec.sessionId ?? props.app.activeSessionId() ?? undefined,
      });
    } finally {
      restarting.set(false);
    }
  };

  const viewTitle = () => {
    const rec = record();
    if (!rec) return isZh() ? "交互视图" : "Sidecar View";
    if (rec.viewId === "citations") return "Citations Viewer";
    if (rec.viewId === "dataset") return "Curated Dataset Viewer";
    return rec.viewId;
  };

  const themeMode = (): "warm" | "glass" =>
    droneThemePreset() === "light-glass" ? "glass" : "warm";

  return (
    <View
      testID={props.testID ?? `sidecar-dock-${props.instanceId}`}
      style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().canvas }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.sm,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
          <MetaTag tone="accent">{isZh() ? "交互视图" : "Sidecar"}</MetaTag>
          <Text
            style={{
              flex: 1,
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {viewTitle()}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <StatusChip
            tone={record()?.error ? "err" : record()?.url ? "ok" : "working"}
            testID="sidecar-status-chip"
          >
            {record()?.error
              ? (isZh() ? "异常" : "Error")
              : record()?.url
                ? (isZh() ? "运行中" : "Running")
                : (isZh() ? "待握手" : "Standby")}
          </StatusChip>
          <If when={Boolean(record())}>
            <V2Button
              variant="ghost"
              size="xs"
              disabled={restarting()}
              testID="sidecar-restart-btn"
              onPress={() => void handleRestart()}
            >
              {isZh() ? "重启" : "Restart"}
            </V2Button>
          </If>
          <V2Button
            variant="secondary"
            size="xs"
            testID="sidecar-stop-close-btn"
            onPress={handleClose}
          >
            {isZh() ? "停止并关闭" : "Stop & Close"}
          </V2Button>
        </View>
      </View>

      <If when={Boolean(blockedNotice())}>
        <View style={{ paddingHorizontal: SPACE.md, paddingTop: SPACE.sm }}>
          <InlineBanner
            tone="warn"
            testID="sidecar-blocked-nav"
            title={isZh() ? "已拦截未授权的外域跳转" : "Blocked unauthorized external navigation"}
            actions={
              <V2Button size="xs" variant="ghost" onPress={() => blockedNotice.set(null)}>
                {isZh() ? "知道了" : "Dismiss"}
              </V2Button>
            }
          >
            {blockedNotice() ?? ""}
          </InlineBanner>
        </View>
      </If>

      <If when={!record() && staleRestored()}>
        <View style={{ flex: 1, padding: SPACE.xl, gap: SPACE.md, justifyContent: "center", alignItems: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "此交互视图需要重新启动" : "This sidecar view needs to be reopened"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, textAlign: "center" }}>
            {isZh()
              ? "为保护会话安全，重启后不会持久化临时凭证。请从资源库或当前对话重新打开视图。"
              : "Temporary session tickets are never persisted across restarts. Reopen the view from Resources or the active chat."}
          </Text>
          <V2Button variant="secondary" size="sm" testID="sidecar-dismiss-stale" onPress={handleClose}>
            {isZh() ? "关闭面板" : "Close Panel"}
          </V2Button>
        </View>
      </If>

      <If when={Boolean(record()?.url && record()?.origin)}>
        <LazyArtifactWebView
          open={true}
          kind="sidecar"
          hideHeader={true}
          fillHeight={true}
          title={viewTitle()}
          error={record()?.error ?? null}
          sidecar={{
            url: record()!.url!,
            origin: record()!.origin!,
            instanceId: record()!.instanceId,
            bootstrapTicket: record()!.bootstrapTicket,
            csrfToken: record()!.csrfToken,
            themeMode: themeMode(),
            onReviewSnippet: props.onReviewSnippet,
            onBlockedNavigation: (detail) => blockedNotice.set(detail),
            onBootstrapConsumed: () => consumeSidecarBootstrapTicket(props.instanceId),
          }}
          onClose={handleClose}
          testID={`sidecar-webview-${props.instanceId}`}
        />
      </If>
    </View>
  );
}
