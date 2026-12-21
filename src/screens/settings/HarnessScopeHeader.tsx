import { Text, View } from "nsh";
import type { HarnessScope, HarnessSealStatus } from "../../client";
import { InlineBanner, Segmented, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { harnessT } from "./harness-strings";
import { iaT } from "./strings-ia";

export interface HarnessScopeHeaderProps {
  scope: HarnessScope;
  /** Project layer cannot be edited: no project open, or the open project is not trusted. */
  readOnly: boolean;
  hasProject: boolean;
  trusting: boolean;
  sealState: HarnessSealStatus | "skipped";
  otherScopeTampered: HarnessScope | null;
  saving: boolean;
  hasErrors: boolean;
  onSelectScope: (next: HarnessScope) => void;
  onTrustProject: () => void;
  onReseal: () => void;
  onResetDefaults: () => void;
}

/** One line: page title and plain-language intro on the left, the only scope switch on the right. */
export function HarnessScopeHeader(props: HarnessScopeHeaderProps) {
  return (
    <View style={{ gap: 10 }}>
      <View
        testID="harness-scope-bar"
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}
      >
        <View testID="harness-page-header" style={{ flex: 1, minWidth: 260, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>{iaT("customizeTitle")}</Text>
          <Text style={{ fontSize: 12, color: palette().inkMuted }}>{iaT("customizeSubtitle")}</Text>
        </View>
        <Segmented<HarnessScope>
          testID="harness-scope-segmented"
          label={harnessT("scopeAria")}
          size="sm"
          value={props.scope}
          options={[
            { value: "global", label: harnessT("scopeGlobal"), disabled: props.saving, testID: "harness-scope-global" },
            { value: "project", label: harnessT("scopeProject"), disabled: props.saving, testID: "harness-scope-project" },
          ]}
          onChange={props.onSelectScope}
        />
      </View>

      <If when={props.readOnly}>
        <View
          testID="harness-readonly-hint"
          style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8 }}
        >
          <Text testID="harness-project-lock-badge" style={{ fontSize: 12, color: palette().inkMuted }}>
            {props.hasProject ? harnessT("projectUntrustedHint") : harnessT("projectNoneHint")}
          </Text>
          <If when={props.hasProject}>
            <V2Button
              testID="harness-trust-project-btn"
              variant="secondary"
              size="xs"
              disabled={props.trusting || props.saving}
              onPress={props.onTrustProject}
            >
              {props.trusting ? harnessT("trustProjectBusy") : harnessT("trustProject")}
            </V2Button>
          </If>
        </View>
      </If>

      <If when={props.sealState === "tampered"}>
        <InlineBanner
          testID="harness-tampered-banner"
          tone="err"
          title={harnessT("sealTamperedTitle")}
          actions={
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <V2Button
                testID="harness-tampered-reseal-btn"
                variant="primary"
                size="xs"
                disabled={props.readOnly || props.saving || props.hasErrors}
                onPress={props.onReseal}
              >
                {harnessT("resealAction")}
              </V2Button>
              <V2Button
                testID="harness-tampered-reset-btn"
                variant="secondary"
                size="xs"
                disabled={props.readOnly || props.saving}
                onPress={props.onResetDefaults}
              >
                {harnessT("resetDefaultAction")}
              </V2Button>
            </View>
          }
        >
          {harnessT("sealTamperedBody")}
        </InlineBanner>
      </If>

      <If when={props.otherScopeTampered !== null}>
        <InlineBanner
          testID="harness-other-scope-tampered-banner"
          tone="warn"
          title={harnessT("otherScopeTamperedTitle")}
          actions={
            <V2Button
              testID="harness-switch-tampered-scope-btn"
              variant="secondary"
              size="xs"
              disabled={props.saving}
              onPress={() => {
                if (props.otherScopeTampered) props.onSelectScope(props.otherScopeTampered);
              }}
            >
              {harnessT("switchTamperedScopeAction")}
            </V2Button>
          }
        >
          {harnessT("otherScopeTamperedBody")}
        </InlineBanner>
      </If>
    </View>
  );
}
