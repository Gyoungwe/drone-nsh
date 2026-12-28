import { Text, View, type TextStyle } from "nsh";
import { PressableRow, UiIcon, V2Button } from "../../../primitives";
import { accentSoft, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { packIcon } from "./pack-icons";
import { copy } from "./strings-plugins";
import type { PackProps } from "./use-plugin-hub-state";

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
      accentSoft(), palette().surfaceSubtle][props.index] }}>
    <UiIcon name="book-open" iconUri={packIcon(props.index)} size={Math.round(size() * 0.62)} />
  </View>;
}
export function Badge(props: { label: string; warning?: boolean }) {
  return <View style={{ backgroundColor: props.warning ? palette().warnSurface : accentSoft(), paddingVertical: SPACE.xs,
    paddingHorizontal: SPACE.sm, borderRadius: RADIUS.tag, alignSelf: "center" }}>
    <Text style={type("xs", props.warning ? palette().info : palette().primary, true)}>{props.label}</Text>
  </View>;
}
export function Status(props: PackProps) {
  const hub = props.hub;
  const pack = () => props.pack;
  const count = () => pack().providers.filter(s => hub.grant(pack().id, s.provider)?.accountId).length;
  return <Badge warning={hub.paused(pack())} label={hub.paused(pack()) ? copy("review") :
    count() ? copy("linked") + count() + "/" + pack().providers.length :
    pack().providers.some(s => s.required) ? copy("connect") : copy("noAccount")} />;
}
export function Install(props: PackProps) {
  return <V2Button size="sm" touchSlop variant={props.pack.installed ? "ghost" : "secondary"} selected={props.pack.installed}
    testID={"install-" + props.pack.id} onPress={() => props.hub.act(props.pack.id, { type: "install", installed: !props.pack.installed })}>
    {props.pack.installed ? copy("added") : copy("addLabel")}
  </V2Button>;
}
export function stats({ skills, servers, views }: PackProps["pack"]) {
  return [skills.length + " Skill", servers.length + " MCP", views.length + copy("ui")].join("  ·  ");
}

export function FilterPill(props: { label: string; active: boolean; onPress: () => void; testID?: string }) {
  return <PressableRow selected={props.active} testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress}
    hitSlop={{ top: SPACE.sm, bottom: SPACE.sm }} radius={RADIUS.pill} style={{ minHeight: 28, paddingHorizontal: SPACE.mdOptical,
      justifyContent: "center", borderWidth: 1, borderColor: props.active ? palette().primary : palette().border,
      backgroundColor: props.active ? accentSoft() : palette().surface }}>
    <Text style={type("xs", props.active ? palette().primary : palette().inkMuted, true)}>{props.label}</Text>
  </PressableRow>;
}
