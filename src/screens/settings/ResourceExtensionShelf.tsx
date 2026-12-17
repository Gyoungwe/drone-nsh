import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { BuiltinExtensionInfo, DiscoveredExtensionEntry, DroneClient, LocalExtensionEntry } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, MetaTag, Switch, UiIcon, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { createExtensionShelfActions } from "./extension-shelf-actions";
import { extensionName } from "./helpers";
import { DiscoveredExtensionGroups, isPiBuiltinExtension, isUserDiscoveredExtension } from "./ResourceDiscoveredExtensions";
import { ShelfCard, ShelfEmpty, ShelfNoticeBanner, ShelfSearch, ShelfToolbar, SHELF_GAP, shelfRowStyle } from "./ResourceShelfParts";
import { settingsInsetStyle } from "./SettingsSectionCard";
import { settingsT } from "./strings";

export interface ResourceExtensionShelfProps {
  readonly client: DroneClient;
  readonly builtinExtensions: readonly BuiltinExtensionInfo[];
  readonly localExtensions: readonly LocalExtensionEntry[];
  readonly onBuiltinExtensionsChange: (next: BuiltinExtensionInfo[]) => void;
  readonly onLocalExtensionsChange: (next: LocalExtensionEntry[]) => void;
  /** Extra filter from a host search box; the shelf also has its own search field. */
  readonly searchQuery?: string;
  /** Pi-native inventory from `settings.listExtensions(cwd).discovered`; null/absent on older hosts. */
  readonly discoveredExtensions?: readonly DiscoveredExtensionEntry[] | null;
  readonly onDiscoveredExtensionsChange?: (next: DiscoveredExtensionEntry[]) => void;
  /** Active project folder: project extensions and switches resolve against it. */
  readonly activeProjectCwd?: string;
  /** Re-reads the inventory after adding / removing a local folder. */
  readonly onReload?: () => void;
}

const isHarness = (name: string) => name.toLowerCase().includes("drone-harness");

/**
 * Number of extensions the 拓展 shelf lists: official packs minus the hidden harness, plus either
 * the Pi-native inventory (user / project / package / local + Pi built-ins) or, on older hosts,
 * the local folders.
 */
export function countShelfExtensions(
  builtins: readonly BuiltinExtensionInfo[],
  locals: readonly LocalExtensionEntry[],
  discovered?: readonly DiscoveredExtensionEntry[] | null,
): number {
  const official = builtins.filter((e) => !isHarness(e.name)).length;
  if (discovered && discovered.length > 0) {
    return official + discovered.filter((e) => isUserDiscoveredExtension(e) || isPiBuiltinExtension(e)).length;
  }
  return official + locals.length;
}

/** 资源库 › 拓展: official Pi extension packs (update / enable) and local extension folders. */
export function ResourceExtensionShelf(props: ResourceExtensionShelfProps) {
  const isZh = () => language() === "zh";
  const searchDraft = signal("");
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
  const hasDiscovered = () => (props.discoveredExtensions?.length ?? 0) > 0;
  const matchesDiscovered = (e: DiscoveredExtensionEntry) => {
    const q = query();
    return !q || `${e.label} ${e.path} ${e.source ?? ""}`.toLowerCase().includes(q);
  };
  const userEntries = () => (props.discoveredExtensions ?? []).filter((e) => isUserDiscoveredExtension(e) && matchesDiscovered(e));
  const piBuiltinEntries = () => (props.discoveredExtensions ?? []).filter((e) => isPiBuiltinExtension(e) && matchesDiscovered(e));

  const query = () => `${props.searchQuery ?? ""} ${searchDraft()}`.trim().toLowerCase();

  const visibleBuiltins = () => {
    const q = query();
    return props.builtinExtensions
      .filter((e) => !isHarness(e.name))
      .filter((e) => !q || `${extensionName(e.name)} ${e.name} ${e.description}`.toLowerCase().includes(q));
  };

  const visibleLocals = () => {
    const q = query();
    if (!q) return props.localExtensions;
    return props.localExtensions.filter((e) => `${e.label} ${e.path}`.toLowerCase().includes(q));
  };

  return (
    <View testID="settings-tab-extensions" style={{ gap: SHELF_GAP }}>
      <ShelfNoticeBanner testID="settings-extensions-notice" notice={a.notice()} />

      <ShelfToolbar
        testID="resources-extensions-toolbar"
        leading={
          <ShelfSearch
            testID="resources-extensions-search"
            value={searchDraft()}
            placeholder={isZh() ? "搜索扩展名称、说明或路径" : "Search extensions"}
            onChange={(next) => searchDraft.set(next)}
          />
        }
        trailing={
          <>
            <V2Button
              testID="resources-extensions-check-updates"
              variant="secondary"
              size="xs"
              busy={a.checkingAll()}
              disabled={a.checkingAll() || visibleBuiltins().length === 0}
              onPress={() => void a.updateAllBuiltins(visibleBuiltins())}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <UiIcon name="refresh-cw" size={12} color={palette().inkMuted} />
                <Text style={{ fontSize: 12, color: palette().ink }}>
                  {a.checkingAll() ? (isZh() ? "检查中…" : "Checking…") : (isZh() ? "检查更新" : "Check updates")}
                </Text>
              </View>
            </V2Button>
            <V2Button
              testID="settings-local-ext-pick-btn"
              variant="primary"
              size="xs"
              disabled={a.addingLocal()}
              onPress={() => void a.pickExtensionFolder()}
            >
              {settingsT("localExtensionPick")}
            </V2Button>
          </>
        }
      />

      <ShelfCard
        testID="resources-extensions-builtin-card"
        title={settingsT("builtinExtensionsTitle")}
        count={visibleBuiltins().length}
        hint={settingsT("builtinExtensionsHint")}
      >
        <If when={visibleBuiltins().length === 0}>
          <ShelfEmpty text={isZh() ? "没有匹配的官方扩展。" : "No matching official extensions."} />
        </If>
        <View style={{ gap: 10 }}>
          <Each of={visibleBuiltins()} key={(e) => e.id}>
            {(ext, idx) => (
              <View
                testID={`resources-builtin-ext-row-${ext().id}`}
                style={{ ...shelfRowStyle(idx()), flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
              >
                <View style={{ flex: 1, gap: 2, minWidth: 180 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{extensionName(ext().name)}</Text>
                    <MetaTag>{`v${ext().version}`}</MetaTag>
                  </View>
                  <Text style={{ fontSize: 12, lineHeight: 17, color: palette().inkMuted }}>{ext().description}</Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <V2Button
                    testID={`builtin-ext-update-${ext().id}`}
                    variant="secondary"
                    size="xs"
                    disabled={a.updatingExtId() === ext().id}
                    onPress={() => void a.updateBuiltin(ext())}
                  >
                    {a.updatingExtId() === ext().id ? settingsT("updatingButton") : settingsT("updateButton")}
                  </V2Button>
                  <Switch
                    testID={`builtin-ext-switch-${ext().id}`}
                    checked={ext().enabled}
                    onCheckedChange={(checked) => void a.toggleExtension(ext().id, checked, false)}
                    accessibilityLabel={extensionName(ext().name)}
                  />
                </View>
              </View>
            )}
          </Each>
        </View>
      </ShelfCard>

      <If when={hasDiscovered()}>
        <DiscoveredExtensionGroups
          userEntries={userEntries()}
          builtinEntries={piBuiltinEntries()}
          togglingId={a.togglingId()}
          onToggle={(entry, next) => void a.toggleDiscovered(entry, next)}
          onRemove={(entry) => void a.removeLocal(entry.id)}
        />
      </If>

      <ShelfCard
        testID="resources-extensions-local-card"
        title={hasDiscovered() ? (isZh() ? "添加本地扩展目录" : "Add a local extension folder") : settingsT("localExtensionsTitle")}
        count={hasDiscovered() ? undefined : visibleLocals().length}
        hint={settingsT("localExtensionHint")}
      >
        <View style={{ ...settingsInsetStyle(), flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
          <Input
            testID="settings-local-ext-input"
            value={a.localPathDraft()}
            placeholder={settingsT("localExtensionPlaceholder")}
            onChange={(e) => a.localPathDraft.set(e.value)}
            style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 180 }}
          />
          <V2Button
            testID="settings-local-ext-add-btn"
            variant="secondary"
            size="sm"
            disabled={a.addingLocal() || !a.localPathDraft().trim()}
            onPress={() => void a.addLocalPath(a.localPathDraft())}
          >
            {settingsT("localExtensionAdd")}
          </V2Button>
        </View>

        <If when={!hasDiscovered() && visibleLocals().length === 0}>
          <ShelfEmpty text={settingsT("localExtensionEmpty")} />
        </If>
        <View style={{ gap: 10 }}>
          <Each of={hasDiscovered() ? [] : visibleLocals()} key={(e) => e.id}>
            {(ext, idx) => (
              <View
                testID={`settings-local-ext-row-${ext().id}`}
                style={{ ...shelfRowStyle(idx()), flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
              >
                <View style={{ flex: 1, gap: 2, minWidth: 180 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{ext().label}</Text>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {ext().path}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Switch
                    testID={`local-ext-switch-${ext().id}`}
                    checked={ext().enabled}
                    onCheckedChange={(checked) => void a.toggleExtension(ext().id, checked, true)}
                    accessibilityLabel={ext().label}
                  />
                  <V2Button
                    testID={`local-ext-remove-${ext().id}`}
                    variant="ghost"
                    size="xs"
                    onPress={() => void a.removeLocal(ext().id)}
                  >
                    {settingsT("localExtensionRemove")}
                  </V2Button>
                </View>
              </View>
            )}
          </Each>
        </View>
      </ShelfCard>
    </View>
  );
}
