import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { HarnessConfigSnapshot, HarnessOverridePayload } from "../../client";
import { motionTransition } from "../../motion";
import { accentSoft, palette, RADIUS } from "../../theme";
import { compactNumber, redlineItems } from "./harness-copy";
import { HARNESS_PIPELINE_NODES, type HarnessWorkbenchView } from "./harness-canvas-helpers";
import { countModuleOverrides, type HarnessModuleId } from "./harness-helpers";
import { harnessT, languageLabel, verbosityLabel } from "./harness-strings";
import { settingsCardStyle } from "./SettingsSectionCard";

export interface HarnessPipelineCanvasProps {
  snapshot: HarnessConfigSnapshot;
  draft: HarnessOverridePayload;
  numberInputs: Record<string, string>;
  selected: HarnessWorkbenchView;
  onSelect: (view: HarnessWorkbenchView) => void;
}

export function harnessNodeTitle(node: HarnessModuleId): string {
  switch (node) {
    case "promptFragments":
      return harnessT("modPrompt");
    case "domainAliases":
      return harnessT("modAliases");
    case "deliveryStyle":
      return harnessT("modDelivery");
    case "evaporation":
      return harnessT("modEvaporation");
  }
}

export function harnessNodeHint(node: HarnessModuleId): string {
  switch (node) {
    case "promptFragments":
      return harnessT("modPromptHint");
    case "domainAliases":
      return harnessT("modAliasesHint");
    case "deliveryStyle":
      return harnessT("modDeliveryHint");
    case "evaporation":
      return harnessT("modEvaporationHint");
  }
}

/** The one restrained "customized" mark: a small warm dot, optionally with a quiet label. */
export function CustomizedDot(props: { testID?: string; label?: boolean }) {
  return (
    <View testID={props.testID} style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
      <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().warn }} />
      <If when={Boolean(props.label)}>
        <Text style={{ fontSize: 11, color: palette().warn }}>{harnessT("customizedTag")}</Text>
      </If>
    </View>
  );
}

const STEP_MARKS = ["①", "②", "③", "④"] as const;

/** Layer one: the four stages in execution order, each a clickable node joined by thin arrows. */
export function HarnessPipelineCanvas(props: HarnessPipelineCanvasProps) {
  const overrides = (node: HarnessModuleId) => countModuleOverrides(props.draft, props.numberInputs, node);

  const summary = (node: HarnessModuleId): string => {
    const n = overrides(node);
    switch (node) {
      case "promptFragments":
        return n > 0 ? harnessT("nodeRulesCustom", { count: n }) : harnessT("nodeOnlyBuiltin");
      case "domainAliases": {
        const domains = new Set([...props.snapshot.builtinDomainIds, ...Object.keys(props.snapshot.builtin.domainAliases)]).size;
        const base = harnessT("nodeDomains", { count: domains });
        return n > 0 ? `${base} · ${harnessT("nodeKeywordsCustom", { count: n })}` : base;
      }
      case "deliveryStyle": {
        const eff = props.snapshot.effective.deliveryStyle;
        const ds = props.draft.deliveryStyle;
        return `${verbosityLabel(ds?.verbosity ?? eff.verbosity)} · ${languageLabel(ds?.language ?? eff.language)}`;
      }
      case "evaporation": {
        const raw = (props.numberInputs.budgetTokens ?? "").trim();
        const value = raw && Number.isFinite(Number(raw)) ? Number(raw) : props.snapshot.effective.evaporation.budgetTokens;
        return harnessT("nodeBudget", { value: compactNumber(value) });
      }
    }
  };

  const sideButton = (view: HarnessWorkbenchView, label: string, testID: string) => (
    <Button
      testID={testID}
      selected={props.selected === view}
      onPress={() => props.onSelect(view)}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: props.selected === view ? palette().primary : palette().border,
        backgroundColor: props.selected === view ? accentSoft() : "transparent",
        ...motionTransition("colors", "micro"),
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: props.selected === view ? "600" : "400", color: palette().inkMuted }}>{label}</Text>
    </Button>
  );

  return (
    <View testID="harness-pipeline-canvas" style={{ ...settingsCardStyle(), padding: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
        {sideButton("redlines", harnessT("redlinesBtn", { count: redlineItems().length }), "harness-node-redlines")}
        {sideButton("effective", harnessT("effectiveBtn"), "harness-node-effective")}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", gap: 6 }}>
        <Each of={[...HARNESS_PIPELINE_NODES]} key={(id) => id}>
          {(id, index) => {
            const selected = () => props.selected === id();
            return (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexGrow: 1, flexBasis: 170, minWidth: 0 }}>
                <If when={index() > 0}>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>──▶</Text>
                </If>
                <Button
                  testID={`harness-mod-${id()}`}
                  selected={selected()}
                  onPress={() => props.onSelect(id())}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    gap: 4,
                    borderRadius: RADIUS.control,
                    borderWidth: 1.5,
                    borderColor: selected() ? palette().primary : "transparent",
                    backgroundColor: selected() ? accentSoft() : palette().surfaceSubtle,
                    ...motionTransition("colors", "micro"),
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ numberOfLines: 1, textOverflow: "ellipsis", fontSize: 13, fontWeight: selected() ? "600" : "500", color: palette().ink }}>
                      {`${STEP_MARKS[index()] ?? ""} ${harnessNodeTitle(id())}`}
                    </Text>
                    <If when={overrides(id()) > 0}>
                      <CustomizedDot testID={`harness-node-dot-${id()}`} />
                    </If>
                  </View>
                  <Text testID={`harness-node-summary-${id()}`} style={{ numberOfLines: 1, textOverflow: "ellipsis", fontSize: 11, color: palette().inkMuted }}>
                    {summary(id())}
                  </Text>
                </Button>
              </View>
            );
          }}
        </Each>
      </View>
    </View>
  );
}
