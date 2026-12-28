import { Text, View, type TextStyle } from "nsh";
import { PressableRow, UiIcon, V2Button } from "../../../primitives";
import { accentSoft, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { packIcon } from "./pack-icons";
import { copy } from "./strings-plugins";
import type { PackProps } from "./use-plugin-hub-state";

export const HUB_LAYOUT = {
  searchWidth: 420,
  commandColWidth: 180,
  accountLabelWidth: 200,
  accountSecretWidth: 240,
  consumerNameWidth: 200,
  heroStackWidth: 800,
  docScrollMaxHeight: 420,
} as const;

export const row = { flexDirection: "row", alignItems: "center", gap: SPACE.sm } as const;
export const wrap = { ...row, flexWrap: "wrap" } as const;
export const grow = { flex: 1, minWidth: 0, minHeight: 0 } as const;
export const rule = () => ({ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.lg });
export const type = (size: keyof typeof TYPOGRAPHY.fontSize = "md", color = palette().ink, strong = false): TextStyle => ({
  fontSize: TYPOGRAPHY.fontSize[size], color, fontWeight: strong ? "600" : "400", fontVariant: [...TYPOGRAPHY.tabularNums],
});
export const note = () => type("sm", palette().inkMuted);

export function Mark(props: { index: number; size?: number }) {
  const size = () => props.size ?? 44;
  return <View style={{ width: size(), height: size(), borderRadius: RADIUS.avatar, alignItems: "center", justifyContent: "center",
    backgroundColor: [accentSoft(), palette().surfaceSubtle, palette().warnSurface, palette().infoSurface, palette().okSurface,
      accentSoft(), palette().surfaceSubtle][props.index] ?? palette().surfaceSubtle }}>
    <UiIcon name="book-open" iconUri={packIcon(props.index)} size={Math.round(size() * 0.62)} />
  </View>;
}

export function Badge(props: { label: string; warning?: boolean }) {
  return <View style={{ backgroundColor: props.warning ? palette().warnSurface : accentSoft(), paddingVertical: SPACE.xs,
    paddingHorizontal: SPACE.sm, borderRadius: RADIUS.tag, alignSelf: "center" }}>
    <Text style={type("xs", props.warning ? palette().warn : palette().primary, true)}>{props.label}</Text>
  </View>;
}

export function Status(props: PackProps) {
  const hub = props.hub;
  const pack = () => props.pack;
  const labelAndTone = (): { readonly label: string; readonly warning: boolean } => {
    const p = pack();
    if (hub.paused(p)) return { label: copy("review"), warning: true };
    if (p.providers.length > 0) {
      const count = p.providers.filter(s => hub.grant(p.id, s.provider)?.accountId).length;
      if (count > 0) return { label: `${copy("linked")}${count}/${p.providers.length}`, warning: false };
      if (p.providers.some(s => s.required)) return { label: copy("connect"), warning: true };
      return { label: copy("noAccount"), warning: false };
    }
    const prefix = `${p.id}/`;
    const activeGrants = Object.entries(hub.data().grants).filter(([k, g]) => k.startsWith(prefix) && Boolean(g.accountId) && !g.paused).length;
    if (activeGrants > 0) return { label: `${copy("linked")}${activeGrants}`, warning: false };
    if (p.accountStatus === "missing" || p.requiresAccount) {
      if (p.accountStatus === "ready") return { label: copy("linkedShort"), warning: false };
      return { label: copy("connect"), warning: true };
    }
    return { label: copy("noAccount"), warning: false };
  };
  return <Badge warning={labelAndTone().warning} label={labelAndTone().label} />;
}

export function Install(props: PackProps) {
  const busy = () => props.hub.isBusy(`install:${props.pack.id}`);
  const label = () => {
    if (busy()) return props.pack.installed ? copy("removingPack") : copy("addingPack");
    return props.pack.installed ? copy("added") : copy("addLabel");
  };
  return <V2Button
    size="sm"
    touchSlop
    variant={props.pack.installed ? "ghost" : "secondary"}
    selected={props.pack.installed}
    disabled={busy()}
    testID={"install-" + props.pack.id}
    onPress={() => {
      if (props.pack.installed) props.hub.requestUninstall(props.pack);
      else props.hub.act(props.pack.id, { type: "install", installed: true });
    }}
  >
    {label()}
  </V2Button>;
}

export function stats(pack: PackProps["pack"]) {
  const skillCount = pack.skills.length > 0 ? pack.skills.length : (pack.skillCount ?? 0);
  const mcpCount = pack.servers.length > 0 ? pack.servers.length : (pack.mcpCount ?? 0);
  const viewCount = pack.views.length > 0 ? pack.views.length : (pack.viewCount ?? 0);
  return [`${skillCount} Skill`, `${mcpCount} MCP`, `${viewCount}${copy("ui")}`].join(" · ");
}

const DATASET_PROMPT_RE = /数据|表格|试验|不良事件|靶点|药物|对比|csv|tsv|vcf|dataset|trial|fda|adverse|table|cohort/i;
const CITATION_PROMPT_RE = /引文|文献|稿件|论文|引用|预印本|citation|manuscript|paper|literature|preprint|bibtex/i;

export function resolvePromptViewer(pack: PackProps["pack"], promptText: string, index?: number) {
  if (index !== undefined) {
    const explicit = pack.promptItems?.[index]?.viewId;
    if (explicit) return explicit;
  }
  if (!pack.views.length) return undefined;
  if (pack.views.length === 1) return pack.views[0]!.id;
  if (DATASET_PROMPT_RE.test(promptText) && !CITATION_PROMPT_RE.test(promptText)) {
    return pack.views.find(v => v.id === "dataset")?.id ?? pack.views[0]!.id;
  }
  if (CITATION_PROMPT_RE.test(promptText)) {
    return pack.views.find(v => v.id === "citations")?.id ?? pack.views[0]!.id;
  }
  return pack.views[0]!.id;
}

export function FilterPill(props: { label: string; active: boolean; onPress: () => void; testID?: string }) {
  return <PressableRow selected={props.active} testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress}
    hitSlop={{ top: SPACE.sm, bottom: SPACE.sm }} radius={RADIUS.pill} style={{ minHeight: 28, paddingHorizontal: SPACE.mdOptical,
      justifyContent: "center", borderWidth: 1, borderColor: props.active ? palette().primary : palette().border,
      backgroundColor: props.active ? accentSoft() : palette().surface }}>
    <Text style={type("xs", props.active ? palette().primary : palette().inkMuted, true)}>{props.label}</Text>
  </PressableRow>;
}
