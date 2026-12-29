import { cleanup, effect, signal, Text, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type {
  DroneClient,
  UiSpecMountSlot,
  UiSpecV1,
  UiViewExportResult,
  UiViewImportPreviewResult,
  UiViewRecord,
  UiViewsHistoryEntry,
} from "../../client";
import { language } from "../../i18n";
import { Fold, InlineBanner, InlineCount, UiIcon, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { openCustomViewInDock, uiViewsStore } from "../../ui-custom";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";
import { CustomPanelImportPreview } from "./CustomPanelImportPreview";
import { ActiveCustomPanelsList, BuiltinTemplatesList } from "./CustomPanelsListParts";
import { SettingsSectionCard, settingsDividerStyle } from "./SettingsSectionCard";

export interface CustomPanelsSectionProps {
  readonly client: DroneClient;
  readonly activeProjectCwd?: string;
  readonly initialImportPreview?: UiViewImportPreviewResult | null;
  readonly testID?: string;
}

/**
 * Settings -> Appearance -> "科研面板与课题组分享":
 * - Active declarative L2 research panels with mount slot toggles, Dock launch, export & delete
 * - 3 built-in bioinformatics templates (deg-summary, literature-audit, bioinfo-pipeline) one-click enable
 * - `.drone-view.json` scrubbed export & two-stage audit preview + `expectedHash` import
 * - 20-version rollback history
 */
export function CustomPanelsSection(props: CustomPanelsSectionProps) {
  const zh = () => language() === "zh";
  const bundleText = signal("");
  const importPreview = signal<UiViewImportPreviewResult | null>(props.initialImportPreview ?? null);
  const exportedBundle = signal<UiViewExportResult | null>(null);
  const historyOpen = signal(false);

  let mounted = true;
  effect(() => {
    mounted = true;
    const client = props.client;
    const cwd = props.activeProjectCwd;
    let cancelled = false;
    const unsub = uiViewsStore.subscribe(client, () => props.activeProjectCwd);
    cleanup(() => { cancelled = true; mounted = false; unsub(); });
    queueMicrotask(() => { if (!cancelled) void uiViewsStore.load(client, cwd); });
  });

  const isSafeMode = () => uiOverridesStore.safeMode() || uiViewsStore.safeMode();
  const isBusy = () => uiViewsStore.saving();
  const enabledViews = () => uiViewsStore.views();
  const templates = () => uiViewsStore.templates();
  const history = () => uiViewsStore.history();
  const enabledIds = () => new Set(enabledViews().map((v) => v.spec.id));

  const handleEnableTemplate = (tpl: UiSpecV1) => {
    if (isBusy() || isSafeMode()) return;
    void uiViewsStore.save(props.client, {
      scope: "global", cwd: props.activeProjectCwd, spec: tpl,
      summary: zh() ? `启用内置科研模板：${tpl.title}` : `Enable built-in template: ${tpl.title}`,
    }).then((res) => {
      if (res && mounted) {
        uiViewsStore.unhideViewLocally(tpl.id);
        droneToast.push({ title: zh() ? `已启用科研面板：${tpl.title}` : `Enabled panel: ${tpl.title}`, tone: "success" });
      }
    });
  };

  const handleToggleMount = (rec: UiViewRecord, slot: UiSpecMountSlot) => {
    if (isBusy() || isSafeMode()) return;
    const cur = rec.spec.mounts;
    const has = cur.includes(slot);
    if (has && cur.length <= 1) {
      droneToast.push({ title: zh() ? "至少保留 1 个挂载槽位" : "Keep at least one mount slot", tone: "warn" });
      return;
    }
    const nextMounts = has ? cur.filter((m) => m !== slot) : [...cur, slot];
    void uiViewsStore.save(props.client, {
      scope: rec.scope === "project" ? "project" : "global",
      cwd: props.activeProjectCwd,
      spec: { ...rec.spec, mounts: nextMounts },
      summary: zh() ? `调整面板槽位：${rec.spec.title}` : `Update mount slots: ${rec.spec.title}`,
    }).then((res) => {
      if (res && mounted) droneToast.push({ title: zh() ? "挂载槽位已更新" : "Mount slots updated", tone: "success" });
    });
  };

  const handleDelete = (rec: UiViewRecord) => {
    if (isBusy() || isSafeMode()) return;
    void uiViewsStore.remove(props.client, {
      scope: rec.scope === "project" ? "project" : "global",
      cwd: props.activeProjectCwd, id: rec.spec.id,
      summary: zh() ? `删除科研面板：${rec.spec.title}` : `Delete panel: ${rec.spec.title}`,
    }).then((res) => {
      if (res && mounted) droneToast.push({ title: zh() ? "已删除自定义面板" : "Custom panel removed", tone: "info" });
    });
  };

  const handleExport = (viewId: string) => {
    if (isBusy()) return;
    void uiViewsStore.exportBundle(props.client, viewId, props.activeProjectCwd).then((res) => {
      if (res && mounted) {
        exportedBundle.set(res);
        droneToast.push({ title: zh() ? "已生成脱敏 .drone-view.json" : "Exported scrubbed .drone-view.json", tone: "success" });
      }
    });
  };

  const handlePreviewImport = () => {
    const raw = bundleText().trim();
    if (!raw || isBusy()) return;
    void uiViewsStore.previewImport(props.client, raw).then((res) => {
      if (res && mounted) importPreview.set(res);
    });
  };

  const handleApplyImport = () => {
    const prev = importPreview();
    if (!prev || isBusy() || isSafeMode()) return;
    const payload = bundleText().trim() || JSON.stringify({ format: "drone-view", bundleVersion: 1, spec: prev.spec });
    void uiViewsStore.applyImport(props.client, {
      scope: "global", cwd: props.activeProjectCwd, bundle: payload,
      expectedHash: prev.previewHash,
      summary: zh() ? `导入课题组面板：${prev.spec.title}` : `Import lab panel: ${prev.spec.title}`,
    }).then((res) => {
      if (res && mounted) {
        importPreview.set(null);
        bundleText.set("");
        uiViewsStore.unhideViewLocally(prev.spec.id);
        droneToast.push({ title: zh() ? `已导入科研面板：${prev.spec.title}` : `Imported panel: ${prev.spec.title}`, tone: "success" });
      }
    });
  };

  const handleRollback = (entry: UiViewsHistoryEntry) => {
    if (isBusy()) return;
    void uiViewsStore.rollback(props.client, { scope: entry.scope, cwd: props.activeProjectCwd, snapshotId: entry.id }).then((res) => {
      if (res && mounted) droneToast.push({ title: zh() ? "已回滚自定义面板至所选快照" : "Restored custom panels snapshot", tone: "success" });
    });
  };

  return (
    <SettingsSectionCard
      testID={props.testID ?? "custom-panels-section"}
      title={zh() ? "科研面板与课题组分享" : "Research Panels & Lab Sharing"}
      subtitle={zh()
        ? "使用安全原生积木构建右边栏、独立分屏、首页与对话结果卡，支持脱敏导出 .drone-view.json 与 20 版回滚。"
        : "Pin safe native research cards across Inspector, Dock, Home, and Chat with scrubbed .drone-view.json sharing."}
      trailing={<InlineCount count={enabledViews().length} size="dense" />}
    >
      <If when={Boolean(uiViewsStore.error())}>
        <InlineBanner
          testID="custom-panels-error-banner" tone="err" title={uiViewsStore.error()!}
          actions={<V2Button variant="ghost" size="xs" onPress={() => uiViewsStore.clearError()}>{zh() ? "关闭" : "Dismiss"}</V2Button>}
        />
      </If>

      <ActiveCustomPanelsList
        views={enabledViews()} busy={isBusy()} safeMode={isSafeMode()}
        onOpenDock={(id) => openCustomViewInDock(workbenchWindowRegistry, id)}
        onExport={handleExport} onDelete={handleDelete} onToggleMount={handleToggleMount}
      />

      <View style={settingsDividerStyle()}>
        <BuiltinTemplatesList templates={templates()} enabledIds={enabledIds()} disabled={isBusy() || isSafeMode()} onEnable={handleEnableTemplate} />
      </View>

      <View style={settingsDividerStyle()}>
        <CustomPanelImportPreview
          bundleText={bundleText()} onChangeBundleText={(v) => bundleText.set(v)}
          preview={importPreview()} exported={exportedBundle()} disabled={isBusy() || isSafeMode()}
          onPreview={handlePreviewImport} onApplyImport={handleApplyImport}
          onCancelPreview={() => importPreview.set(null)} onDismissExport={() => exportedBundle.set(null)}
        />
      </View>

      <If when={history().length > 0}>
        <View style={settingsDividerStyle()}>
          <Fold
            testID="custom-panels-history-fold"
            borderless={true}
            hideCaret={true}
            open={historyOpen()}
            onToggle={(next) => historyOpen.set(next)}
            leading={<UiIcon name={historyOpen() ? "chevron-down" : "chevron-right"} size={14} color={palette().inkMuted} strokeWidth={1.7} />}
            summary={zh() ? "面板版本历史（支持 20 版回滚）" : "Panel Revision History (20 snapshots)"}
            trailing={<InlineCount count={history().length} size="dense" />}
          >
            <View style={{ gap: SPACE.xs }}>
              <Each of={history()} key={(h) => `${h.scope}:${h.id}`}>
                {(entry) => (
                  <View testID={`custom-panels-history-${entry().id}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border }}>
                    <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {entry().summary}
                      </Text>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {`${entry().scope} · ${entry().timestamp.slice(0, 19).replace("T", " ")}`}
                      </Text>
                    </View>
                    <V2Button testID={`custom-panels-rollback-${entry().id}`} variant="ghost" size="xs" disabled={isBusy()} onPress={() => handleRollback(entry())}>
                      {zh() ? "回滚" : "Rollback"}
                    </V2Button>
                  </View>
                )}
              </Each>
            </View>
          </Fold>
        </View>
      </If>
    </SettingsSectionCard>
  );
}
