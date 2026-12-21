import { Text, View } from "nsh";
import type { BuiltinExtensionInfo, DiscoveredExtensionEntry, LocalExtensionEntry } from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import type { createExtensionShelfActions } from "./extension-shelf-actions";
import { extensionName } from "./helpers";
import { displayExtensionPath, extensionSourceLabel, extensionStateLabel } from "./ResourceDiscoveredExtensions";
import {
  InspectorActionsFooter,
  InspectorEmptyState,
  InspectorFrame,
  InspectorHeader,
  InspectorKvRow,
  InspectorMetaLine,
  InspectorSection,
} from "./ResourceInspectorParts";
import { settingsT } from "./strings";

export type SelectedExtensionItem =
  | { readonly kind: "official"; readonly key: string; readonly item: BuiltinExtensionInfo }
  | { readonly kind: "discovered"; readonly key: string; readonly item: DiscoveredExtensionEntry }
  | { readonly kind: "local"; readonly key: string; readonly item: LocalExtensionEntry };

export interface ResourceExtensionInspectorProps {
  readonly selected: SelectedExtensionItem | null;
  readonly narrow: boolean;
  readonly actions: ReturnType<typeof createExtensionShelfActions>;
}

/** Right ~300px inspector panel for 资源库 › 拓展 (explicit reactive `<If>` branch per kind). */
export function ResourceExtensionInspector(props: ResourceExtensionInspectorProps) {
  const zh = () => language() === "zh";
  const a = props.actions;

  return (
    <InspectorFrame narrow={props.narrow} testID="resources-extensions-inspector">
      <If when={props.selected === null}>
        <InspectorEmptyState text={zh() ? "点选左侧任意一项扩展查看路径与管理选项" : "Select an extension to inspect path and controls"} />
      </If>

      <If when={props.selected?.kind === "official"}>
        {() => {
          const ext = () => (props.selected as Extract<SelectedExtensionItem, { kind: "official" }>).item;
          return (
            <>
              <View style={{ gap: 6 }}>
                <InspectorHeader
                  title={extensionName(ext().name)}
                  switchChecked={ext().enabled}
                  onToggleSwitch={(checked) => void a.toggleExtension(ext().id, checked, false)}
                />
                <InspectorMetaLine parts={[{ text: zh() ? "随包官方" : "Official" }, { text: `v${ext().version}` }]} />
              </View>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 19, color: palette().ink }}>{ext().description}</Text>
              <InspectorSection label={zh() ? "来源与路径" : "SOURCE & PATH"}>
                <InspectorKvRow label={zh() ? "包名" : "Package"} value={ext().name} />
                <InspectorKvRow label={zh() ? "版本" : "Version"} value={`v${ext().version}`} />
              </InspectorSection>
              <InspectorActionsFooter>
                <V2Button
                  testID={`builtin-ext-update-${ext().id}`}
                  variant="secondary"
                  size="xs"
                  busy={a.updatingExtId() === ext().id}
                  disabled={a.updatingExtId() === ext().id}
                  onPress={() => void a.updateBuiltin(ext())}
                >
                  {a.updatingExtId() === ext().id ? settingsT("updatingButton") : settingsT("updateButton")}
                </V2Button>
              </InspectorActionsFooter>
            </>
          );
        }}
      </If>

      <If when={props.selected?.kind === "local"}>
        {() => {
          const ext = () => (props.selected as Extract<SelectedExtensionItem, { kind: "local" }>).item;
          return (
            <>
              <View style={{ gap: 6 }}>
                <InspectorHeader
                  title={ext().label}
                  switchChecked={ext().enabled}
                  onToggleSwitch={(checked) => void a.toggleExtension(ext().id, checked, true)}
                />
                <InspectorMetaLine parts={[{ text: zh() ? "本地目录" : "Local folder" }]} />
              </View>
              <InspectorSection label={zh() ? "来源与路径" : "SOURCE & PATH"}>
                <InspectorKvRow label={zh() ? "位置" : "Path"} value={displayExtensionPath(ext().path)} />
              </InspectorSection>
              <InspectorActionsFooter>
                <V2Button testID={`local-ext-remove-${ext().id}`} variant="destructive" size="xs" onPress={() => void a.removeLocal(ext().id)}>
                  {settingsT("localExtensionRemove")}
                </V2Button>
              </InspectorActionsFooter>
            </>
          );
        }}
      </If>

      <If when={props.selected?.kind === "discovered"}>
        {() => {
          const entry = () => (props.selected as Extract<SelectedExtensionItem, { kind: "discovered" }>).item;
          const st = () => extensionStateLabel(entry(), zh());
          return (
            <>
              <View style={{ gap: 6 }}>
                <InspectorHeader
                  title={entry().label}
                  switchChecked={entry().toggleable ? !entry().disabledByDrone : undefined}
                  switchDisabled={a.togglingId() === entry().id}
                  onToggleSwitch={entry().toggleable ? (next) => void a.toggleDiscovered(entry(), next) : undefined}
                />
                <InspectorMetaLine
                  parts={[
                    { text: extensionSourceLabel(entry(), zh()), tone: entry().sourceKind === "pi-project" ? "accent" : "default" },
                    ...(entry().version ? [{ text: `v${entry().version}` }] : []),
                    ...(st() ? [{ text: st()!.text, tone: st()!.tone === "warn" ? "warn" as const : "default" as const }] : []),
                  ]}
                />
              </View>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 19, color: palette().inkMuted }}>
                {entry().sourceKind === "pi-builtin"
                  ? (zh() ? "随 Pi 自带，只能在 Pi 设置里开关。" : "Shipped with Pi; switch it in Pi settings.")
                  : entry().toggleable
                    ? (zh() ? "这里的开关只影响本应用的对话，不改 Pi 自己的设置。" : "This switch only affects Drone conversations, not Pi settings.")
                    : (zh() ? "当前为只读托管或已替代条目，请在源目录管理。" : "Read-only or shadowed entry; manage in source folder.")}
              </Text>
              <InspectorSection label={zh() ? "来源与路径" : "SOURCE & PATH"}>
                <InspectorKvRow label={zh() ? "位置" : "Path"} value={displayExtensionPath(entry().path || entry().source || "")} />
                <InspectorKvRow label={zh() ? "来源" : "Source"} value={extensionSourceLabel(entry(), zh())} mono={false} />
              </InspectorSection>
              <InspectorActionsFooter>
                <If when={entry().removable}>
                  <V2Button testID={`resources-discovered-ext-remove-${entry().id}`} variant="destructive" size="xs" onPress={() => void a.removeLocal(entry().id)}>
                    {zh() ? "移除" : "Remove"}
                  </V2Button>
                </If>
                <If when={!entry().removable}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                    {zh() ? "只读来源，不可卸载" : "Read-only source"}
                  </Text>
                </If>
              </InspectorActionsFooter>
            </>
          );
        }}
      </If>
    </InspectorFrame>
  );
}
