import { Text, View } from "nsh";
import { Toggle, ToggleGroup } from "nsh/base";
import type { UiSpecMountSlot, UiSpecV1, UiViewRecord } from "../../client";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { InlineCount, MetaTag, UiIcon, V2Button } from "../../primitives";
import { accentSoft, CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { mountLabel } from "./CustomPanelImportPreview";

const ALL_MOUNTS: readonly UiSpecMountSlot[] = ["inspector", "dock", "home", "inline"];

export function ActiveCustomPanelsList(props: {
  readonly views: readonly UiViewRecord[];
  readonly busy: boolean;
  readonly safeMode: boolean;
  readonly onOpenDock: (viewId: string) => void;
  readonly onExport: (viewId: string) => void;
  readonly onDelete: (rec: UiViewRecord) => void;
  readonly onToggleMount: (rec: UiViewRecord, slot: UiSpecMountSlot) => void;
}) {
  const zh = () => language() === "zh";
  return (
    <View style={{ gap: SPACE.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "已启用自定义面板" : "Active Custom Panels"}
        </Text>
        <InlineCount count={props.views.length} size="dense" />
      </View>
      <If when={props.views.length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
          {zh() ? "暂未启用自定义面板，可从下方一键添加内置生信模板或导入课题组分享文件。" : "No custom panels active yet. Enable a template below or import a .drone-view.json bundle."}
        </Text>
      </If>
      <Each of={props.views} key={(v) => `${v.scope}:${v.spec.id}`}>
        {(rec) => (
          <View
            testID={`custom-panel-row-${rec().spec.id}`}
            style={{
              borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border,
              backgroundColor: palette().canvas, paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, gap: SPACE.sm,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap" }}>
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0 }}>
                  <UiIcon name="dna" size={13} color={palette().primary} />
                  <Text style={{ flexShrink: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {rec().spec.title}
                  </Text>
                  <MetaTag style={{ alignSelf: "center" }}>
                    {rec().scope === "project" ? (zh() ? "项目" : "Project") : (zh() ? "全局" : "Global")}
                  </MetaTag>
                </View>
                <If when={Boolean(rec().spec.description)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                    {rec().spec.description ?? ""}
                  </Text>
                </If>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                <V2Button testID={`custom-panel-open-dock-${rec().spec.id}`} variant="ghost" size="xs" icon="external-link" disabled={props.safeMode} onPress={() => props.onOpenDock(rec().spec.id)}>
                  {zh() ? "分屏" : "Dock"}
                </V2Button>
                <V2Button testID={`custom-panel-export-${rec().spec.id}`} variant="ghost" size="xs" icon="upload" disabled={props.busy} onPress={() => props.onExport(rec().spec.id)}>
                  {zh() ? "导出" : "Export"}
                </V2Button>
                <V2Button testID={`custom-panel-delete-${rec().spec.id}`} variant="ghost" size="xs" icon="trash-2" disabled={props.busy || props.safeMode} onPress={() => props.onDelete(rec())}>
                  {zh() ? "删除" : "Delete"}
                </V2Button>
              </View>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                {zh() ? "挂载槽位：" : "Mounts:"}
              </Text>
              <ToggleGroup
                axis="horizontal"
                testID={`custom-panel-mounts-${rec().spec.id}`}
                accessibilityLabel={zh() ? "面板挂载槽位" : "Panel mount slots"}
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}
              >
                <Each of={ALL_MOUNTS} key={(slot) => slot}>
                  {(slot) => {
                    const active = () => rec().spec.mounts.includes(slot());
                    const isDisabled = () => props.busy || props.safeMode;
                    return (
                      <Toggle
                        testID={`custom-panel-mount-${rec().spec.id}-${slot()}`}
                        pressed={active()}
                        disabled={isDisabled()}
                        onChange={() => props.onToggleMount(rec(), slot())}
                        style={{
                          height: CONTROL_HEIGHT.xs,
                          paddingHorizontal: SPACE.mdOptical,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: active() ? palette().primary : palette().border,
                          backgroundColor: active() ? accentSoft() : palette().surface,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: SPACE.xs,
                          opacity: isDisabled() ? 0.45 : 1,
                          ...motionTransition("colors, transform", "micro"),
                        }}
                        activeStyle={isDisabled() ? undefined : { transform: [{ scale: 0.97 }] }}
                        focusVisibleStyle={isDisabled() ? undefined : focusRingStyle()}
                        hoverStyle={isDisabled() ? undefined : active() ? { opacity: 0.92 } : { backgroundColor: palette().surfaceHover }}
                      >
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.xs,
                            fontWeight: active() ? "600" : "500",
                            color: active() ? palette().primary : palette().inkMuted,
                          }}
                        >
                          {mountLabel(slot(), zh())}
                        </Text>
                      </Toggle>
                    );
                  }}
                </Each>
              </ToggleGroup>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

export function BuiltinTemplatesList(props: {
  readonly templates: readonly UiSpecV1[];
  readonly enabledIds: ReadonlySet<string>;
  readonly disabled: boolean;
  readonly onEnable: (tpl: UiSpecV1) => void;
}) {
  const zh = () => language() === "zh";
  return (
    <View style={{ gap: SPACE.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "内置生信科研模板" : "Built-in Bioinformatics Templates"}
        </Text>
        <InlineCount count={props.templates.length} size="dense" />
      </View>
      <Each of={props.templates} key={(t) => t.id}>
        {(tpl) => {
          const added = () => props.enabledIds.has(tpl().id);
          return (
            <View
              testID={`custom-panel-template-${tpl().id}`}
              style={{
                flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                gap: SPACE.md, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm,
                borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                  {tpl().title}
                </Text>
                <If when={Boolean(tpl().description)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {tpl().description ?? ""}
                  </Text>
                </If>
              </View>
              <If
                when={!added()}
                else={<MetaTag tone="ok" style={{ alignSelf: "center" }} testID={`custom-panel-template-added-${tpl().id}`}>{zh() ? "已启用" : "Enabled"}</MetaTag>}
              >
                <V2Button testID={`custom-panel-enable-template-${tpl().id}`} variant="secondary" size="xs" disabled={props.disabled} onPress={() => props.onEnable(tpl())}>
                  {zh() ? "一键启用" : "Enable"}
                </V2Button>
              </If>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
