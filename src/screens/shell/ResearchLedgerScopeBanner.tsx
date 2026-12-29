import { cleanup, effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ActiveResearchScope, PendingScopeChange } from "../../client";
import { CardFrame, fieldStyle, inputFocusStyle, MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ledgerStr } from "./ledger-strings";

export interface ResearchLedgerScopeBannerProps {
  readonly scopeResetKey?: string;
  readonly activeScope?: ActiveResearchScope;
  readonly pendingScopeChange?: PendingScopeChange | null;
  readonly driftedFindingIds: readonly string[];
  readonly busy?: boolean;
  readonly onSaveScope: (input: { readonly cohortLabel: string; readonly comparisonSpec?: string; readonly updatedReason?: string }) => Promise<boolean | void> | boolean | void;
  readonly onWaiveDriftedAll: () => Promise<void> | void;
  readonly onRecalculateScope: () => void;
}

/**
 * Displays active `SCOPE` version (`v1`/`v2`), pending scope drift warning banner,
 * 「标记仍适用」/「按新口径重算」 actions, and a lightweight inline `setScope` editor.
 */
export function ResearchLedgerScopeBanner(props: ResearchLedgerScopeBannerProps) {
  const editing = signal(false);
  const cohortDraft = signal("");
  const comparisonDraft = signal("");
  const reasonDraft = signal("");
  let lastResetKey = ""; let unmounted = false;
  effect(() => { cleanup(() => { unmounted = true; }); });
  effect(() => {
    const key = props.scopeResetKey ?? "";
    const changed = Boolean(lastResetKey && lastResetKey !== key);
    lastResetKey = key;
    if (changed) {
      queueMicrotask(() => { if (!unmounted) { editing.set(false); cohortDraft.set(""); comparisonDraft.set(""); reasonDraft.set(""); } });
    }
  });

  const openEditor = () => {
    cohortDraft.set(props.activeScope?.cohortLabel ?? "");
    comparisonDraft.set(props.activeScope?.comparisonSpec ?? "");
    reasonDraft.set("");
    editing.set(true);
  };

  const handleSave = async () => {
    const label = cohortDraft().trim();
    if (!label || props.busy) return;
    const saved = await props.onSaveScope({
      cohortLabel: label,
      comparisonSpec: comparisonDraft().trim() || undefined,
      updatedReason: reasonDraft().trim() || undefined,
    });
    if (!unmounted && saved !== false) editing.set(false);
  };

  const scopeVersion = () => props.activeScope?.scopeVersion;
  const driftedCount = () => props.driftedFindingIds.length;
  const diskChangedFiles = () => {
    const p = props.pendingScopeChange;
    return p ? [...p.changedFiles, ...p.addedFiles, ...p.removedFiles] : [];
  };
  const driftHeadline = () => {
    const ver = scopeVersion();
    const prev = ver && ver > 1 ? ` v${ver - 1}→v${ver}` : ver ? ` v${ver}` : "";
    return `${ledgerStr("scope.driftTitle")}${prev} · ${driftedCount()} ${ledgerStr("scope.driftCountSuffix")}`;
  };

  return (
    <CardFrame
      density="compact"
      testID="research-ledger-scope-banner"
      title={ledgerStr("scope.title")}
      trailing={
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <MetaTag testID="research-ledger-scope-version" tone={scopeVersion() ? "accent" : "default"}>
            {scopeVersion() ? `v${scopeVersion()}` : ledgerStr("scope.unset")}
          </MetaTag>
          <V2Button testID="research-ledger-scope-edit-btn" variant="ghost" size="xs" disabled={props.busy} onPress={() => (editing() ? editing.set(false) : openEditor())}>
            {editing() ? ledgerStr("scope.cancelBtn") : scopeVersion() ? ledgerStr("scope.editBtn") : ledgerStr("scope.setBtn")}
          </V2Button>
        </View>
      }
    >
      <View style={{ gap: SPACE.sm }}>
        <If when={Boolean(props.activeScope) && !editing()}>
          <View style={{ gap: SPACE.xxs }}>
            <Text testID="research-ledger-scope-cohort" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
              {props.activeScope?.cohortLabel ?? ""}
            </Text>
            <If when={Boolean(props.activeScope?.comparisonSpec)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>
                {props.activeScope?.comparisonSpec ?? ""}
              </Text>
            </If>
          </View>
        </If>

        <If when={diskChangedFiles().length > 0 && !editing()}>
          <View testID="research-ledger-scope-disk-alert" style={{ backgroundColor: palette().warnSurface, borderRadius: RADIUS.control, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, gap: SPACE.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <UiIcon name="alert-triangle" size={13} color={palette().warn} />
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn }}>
                {`${ledgerStr("scope.diskChanged")} (${diskChangedFiles().slice(0, 2).join(", ")})`}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
              <V2Button testID="research-ledger-scope-upgrade-btn" variant="secondary" size="xs" onPress={openEditor}>
                {ledgerStr("scope.upgradeBtn")}
              </V2Button>
            </View>
          </View>
        </If>

        <If when={driftedCount() > 0 && !editing()}>
          <View testID="research-ledger-scope-drift-warning" style={{ backgroundColor: palette().warnSurface, borderRadius: RADIUS.control, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, gap: SPACE.smOptical }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <UiIcon name="alert-triangle" size={13} color={palette().warn} />
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {driftHeadline()}
              </Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
              <V2Button testID="research-ledger-scope-waive-all-btn" variant="secondary" size="xs" busy={props.busy} disabled={props.busy} accessibilityLabel={ledgerStr("scope.waiveA11y")} onPress={() => void props.onWaiveDriftedAll()}>
                {ledgerStr("scope.waiveBtn")}
              </V2Button>
              <V2Button testID="research-ledger-scope-recalc-btn" variant="primary" size="xs" disabled={props.busy} accessibilityLabel={ledgerStr("scope.recalcA11y")} onPress={props.onRecalculateScope}>
                {ledgerStr("scope.recalcBtn")}
              </V2Button>
            </View>
          </View>
        </If>

        <If when={editing()}>
          <View testID="research-ledger-scope-editor" style={{ gap: SPACE.smOptical }}>
            <Input testID="research-ledger-scope-cohort-input" value={cohortDraft()} placeholder={ledgerStr("scope.cohortPlaceholder")} onChange={(e) => cohortDraft.set(e.value)} style={fieldStyle({ density: "compact" })} focusVisibleStyle={inputFocusStyle()} />
            <Input testID="research-ledger-scope-comparison-input" value={comparisonDraft()} placeholder={ledgerStr("scope.comparisonPlaceholder")} onChange={(e) => comparisonDraft.set(e.value)} style={fieldStyle({ density: "compact" })} focusVisibleStyle={inputFocusStyle()} />
            <Input testID="research-ledger-scope-reason-input" value={reasonDraft()} placeholder={ledgerStr("scope.reasonPlaceholder")} onChange={(e) => reasonDraft.set(e.value)} style={fieldStyle({ density: "compact" })} focusVisibleStyle={inputFocusStyle()} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.smOptical }}>
              <V2Button variant="ghost" size="xs" onPress={() => editing.set(false)}>{ledgerStr("scope.cancelBtn")}</V2Button>
              <V2Button testID="research-ledger-scope-save-btn" variant="primary" size="xs" busy={props.busy} disabled={!cohortDraft().trim() || props.busy} onPress={() => void handleSave()}>
                {ledgerStr("scope.saveBtn")}
              </V2Button>
            </View>
          </View>
        </If>
      </View>
    </CardFrame>
  );
}
