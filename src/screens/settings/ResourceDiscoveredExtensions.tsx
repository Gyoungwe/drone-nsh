import { Text, View } from "nsh";
import type { BuiltinExtensionInfo, DiscoveredExtensionEntry, LocalExtensionEntry } from "../../client";
import { language } from "../../i18n";
import { MetaTag, StatusChip, Switch, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { ShelfCard, ShelfEmpty, shelfRowStyle } from "./ResourceShelfParts";

/** Pi user / project / package extensions and Drone-local folders (the "your extensions" group). */
const USER_KINDS = new Set(["pi-user", "pi-project", "pi-package", "drone-local"]);

export function isUserDiscoveredExtension(entry: DiscoveredExtensionEntry): boolean {
  return USER_KINDS.has(entry.sourceKind);
}

export function isPiBuiltinExtension(entry: DiscoveredExtensionEntry): boolean {
  return entry.sourceKind === "pi-builtin";
}

const isHarnessExtension = (name: string) => name.toLowerCase().includes("drone-harness");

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
  const official = builtins.filter((e) => !isHarnessExtension(e.name)).length;
  if (discovered && discovered.length > 0) {
    return official + discovered.filter((e) => isUserDiscoveredExtension(e) || isPiBuiltinExtension(e)).length;
  }
  return official + locals.length;
}

/** Shortens a home-directory path to `~/…` for display. */
export function displayExtensionPath(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, "~");
}

/** Plain-language source tag for one discovered extension. */
export function extensionSourceLabel(entry: DiscoveredExtensionEntry, zh: boolean): string {
  switch (entry.sourceKind) {
    case "pi-user":
      return zh ? "用户目录" : "User folder";
    case "pi-project":
      return zh ? "当前项目" : "This project";
    case "pi-package":
      return zh ? "Pi 包" : "Pi package";
    case "drone-local":
      return zh ? "本地添加" : "Added locally";
    case "pi-builtin":
      return zh ? "Pi 内置" : "Pi built-in";
    default:
      return zh ? "随包" : "Bundled";
  }
}

/** The one state tag a row shows, or null when the extension simply runs. */
export function extensionStateLabel(
  entry: DiscoveredExtensionEntry,
  zh: boolean,
): { readonly text: string; readonly tone: "warn" | "default" } | null {
  if (entry.missing) return { text: zh ? "未安装" : "Not installed", tone: "warn" };
  if (entry.shadowedByBundled) return { text: zh ? "已由随包版本替代" : "Replaced by bundled version", tone: "default" };
  if (!entry.enabledNative) return { text: zh ? "Pi 设置已禁用" : "Disabled in Pi settings", tone: "warn" };
  return null;
}

export interface DiscoveredExtensionGroupsProps {
  readonly userEntries: readonly DiscoveredExtensionEntry[];
  readonly builtinEntries: readonly DiscoveredExtensionEntry[];
  readonly togglingId: string | null;
  readonly onToggle: (entry: DiscoveredExtensionEntry, next: boolean) => void;
  readonly onRemove: (entry: DiscoveredExtensionEntry) => void;
}

function DiscoveredRow(props: {
  readonly entry: DiscoveredExtensionEntry;
  readonly index: number;
  readonly busy: boolean;
  readonly onToggle: (next: boolean) => void;
  readonly onRemove: () => void;
}) {
  const zh = () => language() === "zh";
  const state = () => extensionStateLabel(props.entry, zh());
  return (
    <View
      testID={`resources-discovered-ext-row-${props.entry.id}`}
      style={{ ...shelfRowStyle(props.index), flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
    >
      <View style={{ flex: 1, gap: 2, minWidth: 180 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{props.entry.label}</Text>
          <MetaTag testID={`resources-discovered-ext-source-${props.entry.id}`}>{extensionSourceLabel(props.entry, zh())}</MetaTag>
          <If when={Boolean(props.entry.version)}>
            <MetaTag>{`v${props.entry.version}`}</MetaTag>
          </If>
          <If when={state() !== null}>
            <MetaTag testID={`resources-discovered-ext-state-${props.entry.id}`} tone={state()?.tone ?? "default"}>
              {state()?.text ?? ""}
            </MetaTag>
          </If>
        </View>
        <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {displayExtensionPath(props.entry.path || props.entry.source || "")}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <If when={props.entry.toggleable}>
          <Switch
            testID={`resources-discovered-ext-switch-${props.entry.id}`}
            checked={!props.entry.disabledByDrone}
            disabled={props.busy}
            onCheckedChange={props.onToggle}
            accessibilityLabel={props.entry.label}
          />
        </If>
        <If when={props.entry.removable}>
          <V2Button testID={`resources-discovered-ext-remove-${props.entry.id}`} variant="ghost" size="xs" onPress={props.onRemove}>
            {zh() ? "移除" : "Remove"}
          </V2Button>
        </If>
      </View>
    </View>
  );
}

function BuiltinRow(props: { readonly entry: DiscoveredExtensionEntry; readonly index: number }) {
  const zh = () => language() === "zh";
  const on = () => props.entry.enabled && props.entry.enabledNative;
  return (
    <View
      testID={`resources-pi-builtin-ext-row-${props.entry.id}`}
      style={{ ...shelfRowStyle(props.index), flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", flex: 1, minWidth: 180 }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{props.entry.label}</Text>
        <MetaTag>{extensionSourceLabel(props.entry, zh())}</MetaTag>
      </View>
      <StatusChip testID={`resources-pi-builtin-ext-status-${props.entry.id}`} tone={on() ? "ok" : "warn"}>
        {on() ? (zh() ? "生效中" : "Active") : (zh() ? "Pi 设置已禁用" : "Disabled in Pi settings")}
      </StatusChip>
    </View>
  );
}

/**
 * The Pi-native groups of 资源库 › 拓展: the user's own extensions (Pi user folder, this project,
 * Pi packages, locally added folders) with real switches, and Pi's built-in extensions read-only.
 */
export function DiscoveredExtensionGroups(props: DiscoveredExtensionGroupsProps) {
  const zh = () => language() === "zh";
  return (
    <>
      <ShelfCard
        testID="resources-extensions-pi-card"
        title={zh() ? "Pi 用户与项目扩展" : "Pi user & project extensions"}
        count={props.userEntries.length}
        hint={zh()
          ? "Pi 用户目录、当前项目与 Pi 包里的扩展。这里的开关只影响本应用的对话，不改 Pi 自己的设置。"
          : "Extensions from your Pi folder, this project and Pi packages. Switches here only affect this app's conversations."}
      >
        <If when={props.userEntries.length === 0}>
          <ShelfEmpty text={zh() ? "没有发现用户或项目扩展。" : "No user or project extensions found."} />
        </If>
        <View style={{ gap: 10 }}>
          <Each of={props.userEntries} key={(e) => e.id}>
            {(entry, idx) => (
              <DiscoveredRow
                entry={entry()}
                index={idx()}
                busy={props.togglingId === entry().id}
                onToggle={(next) => props.onToggle(entry(), next)}
                onRemove={() => props.onRemove(entry())}
              />
            )}
          </Each>
        </View>
      </ShelfCard>
      <If when={props.builtinEntries.length > 0}>
        <ShelfCard
          testID="resources-extensions-pi-builtin-card"
          title={zh() ? "Pi 内置扩展" : "Pi built-in extensions"}
          count={props.builtinEntries.length}
          hint={zh() ? "随 Pi 自带，只能在 Pi 设置里开关。" : "Shipped with Pi; switch them in Pi settings."}
        >
          <View style={{ gap: 10 }}>
            <Each of={props.builtinEntries} key={(e) => e.id}>
              {(entry, idx) => <BuiltinRow entry={entry()} index={idx()} />}
            </Each>
          </View>
        </ShelfCard>
      </If>
    </>
  );
}
