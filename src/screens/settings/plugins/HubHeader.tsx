import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { EditorialModal, fieldStyle, inputFocusStyle, SlidingTabBar, UiIcon, V2Button } from "../../../primitives";
import { CONTROL_HEIGHT, editorialTitleStyle, palette, SPACE } from "../../../theme";
import { grow, note, row, type, wrap } from "./HubParts";
import { copy } from "./strings-plugins";
import type { HubProps } from "./use-plugin-hub-state";

export function HubHeader(props: HubProps) {
  const hub = props.hub;
  return <View style={{ ...wrap, paddingHorizontal: hub.inset(), paddingVertical: SPACE.md, borderBottomWidth: 1,
    borderBottomColor: palette().border, columnGap: SPACE.lg }}>
    <Text style={{ ...editorialTitleStyle("xl"), color: palette().ink }}>{copy("resources")}</Text>
    <SlidingTabBar size="md" value={hub.view()} ariaLabel={copy("plugins")} tabs={[
      { id: "discover", label: copy("discover"), testID: "hub-discover" },
      { id: "installed", label: copy("installed"), count: hub.installed().length, testID: "hub-installed" },
    ]} onChange={v => hub.go(v === "installed" ? "installed" : "discover")} />
    <View style={grow} />
    <View style={{ ...row, width: hub.split() ? 420 : "100%" }}>
      <If when={hub.view() !== "accounts"}>
        <Input testID="hub-search" value={hub.query()} placeholder={copy("searchTasksSourcesOrCommands")}
          onChange={e => { hub.query.set(e.value); hub.detail.set(false); }} focusVisibleStyle={inputFocusStyle()}
          style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 0,
            height: hub.compact() ? CONTROL_HEIGHT.touch : CONTROL_HEIGHT.sm }} />
      </If>
      <V2Button testID="hub-add" size="sm" touchSlop variant="secondary" onPress={() => hub.menu.set("add")}>
        <View style={row}><Text style={type("sm", palette().ink, true)}>{copy("add")}</Text><UiIcon name="chevron-down" /></View>
      </V2Button>
      <V2Button testID="hub-more" size="sm" touchSlop variant="ghost" iconOnly icon="more-horizontal"
        accessibilityLabel={copy("more")} onPress={() => hub.menu.set("more")} />
    </View>
  </View>;
}

export function ImportPreviewModal(props: HubProps) {
  const hub = props.hub;
  const options = () => [copy("importFromGithub"), copy("importLocalFolder"),
    copy("addAComponent")];
  const close = () => { hub.preview.set(null); hub.menu.set(null); };
  return <EditorialModal open={!!hub.menu()} size="sm" onClose={close} testID="hub-modal"
    title={hub.preview() !== null ? options()[hub.preview()!]! : hub.menu() === "add" ? copy("add") : copy("managePlugins")}>
    <View style={{ gap: SPACE.md }}>
      <If when={hub.menu() !== "add"}>
        <V2Button testID="hub-accounts" onPress={() => hub.go("accounts")}>{copy("accountsAndGrants")}</V2Button>
        <V2Button testID="hub-components" onPress={() => hub.go("components")}>{copy("advancedComponents")}</V2Button>
      </If>
      <If when={hub.menu() === "add" && hub.preview() === null}>
        <Each of={[0, 1, 2]}>{i => <V2Button testID={"import-" + i()} onPress={() => hub.preview.set(i())}>{options()[i()]!}</V2Button>}</Each>
      </If>
      <If when={hub.preview() !== null}>
        <Text style={note()}>{copy("previewOnlyNoNetworkOrFile")}</Text>
        <Text style={type()}>{["google-deepmind/science-skills @ 370f8f33", "~/Plugins/scientific-literature/", "skills/pubmed_database"][hub.preview() ?? 0]}</Text>
        <Text style={note()}>{copy("apache20NewDomainEutils")}</Text>
        <V2Button onPress={close}>{copy("closePreview")}</V2Button>
      </If>
    </View>
  </EditorialModal>;
}
