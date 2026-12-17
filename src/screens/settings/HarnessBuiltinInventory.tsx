import { Text, View } from "nsh";
import type { HarnessConfigSnapshot, HarnessEvaporationKey } from "../../client";
import { MetaTag } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { evaporationFieldLabel, harnessT } from "./harness-strings";
import { SettingsSectionCard, settingsInsetStyle } from "./SettingsSectionCard";
import { iaT } from "./strings-ia";

export type InventoryState = "builtin" | "active" | "overridden" | "locked";

export interface InventoryRow {
  readonly id: string;
  readonly label: string;
  readonly value?: string;
  /** Every row is built in unless `custom` (an item that exists only in an override layer). */
  readonly custom?: boolean;
  readonly state: Exclude<InventoryState, "builtin">;
}

export interface InventoryGroup {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly InventoryRow[];
}

const EVAP_KEYS: readonly HarnessEvaporationKey[] = [
  "snipThreshold",
  "pruneThreshold",
  "summarizeThreshold",
  "protectedHeadLines",
  "protectedTailLines",
  "budgetTokens",
  "protectedTokens",
];

function isOverridden(snapshot: HarnessConfigSnapshot, path: string): boolean {
  const source = snapshot.provenance[path]?.source;
  return source === "global" || source === "project";
}

function verbosityLabel(v: string): string {
  return v === "concise" ? harnessT("verbosityConcise") : v === "detailed" ? harnessT("verbosityDetailed") : harnessT("verbosityBalanced");
}

function languageLabel(l: string): string {
  return l === "zh" ? harnessT("languageZh") : l === "en" ? harnessT("languageEn") : harnessT("languageAuto");
}

function fmtValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "✓" : "—";
  if (typeof value === "number") return value.toLocaleString("en-US");
  const text = String(value ?? "").trim();
  return text || "—";
}

/** Built-in items of every customizable stage, each marked active or overridden from provenance. */
export function buildBuiltinInventory(snapshot: HarnessConfigSnapshot): InventoryGroup[] {
  const builtin = snapshot.builtin;
  const effective = snapshot.effective;

  const builtinIds = new Set(builtin.promptFragments.map((f) => f.id));
  const promptOverridden = isOverridden(snapshot, "promptFragments");
  const promptRows: InventoryRow[] = [
    { id: "prompt-core", label: iaT("builtinPromptEmpty"), state: "active" },
    ...builtin.promptFragments.map((f): InventoryRow => {
      const eff = effective.promptFragments.find((e) => e.id === f.id);
      const changed = promptOverridden && (!eff || eff.enabled !== f.enabled || eff.content !== f.content);
      return { id: `prompt-${f.id}`, label: f.title || f.id, state: changed ? "overridden" : "active" };
    }),
    ...effective.promptFragments
      .filter((f) => !builtinIds.has(f.id))
      .map((f): InventoryRow => ({ id: `prompt-${f.id}`, label: f.title || f.id, custom: true, state: "overridden" })),
  ];

  const domainIds = [...new Set([...snapshot.builtinDomainIds, ...Object.keys(builtin.domainAliases)])];
  const domainRows = domainIds.map((d): InventoryRow => {
    const overridden = isOverridden(snapshot, `domainAliases.${d}`);
    const count = (overridden ? effective.domainAliases[d] : builtin.domainAliases[d])?.length ?? 0;
    return { id: `domain-${d}`, label: d, value: iaT("keywords", { count }), state: overridden ? "overridden" : "active" };
  });

  const ds = effective.deliveryStyle;
  const deliveryBase: InventoryRow[] = [
    { id: "delivery-verbosity", label: harnessT("verbosityLabel"), value: verbosityLabel(ds.verbosity), state: "active" },
    { id: "delivery-language", label: harnessT("languageLabel"), value: languageLabel(ds.language), state: "active" },
    { id: "delivery-includeEvidenceSummary", label: harnessT("evidenceLabel"), value: fmtValue(ds.includeEvidenceSummary), state: "active" },
    { id: "delivery-customNote", label: harnessT("customNoteLabel"), value: fmtValue(ds.customNote), state: "active" },
  ];
  const deliveryRows = deliveryBase.map((row): InventoryRow => {
    const key = row.id.replace("delivery-", "");
    return isOverridden(snapshot, `deliveryStyle.${key}`) ? { ...row, state: "overridden" } : row;
  });

  const evapRows = EVAP_KEYS.map((k): InventoryRow => ({
    id: `evap-${k}`,
    label: evaporationFieldLabel(k),
    value: fmtValue(effective.evaporation[k] ?? builtin.evaporation[k]),
    state: isOverridden(snapshot, `evaporation.${k}`) ? "overridden" : "active",
  }));

  const redlineRows: InventoryRow[] = (
    ["redlinePermissions", "redlineTrust", "redlineSeal", "redlineReview", "redlineBio"] as const
  ).map((key) => ({ id: `redline-${key}`, label: iaT(key), state: "locked" }));

  return [
    { id: "promptFragments", title: iaT("builtinPrompt"), rows: promptRows },
    { id: "domainAliases", title: iaT("builtinDomains"), rows: domainRows },
    { id: "deliveryStyle", title: iaT("builtinDelivery"), rows: deliveryRows },
    { id: "evaporation", title: iaT("builtinEvaporation"), rows: evapRows },
    { id: "redlines", title: iaT("builtinRedlines"), rows: redlineRows },
  ];
}

function StateBadges(props: { row: InventoryRow }) {
  const second = () =>
    props.row.state === "overridden"
      ? { tone: "warn" as const, text: iaT("badgeOverridden") }
      : props.row.state === "locked"
        ? { tone: "default" as const, text: iaT("badgeLocked") }
        : { tone: "accent" as const, text: iaT("badgeActive") };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
      <If when={!props.row.custom}>
        <MetaTag testID={`harness-builtin-badge-${props.row.id}`}>{iaT("badgeBuiltin")}</MetaTag>
      </If>
      <MetaTag testID={`harness-builtin-state-${props.row.id}`} tone={second().tone}>
        {second().text}
      </MetaTag>
    </View>
  );
}

/** 自定义: what ships built in, and which of it is active or overridden right now. */
export function HarnessBuiltinInventory(props: { snapshot: HarnessConfigSnapshot }) {
  const groups = () => buildBuiltinInventory(props.snapshot);
  return (
    <SettingsSectionCard testID="harness-builtin-inventory" title={iaT("builtinTitle")} subtitle={iaT("builtinSubtitle")}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <Each of={groups()} key={(g) => g.id}>
          {(group) => (
            <View
              testID={`harness-builtin-group-${group().id}`}
              style={{ ...settingsInsetStyle(), flexGrow: 1, flexBasis: 280, minWidth: 0 }}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{group().title}</Text>
              <Each of={[...group().rows]} key={(r) => r.id}>
                {(row) => (
                  <View
                    testID={`harness-builtin-row-${row().id}`}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                  >
                    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={{ flexShrink: 1, fontSize: 12, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {row().label}
                      </Text>
                      <If when={row().value !== undefined}>
                        <Text
                          style={{
                            flexShrink: 1,
                            fontSize: 11,
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {row().value!}
                        </Text>
                      </If>
                    </View>
                    <StateBadges row={row()} />
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
    </SettingsSectionCard>
  );
}
