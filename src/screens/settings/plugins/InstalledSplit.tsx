import { Scroll, Text, View } from "nsh";
import { InsetScrollArea, PressableRow, SlidingTabBar, V2Button } from "../../../primitives";
import { editorialTitleStyle, palette, RADIUS, SPACE, SPLIT_PANE_GEOMETRY } from "../../../theme";
import { ResourceIndexRow } from "../ResourceIndexRow";
import { PluginTabAccounts } from "./Accounts";
import { grow, Install, Mark, note, row, stats, type, wrap } from "./HubParts";
import { PluginTabs } from "./PluginTabs";
import { local, copy } from "./strings-plugins";
import type { DetailTab, SciencePackDetail } from "./types";
import type { HubProps, PackProps } from "./use-plugin-hub-state";

export function InstalledSplit(props: HubProps) {
  const hub = props.hub;
  const group = (p: SciencePackDetail) => hub.paused(p) ? 1 : p.recent ? 0 : 2;
  return <View style={{ ...grow, flexDirection: "row" }}>
    <If when={hub.split() || !hub.detail()}>
      <View style={{ width: hub.split() ? SPLIT_PANE_GEOMETRY.sidebar.default : "100%", backgroundColor: palette().surface,
        borderRightWidth: hub.split() ? 1 : 0, borderRightColor: palette().border }}>
        <InsetScrollArea contentStyle={{ padding: SPACE.md, gap: SPACE.xl }}>
          <Each of={[0, 1, 2]}>{i => <If when={hub.index().some(p => group(p) === i())}>
            <View style={{ gap: SPACE.xs }}>
              <View style={{ padding: SPACE.sm }}><Text style={type("xs", palette().inkMuted, true)}>
                {[copy("recent"), copy("needsAttention"), copy("other")][i()]}
              </Text></View>
              <Each of={hub.index().filter(p => group(p) === i())} key={p => p.id}>{p =>
                <ResourceIndexRow name={local(p().name)} selected={hub.current()?.id === p().id} selectTestID={"index-" + p().id}
                  dotTone={hub.paused(p()) ? "warn" : "ok"} meta={hub.paused(p()) ? copy("review") : undefined}
                  metaTone="warn" onSelect={() => hub.open(p().id)} />}
              </Each>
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
    <If when={!hub.split()}>
      <View style={{ paddingHorizontal: SPACE.md, alignItems: "flex-start" }}>
        <V2Button icon="chevron-left" variant="ghost" testID="back-index" touchSlop onPress={() => hub.detail.set(false)}>
          {copy("backToInstalled")}
        </V2Button>
      </View>
    </If>
    <InsetScrollArea contentStyle={{ padding: hub.inset(), gap: SPACE.xl }}>
      <PluginHero hub={hub} pack={props.pack} />
      <Scroll horizontal scrollbar={false} style={{ height: 40, flexGrow: 0 }} contentStyle={row}>
        <SlidingTabBar size="md" value={hub.tab()} tabs={tabs()} onChange={hub.tab.set} ariaLabel={copy("pluginDetails")} />
      </Scroll>
      <If when={hub.tab() === "accounts"}><PluginTabAccounts hub={hub} pack={props.pack} /></If>
      <PluginTabs hub={hub} pack={props.pack} />
    </InsetScrollArea>
  </View>;
}

function PluginHero(props: PackProps) {
  const hub = props.hub;
  const stack = () => hub.size() - (hub.split() ? SPLIT_PANE_GEOMETRY.sidebar.default : 0) < 800;
  return <View style={{ gap: SPACE.lg }}>
    <View style={{ ...wrap, gap: SPACE.md }}>
      <Mark index={props.pack.icon} size={hub.compact() ? 44 : 60} />
      <View style={{ flexGrow: 1, flexShrink: 1, gap: SPACE.xs }}>
        <Text style={{ ...editorialTitleStyle(), color: palette().ink }}>{local(props.pack.name)}</Text>
        <Text style={note()}>{local(props.pack.description)}</Text>
      </View>
      <Install hub={hub} pack={props.pack} />
      <V2Button icon="more-horizontal" iconOnly variant="ghost" touchSlop accessibilityLabel={copy("managePlugins")}
        onPress={() => hub.menu.set("options")} />
    </View>
    <Text style={type("sm", palette().inkMuted, true)}>
      {props.pack.installed
        ? (hub.projectName() ? `${copy("startProjectConversation")} · ${hub.projectName()}` : copy("startProjectConversation"))
        : copy("addToUseTheseExamples")}
    </Text>
    <View style={{ flexDirection: stack() ? "column" : "row", gap: SPACE.md }}>
      <Each of={props.pack.prompts}>{(prompt, i) =>
        <PressableRow testID={"prompt-" + i()} disabled={!props.pack.installed} onPress={() => hub.launch(local(prompt()), props.pack.views[0]?.id)}
          style={{ flex: stack() ? undefined : 1, padding: SPACE.lg, gap: SPACE.sm, borderRadius: RADIUS.avatar, backgroundColor: palette().surface }}>
          <Text style={type("xs", palette().primary, true)}>{"0" + (i() + 1) + "     ↗"}</Text>
          <Text style={{ ...type(), lineHeight: 22 }}>{local(prompt())}</Text>
        </PressableRow>}
      </Each>
    </View>
    <Text style={note()}>{"v" + props.pack.version + "    ·    " + props.pack.license + "    ·    " +
      (props.pack.id === "workspace" ? "Drone Connectors" : "science-skills @ 370f8f33") + "    ·    " + stats(props.pack)}</Text>
  </View>;
}
