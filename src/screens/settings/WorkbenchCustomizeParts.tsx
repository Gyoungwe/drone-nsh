import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type {
  HomeShortcutCard,
  UiHideableInspectorTab,
  UiHideableSidebarRoute,
  UiNavRouteTarget,
  UiOverridesHistoryEntry,
  UiSidebarRoute,
} from "../../client";
import { language } from "../../i18n";
import {
  Checkbox,
  fieldStyle,
  Fold,
  InlineCount,
  inputFocusStyle,
  MetaTag,
  Segmented,
  Select,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { isSidebarRouteHideable, isSidebarRouteLocked, moveSidebarRouteInOrder } from "../shell/sidebar-nav-overrides";
import { settingsInsetStyle } from "./SettingsSectionCard";

const ROUTE_LABELS: Readonly<Record<UiNavRouteTarget, { readonly zh: string; readonly en: string }>> = {
  home: { zh: "首页", en: "Home" },
  projects: { zh: "项目空间", en: "Projects" },
  knowledge: { zh: "知识库", en: "Knowledge" },
  literature: { zh: "文献书架", en: "Literature" },
  slides: { zh: "科研幻灯片", en: "Slides" },
  squadron: { zh: "蜂群与日程", en: "Squadron" },
  resources: { zh: "资源与技能", en: "Resources" },
  settings: { zh: "系统设置", en: "Settings" },
};

const INSPECTOR_TAB_LABELS: Readonly<Record<"overview" | UiHideableInspectorTab, { readonly zh: string; readonly en: string }>> = {
  overview: { zh: "总览", en: "Overview" },
  swarm: { zh: "蜂群", en: "Swarm" },
  links: { zh: "关联", en: "Links" },
  files: { zh: "文件", en: "Files" },
  compute: { zh: "算力", en: "Compute" },
  ledger: { zh: "账本", en: "Ledger" },
};

export function WorkbenchNavOverridesPart(props: {
  readonly routeOrder: readonly UiSidebarRoute[];
  readonly hiddenRoutes: readonly UiHideableSidebarRoute[];
  readonly hiddenInspectorTabs: readonly UiHideableInspectorTab[];
  readonly disabled?: boolean;
  readonly onUpdateSidebar: (next: { readonly routeOrder: readonly UiSidebarRoute[]; readonly hiddenRoutes: readonly UiHideableSidebarRoute[] }) => void;
  readonly onUpdateInspectorTabs: (hiddenTabs: readonly UiHideableInspectorTab[]) => void;
}) {
  const zh = () => language() === "zh";
  const isHiddenRoute = (id: UiSidebarRoute) => (props.hiddenRoutes as readonly string[]).includes(id);

  const toggleRoute = (id: UiSidebarRoute, visible: boolean) => {
    if (!isSidebarRouteHideable(id)) return;
    const set = new Set<UiHideableSidebarRoute>(props.hiddenRoutes);
    if (visible) set.delete(id as UiHideableSidebarRoute);
    else set.add(id as UiHideableSidebarRoute);
    props.onUpdateSidebar({ routeOrder: props.routeOrder, hiddenRoutes: [...set] });
  };

  const toggleInspectorTab = (tab: UiHideableInspectorTab, visible: boolean) => {
    const set = new Set<UiHideableInspectorTab>(props.hiddenInspectorTabs);
    if (visible) set.delete(tab);
    else set.add(tab);
    props.onUpdateInspectorTabs([...set]);
  };

  return (
    <View testID="customize-nav-section" style={{ gap: SPACE.sm }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
        {zh() ? "侧栏导航显隐与排序" : "Sidebar Visibility & Order"}
      </Text>
      <View style={settingsInsetStyle()}>
        <Each of={props.routeOrder} key={(r) => r}>
          {(route, idx) => {
            const locked = () => isSidebarRouteLocked(route()) || !isSidebarRouteHideable(route());
            const label = () => (zh() ? ROUTE_LABELS[route()].zh : ROUTE_LABELS[route()].en);
            return (
              <View
                testID={`customize-sidebar-row-${route()}`}
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
                  <Checkbox
                    testID={`customize-sidebar-toggle-${route()}`}
                    checked={!isHiddenRoute(route())}
                    disabled={Boolean(props.disabled) || locked()}
                    accessibilityLabel={label()}
                    onCheckedChange={(checked) => toggleRoute(route(), checked)}
                  />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{label()}</Text>
                  <If when={isSidebarRouteLocked(route())}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                      <UiIcon name="lock" size={11} color={palette().inkSubtle} strokeWidth={1.7} />
                      <MetaTag testID={`customize-locked-badge-${route()}`} framed={true}>
                        {zh() ? "固定" : "Locked"}
                      </MetaTag>
                    </View>
                  </If>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <V2Button
                    testID={`customize-sidebar-up-${route()}`}
                    variant="ghost"
                    size="xs"
                    iconOnly
                    disabled={Boolean(props.disabled) || idx() === 0}
                    accessibilityLabel={zh() ? `上移${label()}` : `Move ${label()} up`}
                    onPress={() => props.onUpdateSidebar({
                      routeOrder: moveSidebarRouteInOrder(props.routeOrder, route(), -1),
                      hiddenRoutes: props.hiddenRoutes,
                    })}
                  >
                    <UiIcon name="chevron-up" size={13} color={palette().inkMuted} />
                  </V2Button>
                  <V2Button
                    testID={`customize-sidebar-down-${route()}`}
                    variant="ghost"
                    size="xs"
                    iconOnly
                    disabled={Boolean(props.disabled) || idx() === props.routeOrder.length - 1}
                    accessibilityLabel={zh() ? `下移${label()}` : `Move ${label()} down`}
                    onPress={() => props.onUpdateSidebar({
                      routeOrder: moveSidebarRouteInOrder(props.routeOrder, route(), 1),
                      hiddenRoutes: props.hiddenRoutes,
                    })}
                  >
                    <UiIcon name="chevron-down" size={13} color={palette().inkMuted} />
                  </V2Button>
                </View>
              </View>
            );
          }}
        </Each>
        <View
          testID="customize-sidebar-row-settings"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: SPACE.xs,
            borderTopWidth: 1,
            borderTopColor: palette().border,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <Checkbox testID="customize-sidebar-toggle-settings" checked={true} disabled={true} accessibilityLabel={zh() ? "系统设置" : "Settings"} onCheckedChange={() => {}} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{zh() ? "系统设置" : "Settings"}</Text>
            <UiIcon name="lock" size={11} color={palette().inkSubtle} strokeWidth={1.7} />
            <MetaTag testID="customize-locked-badge-settings" framed={true}>{zh() ? "固定" : "Locked"}</MetaTag>
          </View>
        </View>
      </View>

      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, paddingTop: SPACE.xs }}>
        {zh() ? "右栏工作台页签" : "Right Inspector Tabs"}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.md }}>
        <View testID="customize-inspector-tab-overview" style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
          <Checkbox checked={true} disabled={true} accessibilityLabel={zh() ? "总览" : "Overview"} onCheckedChange={() => {}} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{zh() ? "总览" : "Overview"}</Text>
          <UiIcon name="lock" size={11} color={palette().inkSubtle} strokeWidth={1.7} />
        </View>
        <Each of={["swarm", "links", "files", "compute", "ledger"] as readonly UiHideableInspectorTab[]} key={(tab) => tab}>
          {(tab) => {
            const label = () => (zh() ? INSPECTOR_TAB_LABELS[tab()].zh : INSPECTOR_TAB_LABELS[tab()].en);
            return (
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                <Checkbox
                  testID={`customize-inspector-toggle-${tab()}`}
                  checked={!props.hiddenInspectorTabs.includes(tab())}
                  disabled={Boolean(props.disabled)}
                  accessibilityLabel={label()}
                  onCheckedChange={(checked) => toggleInspectorTab(tab(), checked)}
                />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{label()}</Text>
              </View>
            );
          }}
        </Each>
      </View>
    </View>
  );
}

export function WorkbenchHomeCardsPart(props: {
  readonly cards: readonly HomeShortcutCard[];
  readonly disabled?: boolean;
  readonly onChangeCards: (next: readonly HomeShortcutCard[]) => void;
}) {
  const zh = () => language() === "zh";
  const titleDraft = signal("");
  const kindDraft = signal<"prefill_prompt" | "open_route" | "run_skill">("prefill_prompt");
  const targetDraft = signal("");
  const routeDraft = signal<UiNavRouteTarget>("literature");

  const handleAdd = () => {
    if (props.cards.length >= 6) return;
    const title = titleDraft().trim();
    if (!title) return;
    const kind = kindDraft();
    const target = targetDraft().trim();
    if (kind !== "open_route" && !target) return;
    const id = `card-${Date.now().toString(36)}-${props.cards.length + 1}`;
    const action: HomeShortcutCard["action"] =
      kind === "open_route"
        ? { kind: "open_route", route: routeDraft() }
        : kind === "run_skill"
          ? { kind: "run_skill", skillSlug: target }
          : { kind: "prefill_prompt", prompt: target };
    const subtitle =
      kind === "open_route"
        ? (zh() ? `快速打开 ${ROUTE_LABELS[routeDraft()].zh}` : `Open ${ROUTE_LABELS[routeDraft()].en}`)
        : target.slice(0, 80);
    props.onChangeCards([...props.cards, { id, title, subtitle, icon: kind === "run_skill" ? "sliders" : kind === "open_route" ? "layers" : "message-square", action }]);
    titleDraft.set("");
    targetDraft.set("");
  };

  const moveCard = (index: number, dir: -1 | 1) => {
    const next = [...props.cards];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    props.onChangeCards(next);
  };

  const removeCard = (id: string) => props.onChangeCards(props.cards.filter((c) => c.id !== id));

  return (
    <View testID="customize-home-cards-section" style={{ gap: SPACE.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "首页自定义快捷卡（最多 6 张）" : "Home Shortcut Cards (max 6)"}
        </Text>
        <InlineCount count={props.cards.length} size="dense" />
      </View>

      <If when={props.cards.length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
          {zh() ? "默认 0 张时不占首页空间，保持现有极简科研首页不变。" : "0 cards by default keeps the minimal Home screen unchanged."}
        </Text>
      </If>

      <If when={props.cards.length > 0}>
        <View style={settingsInsetStyle()}>
          <Each of={props.cards} key={(c) => c.id}>
            {(card, idx) => (
              <View
                testID={`customize-home-card-row-${card().id}`}
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, numberOfLines: 1 }}>
                    {card().title}
                  </Text>
                  <If when={Boolean(card().subtitle)}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1 }}>
                      {card().subtitle ?? ""}
                    </Text>
                  </If>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <V2Button testID={`customize-card-up-${card().id}`} variant="ghost" size="xs" iconOnly disabled={Boolean(props.disabled) || idx() === 0} accessibilityLabel={zh() ? "上移快捷卡" : "Move card up"} onPress={() => moveCard(idx(), -1)}>
                    <UiIcon name="chevron-up" size={13} color={palette().inkMuted} />
                  </V2Button>
                  <V2Button testID={`customize-card-down-${card().id}`} variant="ghost" size="xs" iconOnly disabled={Boolean(props.disabled) || idx() === props.cards.length - 1} accessibilityLabel={zh() ? "下移快捷卡" : "Move card down"} onPress={() => moveCard(idx(), 1)}>
                    <UiIcon name="chevron-down" size={13} color={palette().inkMuted} />
                  </V2Button>
                  <V2Button testID={`customize-card-del-${card().id}`} variant="ghost" size="xs" iconOnly disabled={Boolean(props.disabled)} accessibilityLabel={zh() ? "删除快捷卡" : "Delete card"} onPress={() => removeCard(card().id)}>
                    <UiIcon name="trash-2" size={13} color={palette().destructive} />
                  </V2Button>
                </View>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={props.cards.length < 6}>
        <View style={settingsInsetStyle()}>
          <Segmented<"prefill_prompt" | "open_route" | "run_skill">
            testID="customize-card-kind-seg"
            label={zh() ? "快捷卡动作类型" : "Shortcut action type"}
            value={kindDraft()}
            onChange={(v) => kindDraft.set(v)}
            options={[
              { value: "prefill_prompt", label: zh() ? "预填提示词" : "Prompt" },
              { value: "open_route", label: zh() ? "页面跳转" : "Open View" },
              { value: "run_skill", label: zh() ? "运行技能" : "Run Skill" },
            ]}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" }}>
            <Input
              testID="customize-card-title-input"
              accessibilityLabel={zh() ? "快捷卡标题" : "Shortcut title"}
              value={titleDraft()}
              placeholder={zh() ? "标题，例如：RNA-seq 质控核查" : "Title, e.g. RNA-seq QC Check"}
              onChange={(e) => titleDraft.set(e.value)}
              focusVisibleStyle={inputFocusStyle()}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 150 }}
            />
            <If when={kindDraft() === "open_route"}>
              <Select
                testID="customize-card-route-select"
                label={zh() ? "目标页面" : "Target route"}
                size="sm"
                value={routeDraft()}
                onChange={(v) => routeDraft.set(v as UiNavRouteTarget)}
                options={(Object.keys(ROUTE_LABELS) as UiNavRouteTarget[]).map((k) => ({
                  value: k,
                  label: zh() ? ROUTE_LABELS[k].zh : ROUTE_LABELS[k].en,
                }))}
              />
            </If>
            <If when={kindDraft() !== "open_route"}>
              <Input
                testID="customize-card-target-input"
                accessibilityLabel={kindDraft() === "run_skill" ? (zh() ? "技能标识" : "Skill slug") : (zh() ? "预设提示词" : "Prompt text")}
                value={targetDraft()}
                placeholder={kindDraft() === "run_skill" ? (zh() ? "技能名称，例如：citation-check" : "Skill slug") : (zh() ? "点击后预填的科研提示词" : "Research prompt to prefill")}
                onChange={(e) => targetDraft.set(e.value)}
                focusVisibleStyle={inputFocusStyle()}
                style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 2, minWidth: 180 }}
              />
            </If>
            <V2Button testID="customize-card-add-btn" variant="secondary" size="sm" disabled={Boolean(props.disabled)} onPress={handleAdd}>
              {zh() ? "添加" : "Add"}
            </V2Button>
          </View>
        </View>
      </If>
    </View>
  );
}

export function WorkbenchHistoryPart(props: {
  readonly history: readonly UiOverridesHistoryEntry[];
  readonly disabled?: boolean;
  readonly onRollback: (entry: UiOverridesHistoryEntry) => void;
}) {
  const zh = () => language() === "zh";
  const formatTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  return (
    <Fold
      testID="customize-history-fold"
      summary={zh() ? "版本历史（最近 20 个快照）" : "Version History (Last 20 Snapshots)"}
      trailing={<InlineCount count={props.history.length} size="dense" />}
      defaultOpen={props.history.length > 0 && props.history.length <= 4}
    >
      <If when={props.history.length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
          {zh() ? "每次修改外观或布局都会自动生成可回滚快照。" : "Every customization automatically saves a restorable snapshot."}
        </Text>
      </If>
      <If when={props.history.length > 0}>
        <View style={{ gap: SPACE.xs }}>
          <Each of={props.history.slice(0, 20)} key={(item) => item.id}>
            {(entry) => (
              <View
                testID={`customize-history-row-${entry().id}`}
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.xs }}
              >
                <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {formatTime(entry().timestamp)}
                  </Text>
                  <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {entry().summary || (zh() ? "工作台配置快照" : "Workbench snapshot")}
                  </Text>
                </View>
                <V2Button
                  testID={`customize-rollback-${entry().id}`}
                  variant="ghost"
                  size="xs"
                  disabled={Boolean(props.disabled)}
                  onPress={() => props.onRollback(entry())}
                >
                  {zh() ? "回滚" : "Restore"}
                </V2Button>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Fold>
  );
}
