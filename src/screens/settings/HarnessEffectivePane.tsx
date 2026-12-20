import { Text, View } from "nsh";
import type { HarnessConfigSnapshot, HarnessConfigHistoryEntry } from "../../client";
import { InlineBanner, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { clampedCount } from "./harness-canvas-helpers";
import { diffPathLabel, diffValueLabel, humanizePaths } from "./harness-copy";
import { harnessT, layerSourceLabel } from "./harness-strings";
import { settingsDividerStyle } from "./SettingsSectionCard";

export interface HarnessEffectivePaneProps {
  snapshot: HarnessConfigSnapshot;
  readOnly: boolean;
  saving: boolean;
  confirmResetAll: boolean;
  confirmRollbackKey: string | null;
  onRequestResetAll: () => void;
  onConfirmResetAll: () => void;
  onCancelResetAll: () => void;
  onRequestRollback: (key: string) => void;
  onConfirmRollback: (entry: HarnessConfigHistoryEntry) => void;
  onCancelRollback: () => void;
}

const rowLine = (index: number) => (index > 0 ? { borderTopWidth: 1, borderTopColor: palette().border } : {});

/** 生效总览: every change in effect after merging both scopes, where it comes from, and save history. */
export function HarnessEffectivePane(props: HarnessEffectivePaneProps) {
  const clamped = () => clampedCount(props.snapshot);
  return (
    <View testID="harness-effective-pane" style={{ gap: 12 }}>
      <If when={props.snapshot.validationWarnings.length > 0}>
        <InlineBanner testID="harness-validation-warnings" tone="info" title={harnessT("warningsTitle")}>
          <View style={{ gap: 4 }}>
            <Each of={props.snapshot.validationWarnings} key={(_, i) => i}>
              {(warning) => <Text style={{ fontSize: 11, color: palette().ink }}>{`• ${humanizePaths(warning())}`}</Text>}
            </Each>
          </View>
        </InlineBanner>
      </If>

      <If when={clamped() > 0}>
        <Text testID="harness-clamped-note" style={{ fontSize: 12, color: palette().warn }}>
          {harnessT("clampedNote", { count: clamped() })}
        </Text>
      </If>

      <If when={props.snapshot.diffs.length === 0}>
        <Text testID="harness-diff-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>{harnessT("diffEmpty")}</Text>
      </If>

      <View>
        <Each of={props.snapshot.diffs} key={(entry) => entry.path}>
          {(entry, index) => {
            const prov = () => props.snapshot.provenance[entry().path];
            return (
              <View
                testID={`harness-diff-row-${entry().path}`}
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 8, ...rowLine(index()) }}
              >
                <Text style={{ flexBasis: 200, flexGrow: 1, fontSize: 12, fontWeight: "500", color: palette().ink }}>
                  {diffPathLabel(entry().path)}
                </Text>
                <Text style={{ flexBasis: 240, flexGrow: 2, minWidth: 0, fontSize: 12, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${diffValueLabel(entry().path, entry().before)} → ${diffValueLabel(entry().path, entry().after)}`}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text testID={`harness-diff-source-${entry().path}`} style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {layerSourceLabel(prov()?.source ?? "builtin")}
                  </Text>
                  <If when={Boolean(prov()?.clamped)}>
                    <Text testID={`harness-diff-clamped-${entry().path}`} style={{ fontSize: 11, color: palette().warn }}>
                      {harnessT("clampedTag")}
                    </Text>
                  </If>
                </View>
              </View>
            );
          }}
        </Each>
      </View>

      <View style={{ ...settingsDividerStyle(), gap: 4 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{harnessT("historyTitle")}</Text>
        <If when={props.snapshot.history.length === 0}>
          <Text testID="harness-history-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>{harnessT("historyEmpty")}</Text>
        </If>
        <Each of={props.snapshot.history} key={(item) => `${item.scope}:${item.id}`}>
          {(item, index) => {
            const entryKey = () => `${item().scope}:${item().id}`;
            const confirming = () => props.confirmRollbackKey === entryKey();
            const locked = () => item().scope === "project" && (!props.snapshot.projectCwd || !props.snapshot.projectTrusted);
            return (
              <View
                testID={`harness-history-row-${item().id}`}
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 6, ...rowLine(index()) }}
              >
                <Text style={{ flex: 1, minWidth: 160, fontSize: 12, color: palette().ink }}>{item().summary || item().id}</Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{layerSourceLabel(item().scope)}</Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{item().timestamp}</Text>
                <If when={!confirming()}>
                  <V2Button
                    testID={`harness-rollback-btn-${item().id}`}
                    variant="ghost"
                    size="xs"
                    disabled={props.saving || locked()}
                    onPress={() => props.onRequestRollback(entryKey())}
                  >
                    {harnessT("rollbackBtn")}
                  </V2Button>
                </If>
                <If when={confirming()}>
                  <V2Button testID={`harness-rollback-confirm-${item().id}`} variant="primary" size="xs" disabled={props.saving || locked()} onPress={() => props.onConfirmRollback(item())}>
                    {harnessT("confirmRollbackBtn")}
                  </V2Button>
                  <V2Button testID={`harness-rollback-cancel-${item().id}`} variant="ghost" size="xs" onPress={props.onCancelRollback}>
                    {harnessT("cancel")}
                  </V2Button>
                </If>
              </View>
            );
          }}
        </Each>
      </View>

      <View style={{ ...settingsDividerStyle(), flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <If when={!props.confirmResetAll}>
          <V2Button testID="harness-reset-all-btn" variant="ghost" size="xs" disabled={props.readOnly || props.saving} onPress={props.onRequestResetAll}>
            {harnessT("resetAllBtn")}
          </V2Button>
        </If>
        <If when={props.confirmResetAll}>
          <V2Button testID="harness-reset-all-confirm" variant="destructive" size="xs" disabled={props.readOnly || props.saving} onPress={props.onConfirmResetAll}>
            {harnessT("confirmResetAllBtn")}
          </V2Button>
          <V2Button testID="harness-reset-all-cancel" variant="ghost" size="xs" onPress={props.onCancelResetAll}>
            {harnessT("cancel")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
