import { cleanup, effect, Text, untracked, View } from "nsh";
import { uiOverridesStore } from "../app/ui-overrides-store";
import type { DroneClient, UiNavRouteTarget } from "../client";
import { language } from "../i18n";
import { EmptyState, InlineBanner, InsetScrollArea, MetaTag, UiIcon, V2Button } from "../primitives";
import { panelKeyFor } from "../screens/shell/panel-registry";
import { focusPanelKey, insertPanelKey, layoutHasPanelKey } from "../screens/shell/window-layout-ops";
import type { WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { palette, SPACE, TYPOGRAPHY } from "../theme";
import type { UiSpecActionHost } from "./ui-spec-actions";
import { UiSpecRenderer } from "./ui-spec-renderer";
import { uiViewsStore } from "./ui-views-store";

const SAFE_VIEW_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

/** Opens or focuses `custom-view:<viewId>` as an independent split/tab in the workbench DockArea. */
export function openCustomViewInDock(
  registry: WorkbenchWindowRegistry,
  viewId: string,
): "focused-secondary" | "focused-main" | "opened-right" | null {
  const clean = viewId.trim();
  if (!SAFE_VIEW_ID_RE.test(clean) || uiOverridesStore.safeMode() || uiViewsStore.safeMode()) return null;
  const panelKey = panelKeyFor("custom-view", clean);
  const owner = registry.ownerOf(panelKey);
  if (owner && owner !== "main") {
    registry.focusOrRevealPanel(panelKey);
    return "focused-secondary";
  }
  const layout = registry.mainLayout();
  if (owner === "main" || layoutHasPanelKey(layout, panelKey)) {
    registry.setMainLayout(focusPanelKey(layout, panelKey));
    return "focused-main";
  }
  registry.setMainLayout(insertPanelKey(layout, panelKey, "right"));
  return "opened-right";
}

export interface CustomViewDockPanelProps {
  readonly viewId: string;
  readonly client: DroneClient;
  readonly active?: boolean;
  readonly projectCwd?: string;
  readonly onSendPrompt?: (prompt: string, autoSend?: boolean) => void;
  readonly onOpenRoute?: (route: UiNavRouteTarget) => void;
  readonly onOpenFile?: (relativePath: string) => void;
  readonly onRunSkill?: (skillSlug: string, args?: string) => void;
  readonly onOpenSettings?: () => void;
  readonly testID?: string;
}

/**
 * Independent DockArea panel host (`custom-view:<id>`):
 * Supports side-by-side split view, tab stacking, and tear-off windows with full error isolation.
 */
export function CustomViewDockPanel(props: CustomViewDockPanelProps) {
  const zh = () => language() === "zh";

  effect(() => {
    if (props.active === false || uiOverridesStore.safeMode()) return;
    const client = props.client;
    const cwd = props.projectCwd;
    const vid = props.viewId;
    let cancelled = false;
    const unsub = uiViewsStore.subscribe(client, () => props.projectCwd);
    cleanup(() => { cancelled = true; unsub(); });
    if (untracked(() => !uiViewsStore.findViewById(vid) && !uiViewsStore.loading())) {
      queueMicrotask(() => { if (!cancelled) void uiViewsStore.load(client, cwd); });
    }
  });

  const isSafeMode = () => uiOverridesStore.safeMode() || uiViewsStore.safeMode();
  const record = () => uiViewsStore.findViewById(props.viewId, true);

  const actionHost: UiSpecActionHost = {
    onSendPrompt: props.onSendPrompt,
    onOpenRoute: props.onOpenRoute,
    onOpenFile: props.onOpenFile,
    onRunSkill: props.onRunSkill,
  };

  return (
    <View
      testID={props.testID ?? `dock-custom-view-${props.viewId}`}
      style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().canvas }}
    >
      <If when={isSafeMode()}>
        <View style={{ padding: SPACE.xl }}>
          <InlineBanner
            testID={`dock-custom-view-safemode-${props.viewId}`}
            tone="warn"
            title={zh() ? "安全模式已暂停自定义科研面板" : "Custom research panels paused in Safe Mode"}
          >
            {zh() ? "退出安全模式后将恢复显示此面板。" : "Exit Safe Mode to restore this panel."}
          </InlineBanner>
        </View>
      </If>

      <If when={!isSafeMode() && record() === null}>
        <EmptyState
          testID={`dock-custom-view-empty-${props.viewId}`}
          title={zh() ? `未找到科研面板：${props.viewId}` : `Research panel not found: ${props.viewId}`}
          hint={zh() ? "该面板可能已被删除或尚未在当前项目中启用。" : "The panel may have been removed or is not enabled in this workspace."}
          action={
            <V2Button variant="secondary" size="sm" onPress={() => void uiViewsStore.load(props.client, props.projectCwd)}>
              {zh() ? "重新加载" : "Reload"}
            </V2Button>
          }
        />
      </If>

      <If when={!isSafeMode() && record() !== null}>
        {() => {
          const rec = record()!;
          return (
            <InsetScrollArea
              testID={`dock-custom-view-scroll-${props.viewId}`}
              edgeFade="both"
              contentStyle={{ paddingHorizontal: SPACE.xl, paddingVertical: SPACE.lg, gap: SPACE.lg, maxWidth: 880, width: "100%", alignSelf: "center" }}
            >
              <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: SPACE.md, paddingBottom: SPACE.md, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
                    <UiIcon name="dna" size={16} color={palette().primary} strokeWidth={1.7} />
                    <Text style={{ flexShrink: 1, minWidth: 0, fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {rec.spec.title}
                    </Text>
                    <MetaTag style={{ alignSelf: "center" }}>
                      {rec.builtin ? (zh() ? "内置模板" : "Template") : rec.scope === "project" ? (zh() ? "项目" : "Project") : (zh() ? "全局" : "Global")}
                    </MetaTag>
                  </View>
                  <If when={Boolean(rec.spec.description)}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
                      {rec.spec.description ?? ""}
                    </Text>
                  </If>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                  <V2Button
                    testID={`dock-custom-view-refresh-${props.viewId}`}
                    variant="ghost"
                    size="xs"
                    iconOnly
                    accessibilityLabel={zh() ? "刷新面板" : "Refresh panel"}
                    icon="refresh-cw"
                    onPress={() => void uiViewsStore.load(props.client, props.projectCwd)}
                  />
                  <If when={Boolean(props.onOpenSettings)}>
                    <V2Button
                      testID={`dock-custom-view-settings-${props.viewId}`}
                      variant="secondary"
                      size="xs"
                      onPress={props.onOpenSettings}
                    >
                      {zh() ? "管理面板" : "Manage"}
                    </V2Button>
                  </If>
                </View>
              </View>

              <UiSpecRenderer
                testID={`dock-custom-view-renderer-${props.viewId}`}
                spec={rec.spec}
                active={props.active}
                actionHost={actionHost}
                onDisable={() => uiViewsStore.hideViewLocally(rec.spec.id)}
              />
            </InsetScrollArea>
          );
        }}
      </If>
    </View>
  );
}
