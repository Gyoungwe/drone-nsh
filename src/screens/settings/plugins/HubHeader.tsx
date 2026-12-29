import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { fieldStyle, inputFocusStyle, MetaTag, SlidingTabBar, UiIcon, V2Button } from "../../../primitives";
import { CONTROL_HEIGHT, editorialTitleStyle, palette, SPACE } from "../../../theme";
import { grow, HUB_LAYOUT, row, type, wrap } from "./HubParts";
import { copy } from "./strings-plugins";
import type { HubProps } from "./use-plugin-hub-state";

export { ImportPluginModal } from "./ImportPluginModal";

export function HubHeader(props: HubProps) {
  const hub = props.hub;
  const updateCount = () => hub.availableUpdateCount();
  return <View style={{ ...wrap, paddingHorizontal: hub.inset(), paddingVertical: SPACE.md, borderBottomWidth: 1,
    borderBottomColor: palette().border, columnGap: SPACE.lg }}>
    <Text style={{ ...editorialTitleStyle("xl"), color: palette().ink }}>{copy("resources")}</Text>
    <SlidingTabBar size="md" value={hub.view()} ariaLabel={copy("plugins")} tabs={[
      { id: "discover", label: copy("discover"), testID: "hub-discover" },
      { id: "installed", label: copy("installed"), count: hub.installed().length, testID: "hub-installed" },
    ]} onChange={v => hub.go(v === "installed" ? "installed" : "discover")} />
    <View style={grow} />
    <View style={{ ...row, width: hub.split() ? HUB_LAYOUT.searchWidth : "100%" }}>
      <If when={hub.view() !== "accounts"}>
        <Input testID="hub-search" value={hub.query()} placeholder={copy("searchTasksSourcesOrCommands")}
          onChange={e => { hub.query.set(e.value); hub.detail.set(false); }} focusVisibleStyle={inputFocusStyle()}
          style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 0,
            height: hub.compact() ? CONTROL_HEIGHT.touch : CONTROL_HEIGHT.sm }} />
      </If>
      <If when={hub.canCheckUpdates}>
        <V2Button testID="hub-check-updates" size="sm" touchSlop variant="ghost" busy={hub.checkingUpdates()}
          disabled={hub.checkingUpdates()} onPress={() => void hub.checkUpdates(true)}>
          <View style={row}>
            <UiIcon name="refresh-cw" size={14} color={palette().inkMuted} />
            <Text style={type("sm", palette().ink, true)}>
              {hub.checkingUpdates() ? copy("checkingUpdates") : copy("checkUpdates")}
            </Text>
            <If when={updateCount() > 0}>
              <MetaTag testID="hub-updates-badge" tone="accent">{String(updateCount())}</MetaTag>
            </If>
          </View>
        </V2Button>
      </If>
      <V2Button testID="hub-add" size="sm" touchSlop variant="secondary" onPress={() => hub.menu.set("add")}>
        <View style={row}><Text style={type("sm", palette().ink, true)}>{copy("add")}</Text><UiIcon name="chevron-down" /></View>
      </V2Button>
      <V2Button testID="hub-more" size="sm" touchSlop variant="ghost" iconOnly icon="more-horizontal"
        accessibilityLabel={copy("more")} onPress={() => hub.menu.set("more")} />
    </View>
  </View>;
}
