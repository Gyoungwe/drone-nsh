import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { HarnessConfigSnapshot, HarnessOverridePayload, HarnessScope } from "../../client";
import { motionTransition } from "../../motion";
import { CountBadge } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  clampedCount,
  HARNESS_PIPELINE_NODES,
  pipelineNodeCount,
  type HarnessPipelineNodeId,
} from "./harness-canvas-helpers";
import { shortHash } from "./harness-helpers";
import { harnessT } from "./harness-strings";
import { settingsCardStyle } from "./SettingsSectionCard";
import { iaT } from "./strings-ia";

export interface HarnessPipelineCanvasProps {
  snapshot: HarnessConfigSnapshot;
  scope: HarnessScope;
  draft: HarnessOverridePayload;
  numberInputs: Record<string, string>;
  selected: HarnessPipelineNodeId;
  saving: boolean;
  onSelect: (node: HarnessPipelineNodeId) => void;
  onSelectScope: (scope: HarnessScope) => void;
}

export function harnessNodeTitle(node: HarnessPipelineNodeId): string {
  switch (node) {
    case "promptFragments":
      return harnessT("modPrompt");
    case "domainAliases":
      return harnessT("modAliases");
    case "deliveryStyle":
      return harnessT("modDelivery");
    case "evaporation":
      return harnessT("modEvaporation");
    case "effective":
      return harnessT("nodeEffective");
  }
}

/** Layered architecture view: scope flow on top, then the five pipeline stages joined by arrows. */
export function HarnessPipelineCanvas(props: HarnessPipelineCanvasProps) {
  const summary = (node: HarnessPipelineNodeId): string => {
    const d = props.draft;
    switch (node) {
      case "promptFragments": {
        const list = d.promptFragments ?? [];
        if (list.length === 0) return `${iaT("nodeBuiltin")} · ${iaT("fragmentsSummary", { count: props.snapshot.builtin.promptFragments.length + 1 })}`;
        return `${list.length} ${harnessT("nodeRules")} · ${list.filter((f) => f.enabled).length} ${harnessT("nodeRulesOn")}`;
      }
      case "domainAliases": {
        const entries = Object.values(d.domainAliases ?? {}).filter((t) => t.length > 0);
        if (entries.length === 0) {
          const builtinDomains = Object.keys(props.snapshot.builtin.domainAliases).length || props.snapshot.builtinDomainIds.length;
          return `${iaT("nodeBuiltin")} · ${builtinDomains} ${harnessT("nodeDomains")}`;
        }
        const kw = entries.reduce((sum, t) => sum + t.length, 0);
        return `${entries.length} ${harnessT("nodeDomains")} · ${kw} ${harnessT("nodeKeywords")}`;
      }
      case "deliveryStyle": {
        const eff = props.snapshot.effective.deliveryStyle;
        const v = d.deliveryStyle?.verbosity ?? eff.verbosity;
        const l = d.deliveryStyle?.language ?? eff.language;
        const vLabel = v === "concise" ? harnessT("verbosityConcise") : v === "detailed" ? harnessT("verbosityDetailed") : harnessT("verbosityBalanced");
        const lLabel = l === "zh" ? harnessT("languageZh") : l === "en" ? harnessT("languageEn") : harnessT("languageAuto");
        return `${vLabel} · ${lLabel}`;
      }
      case "evaporation": {
        const n = pipelineNodeCount("evaporation", props.snapshot, d, props.numberInputs);
        return n === 0 ? `${iaT("nodeBuiltin")} · ${iaT("paramsSummary", { count: Object.keys(props.snapshot.builtin.evaporation).length })}` : `${n} ${harnessT("nodeThresholds")}`;
      }
      case "effective": {
        const clamped = clampedCount(props.snapshot);
        const base = `${props.snapshot.diffs.length} ${harnessT("nodeChanges")}`;
        return clamped > 0 ? `${base} · ${clamped} ${harnessT("nodeClamped")}` : base;
      }
    }
  };

  const flowChip = (label: string, active: boolean, testID: string, onPress: () => void) => (
    <Button
      testID={testID}
      disabled={props.saving}
      onPress={onPress}
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: active ? palette().primary : palette().border,
        backgroundColor: active ? palette().surfaceSubtle : palette().canvas,
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: active ? "600" : "400", color: active ? palette().ink : palette().inkMuted }}>
        {label}
      </Text>
    </Button>
  );

  const arrow = () => <Text style={{ fontSize: 11, color: palette().inkSubtle }}>──▶</Text>;

  return (
    <View
      testID="harness-pipeline-canvas"
      style={{ ...settingsCardStyle(), padding: 14, gap: 12 }}
    >
      <View testID="harness-scope-flow" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        {flowChip(harnessT("flowGlobal"), props.scope === "global", "harness-flow-global", () => props.onSelectScope("global"))}
        {arrow()}
        {flowChip(harnessT("flowProject"), props.scope === "project", "harness-flow-project", () => props.onSelectScope("project"))}
        {arrow()}
        {flowChip(harnessT("flowEffective"), props.selected === "effective", "harness-flow-effective", () => props.onSelect("effective"))}
        <Text style={{ fontSize: 11, color: palette().inkSubtle, marginLeft: 6 }}>{harnessT("canvasHint")}</Text>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", gap: 6 }}>
        <Each of={[...HARNESS_PIPELINE_NODES]} key={(id) => id}>
          {(id, index) => {
            const node = () => id();
            const selected = () => props.selected === node();
            const isOutput = () => node() === "effective";
            return (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexGrow: 1, flexBasis: 150, minWidth: 0 }}>
                <If when={index() > 0}>{arrow()}</If>
                <Button
                  testID={isOutput() ? "harness-node-effective" : `harness-mod-${node()}`}
                  selected={selected()}
                  onPress={() => props.onSelect(node())}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: 10,
                    gap: 4,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: selected() ? palette().primary : "transparent",
                    backgroundColor: palette().surfaceSubtle,
                    ...motionTransition("colors", "micro"),
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ fontSize: 10, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {isOutput() ? shortHash(props.snapshot.effectiveHash) : `${harnessT("nodeStage")} ${index() + 1}`}
                    </Text>
                    <CountBadge
                      testID={isOutput() ? "harness-node-effective-badge" : `harness-mod-badge-${node()}`}
                      count={pipelineNodeCount(node(), props.snapshot, props.draft, props.numberInputs)}
                    />
                  </View>
                  <Text style={{ numberOfLines: 1, textOverflow: "ellipsis",  fontSize: 12, fontWeight: selected() ? "600" : "500", color: palette().ink }}>
                    {harnessNodeTitle(node())}
                  </Text>
                  <If when={!isOutput()}>
                    <Text
                      testID={`harness-node-origin-${node()}`}
                      style={{ fontSize: 10, fontWeight: "600", color: pipelineNodeCount(node(), props.snapshot, props.draft, props.numberInputs) > 0 ? palette().warn : palette().ok }}
                    >
                      {pipelineNodeCount(node(), props.snapshot, props.draft, props.numberInputs) > 0 ? iaT("nodeOverridden") : iaT("nodeBuiltin")}
                    </Text>
                  </If>
                  <Text testID={`harness-node-summary-${node()}`} style={{ numberOfLines: 1, textOverflow: "ellipsis",  fontSize: 11, color: palette().inkMuted }}>
                    {summary(node())}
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
