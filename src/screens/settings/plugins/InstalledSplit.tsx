import { Scroll, Text, View } from "nsh";
import { InsetScrollArea, PressableRow, SlidingTabBar, UiIcon, V2Button } from "../../../primitives";
import { editorialTitleStyle, palette, RADIUS, SPACE, SPLIT_PANE_GEOMETRY } from "../../../theme";
import { ResourceIndexRow } from "../ResourceIndexRow";
import { PluginTabAccounts } from "./Accounts";
import { grow, HUB_LAYOUT, Install, Mark, note, resolvePromptViewer, row, stats, type, wrap } from "./HubParts";
import { PluginTabs } from "./PluginTabs";
import { copy, local } from "./strings-plugins";
import type { DetailTab, SciencePackDetail } from "./types";
import type { HubProps, PackProps } from "./use-plugin-hub-state";

export function InstalledSplit(props: HubProps) {
  const hub = props.hub;
  const needsAttention = (p: SciencePackDetail) => hub.paused(p) || hub.missingRequiredAccount(p);
  const group = (p: SciencePackDetail) => needsAttention(p) ? 1 : p.recent ? 0 : 2;
  const activeGroupCount = () => [0, 1, 2].filter(i => hub.index().some(p => group(p) === i)).length;
  return <View style={{ ...grow, flexDirection: "row" }}>
    <If when={hub.split() || !hub.detail()}>
      <View style={{ width: hub.split() ? SPLIT_PANE_GEOMETRY.sidebar.default : "100%", backgroundColor: palette().surface,
        borderRightWidth: hub.split() ? 1 : 0, borderRightColor: palette().border }}>
        <InsetScrollArea contentStyle={{ padding: SPACE.md, gap: SPACE.xl }}>
          <Each of={[0, 1, 2]}>{i => <If when={hub.index().some(p => group(p) === i())}>
            <View style={{ gap: SPACE.xs }}>
              <If when={activeGroupCount() > 1}>
                <View style={{ padding: SPACE.sm }}><Text style={type("xs", palette().inkMuted, true)}>
                  {[copy("recent"), copy("needsAttention"), copy("other")][i()]}
                </Text></View>
              </If>
              <Each of={hub.index().filter(p => group(p) === i())} key={p => p.id}>{p => {
                const hasUpdate = () => Boolean(hub.updateInfoFor(p())?.updateAvailable);
                const metaText = () =>
                  hub.paused(p()) ? copy("review") : hub.missingRequiredAccount(p()) ? copy("connect") : hasUpdate() ? copy("updateAvailableBadge") : undefined;
                return <ResourceIndexRow name={local(p().name)} selected={hub.current()?.id === p().id} selectTestID={"index-" + p().id}
                  dotTone={needsAttention(p()) ? "warn" : "ok"}
                  meta={metaText()}
                  metaTone={needsAttention(p()) ? "warn" : "accent"} onSelect={() => hub.open(p().id)} />;
              }}</Each>
            </View>
          </If>}</Each>
          <If when={!hub.index().length}><Text style={note()}>{copy("noMatchingInstallations")}</Text></If>
          <V2Button variant="ghost" onPress={() => hub.go("discover")}>{copy("discoverMore")}</V2Button>
        </InsetScrollArea>
      </View>
    </If>
    <If when={hub.split() || hub.detail()}>
      <Each of={hub.current() ? [hub.current()!] : []} key={p => p.id}>{p => <PluginDetail pack={p()} hub={hub} />}</Each>
    </If>
  </View>;
}

function PluginDetail(props: PackProps) {
  const hub = props.hub;
  const tabs = (): { id: DetailTab; label: string; testID: string }[] => [
    { id: "overview", label: copy("overview"), testID: "tab-overview" },
    { id: "accounts", label: copy("accountsLabel"), testID: "tab-accounts" },
    { id: "skills", label: "Skill", testID: "tab-skills" },
    { id: "mcp", label: "MCP", testID: "tab-mcp" },
    { id: "permissions", label: copy("permissions"), testID: "tab-permissions" },
    { id: "ui", label: copy("views"), testID: "tab-ui" },
  ];
  return <View style={grow} testID="plugin-detail">
    <View
      testID="plugin-detail-sticky-header"
      style={{
        paddingHorizontal: hub.inset(),
        paddingTop: hub.split() ? SPACE.lg : SPACE.sm,
        paddingBottom: SPACE.md,
        gap: SPACE.md,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        backgroundColor: palette().canvas,
      }}
    >
      <If when={!hub.split()}>
        <View style={{ alignItems: "flex-start" }}>
          <V2Button icon="chevron-left" variant="ghost" testID="back-index" touchSlop onPress={() => hub.detail.set(false)}>
            {copy("backToInstalled")}
          </V2Button>
        </View>
      </If>
      <View style={{ ...wrap, gap: SPACE.md }}>
        <Mark index={props.pack.icon} size={hub.compact() ? 40 : 48} />
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: SPACE.xs }}>
          <Text style={{ ...editorialTitleStyle("xl"), color: palette().ink }}>{local(props.pack.name)}</Text>
          <Text style={note()}>{local(props.pack.description)}</Text>
        </View>
        <If when={Boolean(hub.updateInfoFor(props.pack)?.updateAvailable)}>
          <V2Button
            testID={`preview-update-${props.pack.id}`}
            size="sm"
            touchSlop
            variant="primary"
            onPress={() => hub.updatePreviewTarget.set(props.pack)}
          >
            {copy("previewUpdateBtn")}
          </V2Button>
        </If>
        <Install hub={hub} pack={props.pack} />
        <V2Button icon="more-horizontal" iconOnly variant="ghost" touchSlop accessibilityLabel={copy("managePlugins")}
          onPress={() => hub.menu.set("options")} />
      </View>
      <Scroll horizontal scrollbar={false} style={{ height: 40, flexGrow: 0 }} contentStyle={row}>
        <SlidingTabBar size="md" value={hub.tab()} tabs={tabs()} onChange={hub.tab.set} ariaLabel={copy("pluginDetails")} />
      </Scroll>
    </View>
    <InsetScrollArea contentStyle={{ padding: hub.inset(), gap: SPACE.xl }}>
      <If when={hub.tab() === "overview"}>
        <PluginPromptStrip hub={hub} pack={props.pack} />
      </If>
      <If when={hub.tab() === "accounts"}><PluginTabAccounts hub={hub} pack={props.pack} /></If>
      <PluginTabs hub={hub} pack={props.pack} />
    </InsetScrollArea>
  </View>;
}

function PluginPromptStrip(props: PackProps) {
  const hub = props.hub;
  const stack = () => hub.size() - (hub.split() ? SPLIT_PANE_GEOMETRY.sidebar.default : 0) < HUB_LAYOUT.heroStackWidth;
  const sourceLabel = () => props.pack.sourceLabel || (props.pack.id === "workspace" ? "Drone Connectors" : "builtin");
  const promptEntries = () =>
    props.pack.promptItems?.length
      ? props.pack.promptItems
      : props.pack.prompts.map((text) => ({ text, viewId: resolvePromptViewer(props.pack, local(text)) }));
  return <View style={{ gap: SPACE.lg }}>
    <Text style={type("sm", palette().inkMuted, true)}>
      {props.pack.installed
        ? (hub.projectName() ? `${copy("startProjectConversation")} · ${hub.projectName()}` : copy("startProjectConversation"))
        : copy("addToUseTheseExamples")}
    </Text>
    <View style={{ flexDirection: stack() ? "column" : "row", gap: SPACE.md }}>
      <Each of={promptEntries()}>{(item, i) =>
        <PressableRow testID={"prompt-" + i()} disabled={!props.pack.installed}
          onPress={() => hub.launch(local(item().text), item().viewId ?? resolvePromptViewer(props.pack, local(item().text)))}
          style={{ flex: stack() ? undefined : 1, padding: SPACE.lg, gap: SPACE.sm, borderRadius: RADIUS.avatar, backgroundColor: palette().surface }}>
          <View style={{ ...row, justifyContent: "space-between" }}>
            <Text style={type("xs", palette().primary, true)}>{"0" + (i() + 1)}</Text>
            <UiIcon name="external-link" size={14} color={palette().primary} />
          </View>
          <Text style={{ ...type(), lineHeight: 22 }}>{local(item().text)}</Text>
        </PressableRow>}
      </Each>
    </View>
    <View style={{ ...wrap, gap: SPACE.sm }}>
      <Text style={note()}>{"v" + props.pack.version}</Text>
      <Text style={note()}>·</Text>
      <Text style={note()}>{props.pack.license}</Text>
      <Text style={note()}>·</Text>
      <Text style={note()}>{sourceLabel()}</Text>
      <Text style={note()}>·</Text>
      <Text style={note()}>{stats(props.pack)}</Text>
    </View>
  </View>;
}
