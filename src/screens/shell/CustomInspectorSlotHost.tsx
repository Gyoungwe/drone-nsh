import { cleanup, effect, Text, untracked, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { DroneClient, UiNavRouteTarget } from "../../client";
import { language } from "../../i18n";
import { MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { UiSpecRenderer, uiViewsStore, type UiSpecActionHost } from "../../ui-custom";
import { InspectorSectionShell } from "./InspectorSectionShell";

export interface CustomInspectorSlotHostProps {
  readonly client?: DroneClient;
  readonly active?: boolean;
  readonly projectCwd?: string;
  readonly onSendPrompt?: (prompt: string, autoSend?: boolean) => void;
  readonly onOpenRoute?: (route: UiNavRouteTarget) => void;
  readonly onOpenFile?: (relativePath: string) => void;
  readonly onRunSkill?: (skillSlug: string, args?: string) => void;
  readonly onOpenInDock?: (viewId: string) => void;
  readonly onOpenSettings?: () => void;
  readonly testID?: string;
}

/**
 * Right Inspector custom declarative research cards slot (`inspector`):
 * Renders pinned L2 research panels inside `InspectorSectionShell` with refined
 * Quiet Monochrome spacing, quick refresh/manage actions, Dock pop-out, and local isolation.
 */
export function CustomInspectorSlotHost(props: CustomInspectorSlotHostProps) {
  const zh = () => language() === "zh";

  effect(() => {
    if (props.active === false || !props.client || uiOverridesStore.safeMode()) return;
    const client = props.client;
    const cwd = props.projectCwd;
    let cancelled = false;
    const unsub = uiViewsStore.subscribe(client, () => props.projectCwd);
    cleanup(() => { cancelled = true; unsub(); });
    if (untracked(() => uiViewsStore.views().length === 0 && !uiViewsStore.loading())) {
      queueMicrotask(() => { if (!cancelled) void uiViewsStore.load(client, cwd); });
    }
  });

  const suppressed = () => props.active === false || uiOverridesStore.safeMode() || uiViewsStore.safeMode();
  const pinnedViews = () => (suppressed() ? [] : uiViewsStore.viewsForMount("inspector"));
  const actionHost: UiSpecActionHost = {
    onSendPrompt: props.onSendPrompt, onOpenRoute: props.onOpenRoute,
    onOpenFile: props.onOpenFile, onRunSkill: props.onRunSkill,
  };

  const trailingActions = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs }}>
      <V2Button
        testID="inspector-custom-refresh-btn" variant="ghost" size="xs" iconOnly
        accessibilityLabel={zh() ? "刷新自定义科研面板" : "Refresh custom research panels"}
        icon="refresh-cw"
        onPress={() => { if (props.client) void uiViewsStore.load(props.client, props.projectCwd); }}
      />
      <If when={Boolean(props.onOpenSettings)}>
        <V2Button
          testID="inspector-custom-manage-btn" variant="ghost" size="xs" iconOnly
          accessibilityLabel={zh() ? "管理自定义科研面板" : "Manage custom research panels"}
          icon="sliders"
          onPress={props.onOpenSettings}
        />
      </If>
    </View>
  );

  return (
    <If when={pinnedViews().length > 0}>
      <InspectorSectionShell
        testID={props.testID ?? "inspector-custom-panels-section"}
        title={zh() ? "自定义科研面板" : "Custom Research Panels"}
        count={pinnedViews().length}
        trailing={trailingActions()}
        contentStyle={{ gap: SPACE.md }}
      >
        <Each of={pinnedViews()} key={(rec) => rec.spec.id}>
          {(rec) => (
            <View
              testID={`inspector-custom-card-${rec().spec.id}`}
              style={{
                borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border,
                backgroundColor: palette().canvas, paddingHorizontal: SPACE.md, paddingVertical: SPACE.md, gap: SPACE.mdOptical,
              }}
            >
              <View style={{ gap: SPACE.xs }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                    <UiIcon name="dna" size={13} color={palette().primary} strokeWidth={1.7} />
                    <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {rec().spec.title}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs, flexShrink: 0 }}>
                    <MetaTag style={{ alignSelf: "center" }}>{rec().scope === "project" ? (zh() ? "项目" : "Project") : (zh() ? "全局" : "Global")}</MetaTag>
                    <If when={Boolean(props.onOpenInDock)}>
                      <V2Button
                        testID={`inspector-custom-dock-${rec().spec.id}`} variant="ghost" size="xs" iconOnly
                        accessibilityLabel={zh() ? "在独立分屏面板打开" : "Open in Dock panel"}
                        icon="external-link"
                        onPress={() => props.onOpenInDock?.(rec().spec.id)}
                      />
                    </If>
                  </View>
                </View>
                <If when={Boolean(rec().spec.description)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                    {rec().spec.description ?? ""}
                  </Text>
                </If>
              </View>
              <UiSpecRenderer
                testID={`inspector-custom-renderer-${rec().spec.id}`}
                spec={rec().spec} compact={true} active={props.active}
                actionHost={actionHost} onDisable={() => uiViewsStore.hideViewLocally(rec().spec.id)}
              />
            </View>
          )}
        </Each>
      </InspectorSectionShell>
    </If>
  );
}
