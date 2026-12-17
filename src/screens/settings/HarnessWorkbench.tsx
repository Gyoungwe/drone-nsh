import { Text, View, type JSX } from "nsh";
import type { HarnessConfigSnapshot, HarnessEvaporationKey, HarnessOverridePayload } from "../../client";
import { V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import type { HarnessWorkbenchView } from "./harness-canvas-helpers";
import type { HarnessModuleId } from "./harness-helpers";
import { harnessT } from "./harness-strings";
import { DomainAliasesEditor } from "./HarnessEditorModules";
import { harnessNodeHint, harnessNodeTitle } from "./HarnessPipelineCanvas";
import { HarnessRuleLane } from "./HarnessRuleLane";
import { BuiltinRulesPanel, DeliveryStyleForm, EvaporationForm, RedlinesList } from "./HarnessStageForms";
import { SettingsSectionCard } from "./SettingsSectionCard";

export interface HarnessWorkbenchProps {
  view: HarnessWorkbenchView;
  snapshot: HarnessConfigSnapshot;
  draft: HarnessOverridePayload;
  numberInputs: Record<string, string>;
  readOnly: boolean;
  saving: boolean;
  hasErrors: boolean;
  dirty: boolean;
  wide: boolean;
  resetKey: number;
  /** The selected stage has a saved customization in this scope (offers 重置本项). */
  stageCustomized: boolean;
  confirmResetModule: boolean;
  effectivePane: JSX.Element;
  onPatchDraft: (patch: HarnessOverridePayload) => void;
  onEditNumber: (key: HarnessEvaporationKey, value: string) => void;
  onSave: () => void;
  onRevert: () => void;
  onRequestResetModule: () => void;
  onConfirmResetModule: () => void;
  onCancelResetModule: () => void;
}

const GUIDE: Record<HarnessModuleId, "promptGuide" | "aliasesGuide" | "deliveryGuide" | "evaporationGuide"> = {
  promptFragments: "promptGuide",
  domainAliases: "aliasesGuide",
  deliveryStyle: "deliveryGuide",
  evaporation: "evaporationGuide",
};

/** Layer two: the built-in ⇄ custom workbench for the selected stage, with save / revert in its header. */
export function HarnessWorkbench(props: HarnessWorkbenchProps) {
  const stage = (): HarnessModuleId | null =>
    props.view === "redlines" || props.view === "effective" ? null : props.view;

  const title = () => {
    const s = stage();
    if (s) return harnessNodeTitle(s);
    return props.view === "redlines" ? harnessT("redlinesTitle") : harnessT("effectiveTitle");
  };
  const subtitle = () => {
    const s = stage();
    if (s) return props.readOnly ? harnessNodeHint(s) : `${harnessNodeHint(s)} · ${harnessT(GUIDE[s])}`;
    return props.view === "redlines" ? harnessT("redlinesHint") : harnessT("effectiveHint");
  };

  const saveBar = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
      <If when={props.dirty && !props.readOnly}>
        <View testID="harness-dirty-badge" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().warn }} />
          <Text style={{ fontSize: 12, color: palette().warn }}>{harnessT("dirtyBadge")}</Text>
        </View>
        <V2Button testID="harness-revert-btn" variant="ghost" size="sm" disabled={props.saving} onPress={props.onRevert}>
          {harnessT("revert")}
        </V2Button>
        <V2Button testID="harness-save-btn" variant="primary" size="sm" disabled={props.saving || props.hasErrors} onPress={props.onSave}>
          {props.saving ? harnessT("saving") : harnessT("save")}
        </V2Button>
      </If>
      <If when={!props.dirty && !props.readOnly && stage() !== null && props.stageCustomized}>
        <If when={!props.confirmResetModule}>
          <V2Button testID="harness-reset-module-btn" variant="ghost" size="sm" disabled={props.saving} onPress={props.onRequestResetModule}>
            {harnessT("resetModule")}
          </V2Button>
        </If>
        <If when={props.confirmResetModule}>
          <V2Button testID="harness-reset-module-confirm" variant="destructive" size="xs" disabled={props.saving} onPress={props.onConfirmResetModule}>
            {harnessT("confirmResetModule")}
          </V2Button>
          <V2Button testID="harness-reset-module-cancel" variant="ghost" size="xs" onPress={props.onCancelResetModule}>
            {harnessT("cancel")}
          </V2Button>
        </If>
      </If>
    </View>
  );

  return (
    <SettingsSectionCard testID="harness-editor-pane" title={title()} subtitle={subtitle()} trailing={saveBar}>
      <If when={props.view === "promptFragments"}>
        <View
          testID="harness-rules-split"
          style={{ flexDirection: props.wide ? "row" : "column", alignItems: props.wide ? "flex-start" : "stretch", gap: 14 }}
        >
          <View style={props.wide ? { flex: 38, minWidth: 0 } : {}}>
            <BuiltinRulesPanel snapshot={props.snapshot} />
          </View>
          <View style={{ ...(props.wide ? { flex: 62, minWidth: 0 } : {}), gap: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{harnessT("myRulesTitle")}</Text>
            <HarnessRuleLane
              fragments={props.draft.promptFragments ?? []}
              readOnly={props.readOnly}
              onChange={(promptFragments) => props.onPatchDraft({ promptFragments })}
            />
          </View>
        </View>
      </If>

      <If when={props.view === "domainAliases"}>
        <DomainAliasesEditor
          domainIds={[...new Set([...props.snapshot.builtinDomainIds, ...Object.keys(props.snapshot.builtin.domainAliases)])]}
          builtinAliases={props.snapshot.builtin.domainAliases}
          aliases={props.draft.domainAliases ?? {}}
          readOnly={props.readOnly}
          resetKey={props.resetKey}
          onChange={(domainAliases) => props.onPatchDraft({ domainAliases })}
        />
      </If>

      <If when={props.view === "deliveryStyle"}>
        <DeliveryStyleForm snapshot={props.snapshot} draft={props.draft} readOnly={props.readOnly} onPatchDraft={props.onPatchDraft} />
      </If>

      <If when={props.view === "evaporation"}>
        <EvaporationForm snapshot={props.snapshot} numberInputs={props.numberInputs} readOnly={props.readOnly} onEditNumber={props.onEditNumber} />
      </If>

      <If when={props.view === "redlines"}>
        <RedlinesList />
      </If>

      <If when={props.view === "effective"}>{props.effectivePane}</If>
    </SettingsSectionCard>
  );
}
