import { cleanup, effect, Text, untracked, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { DroneClient, UiNavRouteTarget } from "../../client";
import { language } from "../../i18n";
import { InlineCount, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { UiSpecRenderer, uiViewsStore, type UiSpecActionHost } from "../../ui-custom";

export interface HomeCustomPanelsSectionProps {
  readonly client?: DroneClient;
  readonly active?: boolean;
  readonly projectCwd?: string;
  readonly compact?: boolean;
  readonly onSendPrompt?: (prompt: string, autoSend?: boolean) => void;
  readonly onOpenRoute?: (route: UiNavRouteTarget) => void;
  readonly onOpenFile?: (relativePath: string) => void;
  readonly onRunSkill?: (skillSlug: string, args?: string) => void;
  readonly onOpenInDock?: (viewId: string) => void;
  readonly testID?: string;
}

/**
 * Optional Home Screen declarative research panels slot (`home`):
 * Renders ZERO footprint when 0 home panels are enabled or when Safe Mode is active,
 * preserving the minimalist editorial Home Screen intact.
 */
export function HomeCustomPanelsSection(props: HomeCustomPanelsSectionProps) {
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
  const homeViews = () => (suppressed() ? [] : uiViewsStore.viewsForMount("home"));

  const actionHost: UiSpecActionHost = {
    onSendPrompt: props.onSendPrompt,
    onOpenRoute: props.onOpenRoute,
    onOpenFile: props.onOpenFile,
    onRunSkill: props.onRunSkill,
  };

  return (
    <If when={homeViews().length > 0}>
      <View
        testID={props.testID ?? "home-custom-panels-section"}
        style={{ width: "100%", maxWidth: 720, gap: SPACE.md, paddingTop: SPACE.xs }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon name="sliders" size={13} color={palette().inkMuted} strokeWidth={1.7} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {zh() ? "首页科研面板" : "Home Research Panels"}
            </Text>
          </View>
          <InlineCount count={homeViews().length} size="dense" />
        </View>

        <View style={{ gap: SPACE.md }}>
          <Each of={homeViews()} key={(rec) => rec.spec.id}>
            {(rec) => (
              <View
                testID={`home-custom-panel-${rec().spec.id}`}
                style={{
                  borderRadius: RADIUS.panel,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().paperTint,
                  paddingHorizontal: SPACE.lg,
                  paddingVertical: SPACE.md,
                  gap: SPACE.mdOptical,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                    <Text style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {rec().spec.title}
                    </Text>
                    <If when={Boolean(rec().spec.description)}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {rec().spec.description ?? ""}
                      </Text>
                    </If>
                  </View>
                  <If when={Boolean(props.onOpenInDock)}>
                    <V2Button
                      testID={`home-custom-panel-dock-${rec().spec.id}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => props.onOpenInDock?.(rec().spec.id)}
                    >
                      {zh() ? "分屏打开" : "Open split"}
                    </V2Button>
                  </If>
                </View>

                <UiSpecRenderer
                  testID={`home-custom-panel-renderer-${rec().spec.id}`}
                  spec={rec().spec}
                  compact={props.compact}
                  active={props.active}
                  actionHost={actionHost}
                  onDisable={() => uiViewsStore.hideViewLocally(rec().spec.id)}
                />
              </View>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}
