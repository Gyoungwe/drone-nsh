import { Text, View } from "nsh";
import type { HarnessConfigSnapshot, HarnessScope, HarnessSealState } from "../../client";
import { CardFrame, InlineBanner, MetaTag, Segmented, StatusChip, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { harnessT } from "./harness-strings";

export interface HarnessScopeHeaderProps {
  snapshot: HarnessConfigSnapshot;
  scope: HarnessScope;
  projectLocked: boolean;
  readOnly: boolean;
  dirty: boolean;
  sealState: HarnessSealState | "skipped";
  otherScopeTampered: HarnessScope | null;
  saving: boolean;
  hasErrors: boolean;
  onSelectScope: (next: HarnessScope) => void;
  onReseal: () => void;
  onResetDefaults: () => void;
}

export function HarnessScopeHeader(props: HarnessScopeHeaderProps) {
  const sealChip = () => {
    if (props.sealState === "ok") return { tone: "ok" as const, text: harnessT("sealOk") };
    if (props.sealState === "tampered") return { tone: "err" as const, text: harnessT("sealTampered") };
    if (props.sealState === "skipped") return { tone: "idle" as const, text: harnessT("sealSkipped") };
    return { tone: "idle" as const, text: harnessT("sealMissing") };
  };

  return (
    <View style={{ gap: 12 }}>
      <CardFrame testID="harness-scope-bar" density="compact">
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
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

          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <If when={props.dirty && !props.readOnly}>
              <MetaTag testID="harness-dirty-badge" tone="warn">
                {harnessT("dirtyBadge")}
              </MetaTag>
            </If>
            <If when={props.projectLocked}>
              <MetaTag testID="harness-project-lock-badge" tone="warn">
                {props.snapshot.projectCwd
                  ? harnessT("projectUntrustedBadge")
                  : harnessT("projectNoneBadge")}
              </MetaTag>
            </If>
            <If when={!props.projectLocked}>
              <MetaTag testID="harness-project-trusted-badge" tone="accent">
                {harnessT("projectTrustedBadge")}
              </MetaTag>
            </If>
            <StatusChip testID="harness-seal-status" tone={sealChip().tone}>
              {sealChip().text}
            </StatusChip>
          </View>
        </View>

        <If when={props.readOnly}>
          <Text testID="harness-readonly-hint" style={{ fontSize: 11, color: palette().warn }}>
            {harnessT("projectReadOnlyHint")}
          </Text>
        </If>
      </CardFrame>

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
