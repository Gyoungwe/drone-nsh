import { Text, View } from "nsh";
import type { HarnessConfigSnapshot, HarnessHistoryEntry, HarnessScope } from "../../client";
import { CardFrame, EmptyState, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatDiffValue, shortHash } from "./harness-helpers";
import { harnessT, layerSourceLabel } from "./harness-strings";

export interface HarnessEffectivePaneProps {
  snapshot: HarnessConfigSnapshot;
  scope: HarnessScope;
  readOnly: boolean;
  saving: boolean;
  confirmResetAll: boolean;
  confirmRollbackKey: string | null;
  onRequestResetAll: () => void;
  onConfirmResetAll: () => void;
  onCancelResetAll: () => void;
  onRequestRollback: (key: string) => void;
  onConfirmRollback: (entry: HarnessHistoryEntry) => void;
  onCancelRollback: () => void;
}

export function HarnessEffectivePane(props: HarnessEffectivePaneProps) {
  const provenanceFor = (path: string) => props.snapshot.provenance[path];

  const sourceTone = (source: string): "default" | "accent" | "warn" => {
    if (source === "project") return "accent";
    if (source === "global") return "warn";
    return "default";
  };

  return (
    <CardFrame
      testID="harness-effective-pane"
      title={harnessT("effectiveTitle")}
      trailing={
        <MetaTag testID="harness-effective-hash" tone="accent">
          {`${harnessT("effectiveHashLabel")} ${shortHash(props.snapshot.effectiveHash)}`}
        </MetaTag>
      }
    >
      <If when={props.snapshot.validationWarnings.length > 0}>
        <InlineBanner
          testID="harness-validation-warnings"
          tone="warn"
          title={harnessT("warningsTitle")}
        >
          <View style={{ gap: 4 }}>
            <Each of={props.snapshot.validationWarnings} key={(_, i) => i}>
              {(warning) => (
                <Text style={{ fontSize: 11, color: palette().ink }}>{`• ${warning()}`}</Text>
              )}
            </Each>
          </View>
        </InlineBanner>
      </If>

      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
            {harnessT("diffTitle")}
          </Text>
          <Text style={{ fontSize: 11, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
            {String(props.snapshot.diffs.length)}
          </Text>
        </View>

        <If when={props.snapshot.diffs.length === 0}>
          <EmptyState testID="harness-diff-empty" density="compact" title={harnessT("diffEmpty")} />
        </If>

        <Each of={props.snapshot.diffs} key={(entry) => entry.path}>
          {(entry) => {
            const prov = () => provenanceFor(entry().path);
            const source = () => prov()?.source ?? "builtin";
            const clamped = () => Boolean(prov()?.clamped);
            return (
              <View
                testID={`harness-diff-row-${entry().path}`}
                style={{
                  padding: 8,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().canvas,
                  gap: 5,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink }}>
                    {entry().path}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <MetaTag
                      testID={`harness-diff-source-${entry().path}`}
                      tone={sourceTone(source())}
                    >
                      {`${layerSourceLabel(source())} (${source()})`}
                    </MetaTag>
                    <If when={clamped()}>
                      <MetaTag testID={`harness-diff-clamped-${entry().path}`} tone="warn">
                        {harnessT("clampedTag")}
                      </MetaTag>
                    </If>
                  </View>
                </View>

                <Text
                  style={{
                    fontSize: 11,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().inkMuted,
                  }}
                >
                  {`${formatDiffValue(entry().before)} → ${formatDiffValue(entry().after)}`}
                </Text>
              </View>
            );
          }}
        </Each>
      </View>

      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 10,
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
          {harnessT("historyTitle")}
        </Text>

        <If when={props.snapshot.history.length === 0}>
          <EmptyState testID="harness-history-empty" density="compact" title={harnessT("historyEmpty")} />
        </If>

        <Each of={props.snapshot.history} key={(item) => `${item.scope}:${item.id}`}>
          {(item) => {
            const entryKey = () => `${item().scope}:${item().id}`;
            const isConfirming = () => props.confirmRollbackKey === entryKey();
            const lockedForEntry = () =>
              item().scope === "project" && (!props.snapshot.projectCwd || !props.snapshot.projectTrusted);
            return (
              <View
                testID={`harness-history-row-${item().id}`}
                style={{
                  padding: 8,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().canvas,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <MetaTag tone={sourceTone(item().scope)}>
                    {`${layerSourceLabel(item().scope)} (${item().scope})`}
                  </MetaTag>
                  <Text style={{ fontSize: 10, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                    {item().timestamp}
                  </Text>
                </View>

                <Text style={{ fontSize: 11, color: palette().ink }}>{item().summary || item().id}</Text>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <If when={!isConfirming()}>
                    <V2Button
                      testID={`harness-rollback-btn-${item().id}`}
                      variant="secondary"
                      size="xs"
                      disabled={props.saving || lockedForEntry()}
                      onPress={() => props.onRequestRollback(entryKey())}
                    >
                      {harnessT("rollbackBtn")}
                    </V2Button>
                  </If>
                  <If when={isConfirming()}>
                    <V2Button
                      testID={`harness-rollback-confirm-${item().id}`}
                      variant="primary"
                      size="xs"
                      disabled={props.saving || lockedForEntry()}
                      onPress={() => props.onConfirmRollback(item())}
                    >
                      {harnessT("confirmRollbackBtn")}
                    </V2Button>
                    <V2Button
                      testID={`harness-rollback-cancel-${item().id}`}
                      variant="ghost"
                      size="xs"
                      onPress={props.onCancelRollback}
                    >
                      {harnessT("cancel")}
                    </V2Button>
                  </If>
                </View>
              </View>
            );
          }}
        </Each>
      </View>

      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 10,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
        }}
      >
        <If when={!props.confirmResetAll}>
          <V2Button
            testID="harness-reset-all-btn"
            variant="ghost"
            size="xs"
            disabled={props.readOnly || props.saving}
            onPress={props.onRequestResetAll}
          >
            {harnessT("resetAllBtn")}
          </V2Button>
        </If>
        <If when={props.confirmResetAll}>
          <V2Button
            testID="harness-reset-all-confirm"
            variant="destructive"
            size="xs"
            disabled={props.readOnly || props.saving}
            onPress={props.onConfirmResetAll}
          >
            {harnessT("confirmResetAllBtn")}
          </V2Button>
          <V2Button
            testID="harness-reset-all-cancel"
            variant="ghost"
            size="xs"
            onPress={props.onCancelResetAll}
          >
            {harnessT("cancel")}
          </V2Button>
        </If>
      </View>
    </CardFrame>
  );
}
