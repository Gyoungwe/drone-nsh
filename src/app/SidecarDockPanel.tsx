import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { InlineBanner, MetaTag, StatusChip, UiIcon, V2Button } from "../primitives";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { validateSidecarCsvFilename, validateSidecarXlsxFilename } from "../screens/literature/lazy-webview-html";
import { sanitizePluginError } from "../screens/settings/plugins/plugin-security";
import { copy } from "../screens/settings/plugins/strings-plugins";
import { McpAppDockView } from "../screens/shell/McpAppDockView";
import { panelKeyFor } from "../screens/shell/panel-registry";
import { workbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { droneThemePreset, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { mcpAppsStore } from "../ui-custom/mcp-apps-store";
import { closeSidecarInDock, consumeSidecarBootstrapTicket, getSidecarRecord, openSidecarInDock } from "./sidecar-layout";
import type { DroneAppController } from "./use-drone-app";

export interface SidecarDockPanelProps {
  readonly instanceId: string;
  readonly app: DroneAppController;
  readonly onReviewSnippet?: (payload: { readonly text: string; readonly locator?: string }) => void;
  readonly testID?: string;
}

function formatExportBytes(bytes: unknown): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function SidecarDockPanel(props: SidecarDockPanelProps) {
  const blockedNotice = signal<string | null>(null);
  const exportNotice = signal<{ readonly tone: "ok" | "err"; readonly text: string } | null>(null);
  const exportingFormat = signal<"csv" | "xlsx" | null>(null);
  const restarting = signal(false);
  const staleRestored = signal(false);
  let unmounted = false;
  cleanup(() => { unmounted = true; });
  const isMcpApp = () => mcpAppsStore.isMcpAppInstance(props.instanceId);
  const record = () => getSidecarRecord(props.instanceId);
  const themeMode = (): "warm" | "glass" => (droneThemePreset() === "light-glass" ? "glass" : "warm");

  // Stop sidecar when closed via Dock tab `×` or window close (preserve during tear-off/re-dock).
  effect(() => {
    const id = props.instanceId;
    if (mcpAppsStore.isMcpAppInstance(id)) return;
    const panelKey = panelKeyFor("sidecar", id);
    cleanup(() => {
      if (!workbenchWindowRegistry.ownerOf(panelKey) && !workbenchWindowRegistry.isPanelRelocating(panelKey)) {
        void closeSidecarInDock({ registry: workbenchWindowRegistry, client: props.app.client(), instanceId: id });
      }
    });
  });

  // Sync live status from host if restored from persisted layout without an in-memory ticket.
  effect(() => {
    if (isMcpApp() || record()) { if (untracked(() => staleRestored())) staleRestored.set(false); return; }
    const api = props.app.client().plugins;
    if (!api) { staleRestored.set(true); return; }
    let cancelled = false;
    void api.sidecarStatus({ instanceId: props.instanceId }).then(
      (list) => {
        if (cancelled) return;
        const live = list.find((item) => item.instanceId === props.instanceId && item.state === "running");
        const activeCwd = props.app.activeCwd()?.trim();
        const activeSid = props.app.activeSessionId()?.trim();
        if (live && activeCwd && (!live.sessionId || live.sessionId === activeSid)) {
          void openSidecarInDock({
            registry: workbenchWindowRegistry, client: props.app.client(),
            pluginKey: live.pluginKey, viewId: live.viewId, cwd: activeCwd, sessionId: activeSid || undefined,
          }).then(
            (reconnected) => { if (!cancelled && !reconnected) staleRestored.set(true); },
            () => { if (!cancelled) staleRestored.set(true); },
          );
          return;
        }
        staleRestored.set(true);
      },
      () => { if (!cancelled) staleRestored.set(true); },
    );
    return () => { cancelled = true; };
  });

  const handleExport = async (format: "csv" | "xlsx", payload?: { readonly filename?: string }) => {
    if (!isDatasetView() || exportingFormat() || restarting() || unmounted) return;
    const api = props.app.client().plugins;
    if (!api) return;
    let safeFilename: string | undefined;
    if (payload?.filename !== undefined) {
      const valid = format === "xlsx"
        ? validateSidecarXlsxFilename(payload.filename)
        : validateSidecarCsvFilename(payload.filename);
      if (!valid) {
        exportNotice.set({ tone: "err", text: format === "xlsx" ? copy("sidecarExportXlsxFailed") : copy("sidecarExportFailed") });
        return;
      }
      safeFilename = valid;
    }
    const targetId = props.instanceId;
    exportingFormat.set(format);
    try {
      const res = await api.sidecarAction({
        instanceId: targetId,
        action: format === "xlsx" ? "export_xlsx" : "export_csv",
        ...(safeFilename ? { payload: { filename: safeFilename } } : {}),
      });
      if (unmounted || props.instanceId !== targetId) return;
      const fallbackErr = format === "xlsx" ? copy("sidecarExportXlsxFailed") : copy("sidecarExportFailed");
      if (!res.ok) {
        exportNotice.set({ tone: "err", text: sanitizePluginError(res.error, fallbackErr) });
        return;
      }
      const dataObj = res.data && typeof res.data === "object" ? (res.data as { readonly bytes?: unknown }) : undefined;
      const sizeStr = format === "xlsx" ? formatExportBytes(dataObj?.bytes) : "";
      const okText = format === "xlsx"
        ? (sizeStr ? `${copy("sidecarExportXlsxDone")} (${sizeStr})` : copy("sidecarExportXlsxDone"))
        : copy("sidecarExportDone");
      exportNotice.set({ tone: "ok", text: okText });
    } catch (err) {
      const fallbackErr = format === "xlsx" ? copy("sidecarExportXlsxFailed") : copy("sidecarExportFailed");
      if (!unmounted && props.instanceId === targetId) exportNotice.set({ tone: "err", text: sanitizePluginError(err, fallbackErr) });
    } finally {
      if (!unmounted) exportingFormat.set(null);
    }
  };

  const handleClose = () => {
    void closeSidecarInDock({ registry: workbenchWindowRegistry, client: props.app.client(), instanceId: props.instanceId });
  };

  const handleRestart = async () => {
    const rec = record();
    if (!rec || restarting() || exportingFormat() || unmounted) return;
    restarting.set(true);
    blockedNotice.set(null);
    exportNotice.set(null);
    try {
      await closeSidecarInDock({ registry: workbenchWindowRegistry, client: props.app.client(), instanceId: rec.instanceId });
      if (unmounted) return;
      await openSidecarInDock({
        registry: workbenchWindowRegistry, client: props.app.client(), pluginKey: rec.pluginKey,
        viewId: rec.viewId, cwd: rec.cwd || props.app.activeCwd(),
        sessionId: rec.sessionId ?? props.app.activeSessionId() ?? undefined, themeMode: themeMode(),
      });
    } finally {
      if (!unmounted) restarting.set(false);
    }
  };

  const isDatasetView = () => record()?.viewId === "dataset";
  const viewTitle = () => {
    const rec = record();
    if (!rec) return copy("sidecarViewFallback");
    if (rec.viewId === "citations") return "Citations Viewer";
    if (rec.viewId === "dataset") return "Curated Dataset Viewer";
    return rec.viewId;
  };

  return (
    <View testID={props.testID ?? `sidecar-dock-${props.instanceId}`} style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().canvas }}>
      <If when={isMcpApp()}>
        <McpAppDockView
          instanceId={props.instanceId}
          client={props.app.client()}
          onReviewSnippet={props.onReviewSnippet}
          testID={props.testID ? `${props.testID}-mcp` : undefined}
        />
      </If>
      <If when={!isMcpApp()}>
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <View
        style={{
          flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm,
          paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderBottomWidth: 1,
          borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
          <MetaTag testID="sidecar-offline-badge" tone="accent">{copy("sidecarOfflineTag")}</MetaTag>
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {viewTitle()}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <If when={isDatasetView() && Boolean(record()?.url)}>
            <V2Button
              variant="secondary"
              size="xs"
              disabled={Boolean(exportingFormat())}
              busy={exportingFormat() === "xlsx"}
              testID="sidecar-export-xlsx-btn"
              icon="download"
              onPress={() => void handleExport("xlsx")}
            >
              {exportingFormat() === "xlsx" ? copy("sidecarExportXlsxBusy") : copy("sidecarExportXlsxBtn")}
            </V2Button>
          </If>
          <StatusChip tone={record()?.error ? "err" : record()?.url ? "ok" : "working"} testID="sidecar-status-chip">
            {record()?.error ? copy("errorState") : record()?.url ? copy("running") : copy("sidecarStandby")}
          </StatusChip>
          <View style={{ width: 1, height: 14, backgroundColor: palette().borderStrong }} />
          <If when={Boolean(record())}>
            <V2Button variant="ghost" size="xs" disabled={restarting()} testID="sidecar-restart-btn" onPress={() => void handleRestart()}>
              {copy("sidecarRestart")}
            </V2Button>
          </If>
          <V2Button variant="secondary" size="xs" testID="sidecar-stop-close-btn" onPress={handleClose}>
            {copy("sidecarStopClose")}
          </V2Button>
        </View>
      </View>

      <If when={isDatasetView() && Boolean(record()?.url)}>
        <View testID="sidecar-dataset-offline-hint" style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, paddingHorizontal: SPACE.md, paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface }}>
          <UiIcon name="table" size={12} color={palette().primary} />
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {copy("sidecarOfflineXlsxHint")}
          </Text>
        </View>
      </If>

      <If when={Boolean(blockedNotice())}>
        <View style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm }}>
          <InlineBanner tone="warn" testID="sidecar-blocked-nav" title={copy("sidecarBlockedNav")} actions={<V2Button size="xs" variant="ghost" onPress={() => blockedNotice.set(null)}>{copy("sidecarDismiss")}</V2Button>}>
            {blockedNotice() ?? ""}
          </InlineBanner>
        </View>
      </If>

      <If when={Boolean(exportNotice())}>
        <View style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm }}>
          <View
            testID="sidecar-export-notice"
            role={exportNotice()?.tone === "err" ? "alert" : undefined}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: SPACE.sm,
              paddingHorizontal: SPACE.md,
              paddingVertical: SPACE.sm,
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: exportNotice()?.tone === "err" ? palette().destructive : palette().ok,
              backgroundColor: exportNotice()?.tone === "err" ? palette().destructiveSurface : palette().okSurface,
            }}
          >
            <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
              <UiIcon name={exportNotice()?.tone === "err" ? "alert-triangle" : "check-circle"} size={13} color={exportNotice()?.tone === "err" ? palette().destructive : palette().ok} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: exportNotice()?.tone === "err" ? palette().destructive : palette().ok, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {exportNotice()?.text ?? ""}
              </Text>
            </View>
            <V2Button size="xs" variant="ghost" onPress={() => exportNotice.set(null)}>{copy("sidecarDismiss")}</V2Button>
          </View>
        </View>
      </If>

      <If when={!record() && staleRestored()}>
        <View style={{ flex: 1, padding: SPACE.xl, gap: SPACE.md, justifyContent: "center", alignItems: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>{copy("sidecarNeedReopenTitle")}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, textAlign: "center" }}>{copy("sidecarNeedReopenDesc")}</Text>
          <V2Button variant="secondary" size="sm" testID="sidecar-dismiss-stale" onPress={handleClose}>{copy("sidecarClosePanel")}</V2Button>
        </View>
      </If>

      <If when={Boolean(record()?.url && record()?.origin)}>
        <LazyArtifactWebView
          open={true}
          kind="sidecar"
          hideHeader={true}
          hideLoadingBar={Boolean(record()?.url && record()?.state === "running")}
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
            onExportCsv: (payload) => void handleExport("csv", payload),
            onExportXlsx: (payload) => void handleExport("xlsx", payload),
            onBlockedNavigation: (detail) => blockedNotice.set(detail),
            onBootstrapConsumed: () => consumeSidecarBootstrapTicket(props.instanceId),
          }}
          onClose={handleClose}
          testID={`sidecar-webview-${props.instanceId}`}
        />
      </If>
      </View>
      </If>
    </View>
  );
}
