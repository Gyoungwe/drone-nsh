import { effect, signal, View } from "nsh";
import { Input } from "nsh/base";
import type { BuiltinExtensionInfo, DiscoveredExtensionEntry, DroneClient, LocalExtensionEntry } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, InlineBanner, inputFocusStyle, InsetScrollArea, V2Button } from "../../primitives";
import { createExtensionShelfActions } from "./extension-shelf-actions";
import { extensionName } from "./helpers";
import {
  displayExtensionPath,
  extensionSourceLabel,
  extensionStateLabel,
  isPiBuiltinExtension,
  isUserDiscoveredExtension,
} from "./ResourceDiscoveredExtensions";
import { ResourceExtensionInspector, type SelectedExtensionItem } from "./ResourceExtensionInspector";
import { ResourceEmptyList, ResourceIndexRow } from "./ResourceIndexRow";
import { SHELF_LIST_PADDING, ShelfListHeader } from "./ShelfListHeader";
import { settingsT } from "./strings";

export interface ResourceExtensionMasterDetailProps {
  readonly client: DroneClient;
  readonly builtinExtensions: readonly BuiltinExtensionInfo[];
  readonly localExtensions: readonly LocalExtensionEntry[];
  readonly discoveredExtensions?: readonly DiscoveredExtensionEntry[] | null;
  readonly searchQuery: string;
  readonly onlyActive: boolean;
  readonly narrow: boolean;
  readonly pickNonce: number;
  readonly onBuiltinExtensionsChange: (next: BuiltinExtensionInfo[]) => void;
  readonly onLocalExtensionsChange: (next: LocalExtensionEntry[]) => void;
  readonly onDiscoveredExtensionsChange?: (next: DiscoveredExtensionEntry[]) => void;
  readonly activeProjectCwd?: string;
  readonly onReload?: () => void;
}

const isHarness = (name: string) => name.toLowerCase().includes("drone-harness");
const isDiscoveredActive = (e: DiscoveredExtensionEntry) =>
  e.enabled && e.enabledNative && !e.disabledByDrone && !e.missing && !e.shadowedByBundled;

/**
 * 资源库 › 拓展 (Plan A Master-Detail):
 * 36px compact rows for official packs, Pi user/project/package extensions, and Pi built-ins.
 * Only truly `toggleable` rows expose a `Switch`; read-only / shadowed / missing rows stay honest.
 */
export function ResourceExtensionMasterDetail(props: ResourceExtensionMasterDetailProps) {
  const zh = () => language() === "zh";
  const selectedKey = signal<string | null>(null);
  let lastNonce = props.pickNonce;

  const a = createExtensionShelfActions({
    client: () => props.client,
    builtins: () => props.builtinExtensions,
    locals: () => props.localExtensions,
    onBuiltinsChange: (next) => props.onBuiltinExtensionsChange(next),
    onLocalsChange: (next) => props.onLocalExtensionsChange(next),
    cwd: () => props.activeProjectCwd,
    discovered: () => props.discoveredExtensions ?? null,
    onDiscoveredChange: (next) => props.onDiscoveredExtensionsChange?.(next),
    reload: () => props.onReload?.(),
  });

  effect(() => {
    if (props.pickNonce === lastNonce) return;
    lastNonce = props.pickNonce;
    void a.pickExtensionFolder();
  });

  const q = () => props.searchQuery.trim().toLowerCase();
  const hasDiscovered = () => (props.discoveredExtensions?.length ?? 0) > 0;

  const officials = () =>
    props.builtinExtensions
      .filter((e) => !isHarness(e.name))
      .filter((e) => !props.onlyActive || e.enabled)
      .filter((e) => !q() || `${extensionName(e.name)} ${e.name} ${e.description}`.toLowerCase().includes(q()));

  const userDiscovered = () =>
    (props.discoveredExtensions ?? [])
      .filter(isUserDiscoveredExtension)
      .filter((e) => !props.onlyActive || isDiscoveredActive(e))
      .filter((e) => !q() || `${e.label} ${e.path} ${e.source ?? ""}`.toLowerCase().includes(q()));

  const piBuiltins = () =>
    (props.discoveredExtensions ?? [])
      .filter(isPiBuiltinExtension)
      .filter((e) => !props.onlyActive || (e.enabled && e.enabledNative))
      .filter((e) => !q() || `${e.label} ${e.path}`.toLowerCase().includes(q()));

  const locals = () =>
    hasDiscovered()
      ? []
      : props.localExtensions
          .filter((e) => !props.onlyActive || e.enabled)
          .filter((e) => !q() || `${e.label} ${e.path}`.toLowerCase().includes(q()));

  const allItems = (): SelectedExtensionItem[] => [
    ...officials().map((item) => ({ kind: "official" as const, key: `official:${item.id}`, item })),
    ...userDiscovered().map((item) => ({ kind: "discovered" as const, key: `disc:${item.id}`, item })),
    ...piBuiltins().map((item) => ({ kind: "discovered" as const, key: `pi:${item.id}`, item })),
    ...locals().map((item) => ({ kind: "local" as const, key: `local:${item.id}`, item })),
  ];

  effect(() => {
    const list = allItems();
    const cur = selectedKey();
    if (cur && list.some((x) => x.key === cur)) return;
    selectedKey.set(list[0]?.key ?? null);
  });

  const selected = (): SelectedExtensionItem | null => allItems().find((x) => x.key === selectedKey()) ?? null;

  const discoveredDot = (e: DiscoveredExtensionEntry) => {
    if (e.missing || !e.enabledNative) return "warn" as const;
    if (e.shadowedByBundled || e.disabledByDrone || !e.enabled) return "off" as const;
    return "ok" as const;
  };

  return (
    <View testID="settings-tab-extensions" style={{ flex: 1, minHeight: 0, minWidth: 0, flexDirection: props.narrow ? "column" : "row" }}>
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <InsetScrollArea style={{ flex: 1, minWidth: 0 }} contentStyle={{ ...SHELF_LIST_PADDING }}>
          <If when={a.notice() !== null}>
            <View style={{ paddingBottom: 6 }}>
              <InlineBanner testID="settings-extensions-notice" tone={a.notice()!.tone} title={a.notice()!.text} />
            </View>
          </If>

          <If when={allItems().length === 0}>
            <ResourceEmptyList text={zh() ? "没有匹配的扩展" : "No matching extensions"} />
          </If>

          <If when={officials().length > 0}>
            <ShelfListHeader
              testID="resources-extensions-official-header"
              label={zh() ? "随包官方扩展" : "OFFICIAL PACKS"}
              count={officials().length}
              trailing={
                <V2Button
                  testID="resources-extensions-check-updates"
                  variant="ghost"
                  size="xs"
                  busy={a.checkingAll()}
                  disabled={a.checkingAll()}
                  onPress={() => void a.updateAllBuiltins(officials())}
                >
                  {a.checkingAll() ? (zh() ? "检查中…" : "Checking…") : (zh() ? "检查更新" : "Check updates")}
                </V2Button>
              }
            />
            <View style={{ gap: 2 }}>
              <Each of={officials()} key={(e) => e.id}>
                {(ext) => (
                  <ResourceIndexRow
                    testID={`resources-builtin-ext-row-${ext().id}`}
                    selectTestID={`resources-builtin-ext-select-${ext().id}`}
                    name={extensionName(ext().name)}
                    brief={ext().description}
                    dotTone={ext().enabled ? "ok" : "off"}
                    selected={selectedKey() === `official:${ext().id}`}
                    meta={zh() ? "内置" : "Built-in"}
                    switchChecked={ext().enabled}
                    switchTestID={`builtin-ext-switch-${ext().id}`}
                    switchLabel={extensionName(ext().name)}
                    onToggleSwitch={(checked) => void a.toggleExtension(ext().id, checked, false)}
                    onSelect={() => selectedKey.set(`official:${ext().id}`)}
                  />
                )}
              </Each>
            </View>
          </If>

          <If when={userDiscovered().length > 0}>
            <ShelfListHeader label={zh() ? "Pi 用户与项目扩展" : "PI USER & PROJECT"} count={userDiscovered().length} topGap={true} />
            <View testID="resources-extensions-pi-group" style={{ gap: 2 }}>
              <Each of={userDiscovered()} key={(e) => e.id}>
                {(entry) => {
                  const st = () => extensionStateLabel(entry(), zh());
                  return (
                    <ResourceIndexRow
                      testID={`resources-discovered-ext-row-${entry().id}`}
                      selectTestID={`resources-discovered-ext-select-${entry().id}`}
                      name={entry().label}
                      brief={displayExtensionPath(entry().path || entry().source || "")}
                      dotTone={discoveredDot(entry())}
                      selected={selectedKey() === `disc:${entry().id}`}
                      meta={st()?.text ?? extensionSourceLabel(entry(), zh())}
                      metaTone={st()?.tone === "warn" ? "warn" : entry().sourceKind === "pi-project" ? "accent" : "default"}
                      switchChecked={entry().toggleable ? !entry().disabledByDrone : undefined}
                      switchDisabled={a.togglingId() === entry().id}
                      switchTestID={`resources-discovered-ext-switch-${entry().id}`}
                      switchLabel={entry().label}
                      onToggleSwitch={entry().toggleable ? (next) => void a.toggleDiscovered(entry(), next) : undefined}
                      onSelect={() => selectedKey.set(`disc:${entry().id}`)}
                    />
                  );
                }}
              </Each>
            </View>
          </If>

          <If when={piBuiltins().length > 0}>
            <ShelfListHeader label={zh() ? "Pi 内置扩展" : "PI BUILT-IN"} count={piBuiltins().length} topGap={true} />
            <View style={{ gap: 2 }}>
              <Each of={piBuiltins()} key={(e) => e.id}>
                {(entry) => {
                  const on = () => entry().enabled && entry().enabledNative;
                  return (
                    <ResourceIndexRow
                      testID={`resources-pi-builtin-ext-row-${entry().id}`}
                      selectTestID={`resources-pi-builtin-ext-select-${entry().id}`}
                      name={entry().label}
                      brief={displayExtensionPath(entry().path || "")}
                      dotTone={on() ? "ok" : "warn"}
                      selected={selectedKey() === `pi:${entry().id}`}
                      meta={on() ? (zh() ? "生效中" : "Active") : (zh() ? "已禁用" : "Disabled")}
                      metaTone={on() ? "ok" : "warn"}
                      onSelect={() => selectedKey.set(`pi:${entry().id}`)}
                    />
                  );
                }}
              </Each>
            </View>
          </If>

          <If when={locals().length > 0}>
            <ShelfListHeader label={zh() ? "本地扩展目录" : "LOCAL FOLDERS"} count={locals().length} topGap={true} />
            <View style={{ gap: 2 }}>
              <Each of={locals()} key={(e) => e.id}>
                {(ext) => (
                  <ResourceIndexRow
                    testID={`settings-local-ext-row-${ext().id}`}
                    selectTestID={`settings-local-ext-select-${ext().id}`}
                    name={ext().label}
                    brief={displayExtensionPath(ext().path)}
                    dotTone={ext().enabled ? "ok" : "off"}
                    selected={selectedKey() === `local:${ext().id}`}
                    meta={zh() ? "本地" : "Local"}
                    switchChecked={ext().enabled}
                    switchTestID={`local-ext-switch-${ext().id}`}
                    switchLabel={ext().label}
                    onToggleSwitch={(checked) => void a.toggleExtension(ext().id, checked, true)}
                    onSelect={() => selectedKey.set(`local:${ext().id}`)}
                  />
                )}
              </Each>
            </View>
          </If>

          <View style={{ paddingTop: 14, paddingHorizontal: 6, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <Input
              testID="settings-local-ext-input"
              value={a.localPathDraft()}
              placeholder={settingsT("localExtensionPlaceholder")}
              onChange={(e) => a.localPathDraft.set(e.value)}
              focusVisibleStyle={inputFocusStyle()}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 160 }}
            />
            <V2Button
              testID="settings-local-ext-add-btn"
              variant="secondary"
              size="xs"
              height={32}
              disabled={a.addingLocal() || !a.localPathDraft().trim()}
              onPress={() => void a.addLocalPath(a.localPathDraft())}
            >
              {settingsT("localExtensionAdd")}
            </V2Button>
          </View>
        </InsetScrollArea>
      </View>

      <ResourceExtensionInspector selected={selected()} narrow={props.narrow} actions={a} />
    </View>
  );
}
