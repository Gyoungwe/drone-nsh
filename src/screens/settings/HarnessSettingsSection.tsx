import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import {
  getHarnessConfigApi,
  type ConnectionState,
  type DroneClient,
  type HarnessConfigSnapshot,
  type HarnessEvaporationKey,
  type HarnessHistoryEntry,
  type HarnessOverridePayload,
  type HarnessScope,
} from "../../client";
import { InlineBanner } from "../../primitives";
import { palette } from "../../theme";
import { HarnessBuiltinInventory } from "./HarnessBuiltinInventory";
import { HarnessEditorPane } from "./HarnessEditorPane";
import { HarnessEffectivePane } from "./HarnessEffectivePane";
import { HarnessPipelineCanvas } from "./HarnessPipelineCanvas";
import { HarnessScopeHeader } from "./HarnessScopeHeader";
import { isMissingProjectDirError, type HarnessPipelineNodeId } from "./harness-canvas-helpers";
import {
  buildSaveOverridePayload,
  evaporationToInputs,
  getScopeOverride,
  hasDraftValidationErrors,
  isDraftDirty,
  isProjectLayerLocked,
  type HarnessModuleId,
} from "./harness-helpers";
import { harnessT } from "./harness-strings";
import { extractErrorMessage } from "./helpers";
import { iaT } from "./strings-ia";

export interface HarnessSettingsSectionProps {
  client: DroneClient;
  connectionState?: ConnectionState;
  activeProjectCwd?: string;
  contentWidth?: number;
}

export function HarnessSettingsSection(props: HarnessSettingsSectionProps) {
  const snapshot = signal<HarnessConfigSnapshot | null>(null);
  const scope = signal<HarnessScope>("global");
  const activeModule = signal<HarnessPipelineNodeId>("promptFragments");
  /** Project folder that failed to load because it no longer exists; requests then go global-only. */
  const missingProject = signal<string | null>(null);
  const draft = signal<HarnessOverridePayload>({});
  const numberInputs = signal<Record<string, string>>({});
  const summaryNote = signal("");
  const draftResetRev = signal(0);
  const saving = signal(false);
  const feedback = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const confirmResetModule = signal(false);
  const confirmResetAll = signal(false);
  const confirmRollbackKey = signal<string | null>(null);
  let requestEpoch = 0;
  let resetRevCounter = 0;

  const api = () => getHarnessConfigApi(props.client);
  const projectCwd = () => {
    const cwd = props.activeProjectCwd;
    return cwd && cwd !== missingProject() ? cwd : undefined;
  };
  const cwdParams = () => {
    const cwd = projectCwd();
    return cwd ? { projectCwd: cwd } : {};
  };

  const resetConfirmStates = () => {
    confirmResetModule.set(false);
    confirmResetAll.set(false);
    confirmRollbackKey.set(null);
  };

  const hydrateDraft = (snap: HarnessConfigSnapshot, nextScope: HarnessScope) => {
    const layer = getScopeOverride(snap, nextScope);
    draft.set(layer);
    numberInputs.set(evaporationToInputs(layer));
    summaryNote.set("");
    draftResetRev.set(++resetRevCounter);
    resetConfirmStates();
  };

  effect(() => {
    const clientApi = api();
    const connState = props.connectionState ?? "connected";
    const requestedCwd = props.activeProjectCwd;
    const epoch = ++requestEpoch;
    missingProject.set(null);
    snapshot.set(null);
    draft.set({});
    numberInputs.set({});
    summaryNote.set("");
    draftResetRev.set(++resetRevCounter);
    saving.set(false);
    feedback.set(null);
    resetConfirmStates();
    if (!clientApi || connState !== "connected") return;
    let cancelled = false;
    const stale = () => cancelled || epoch !== requestEpoch;
    const onLoaded = (snap: HarnessConfigSnapshot) => {
      if (stale()) return;
      snapshot.set(snap);
      hydrateDraft(snap, scope());
    };
    const onFailed = (err: unknown) => {
      if (stale()) return;
      feedback.set({
        tone: "err",
        text: extractErrorMessage(err, harnessT("loadErrorFallback"), harnessT("loadErrorFallback")),
      });
    };
    void clientApi.get(requestedCwd ? { projectCwd: requestedCwd } : {}).then(onLoaded, (err) => {
      if (stale()) return;
      if (!requestedCwd || !isMissingProjectDirError(err)) return onFailed(err);
      // The project folder was deleted or renamed: fall back to the global layer instead of failing.
      missingProject.set(requestedCwd);
      scope.set("global");
      void clientApi.get({}).then(onLoaded, onFailed);
    });
    return () => {
      cancelled = true;
    };
  });

  const switchScope = (nextScope: HarnessScope) => {
    if (saving()) return;
    scope.set(nextScope);
    feedback.set(null);
    const snap = snapshot();
    if (snap) hydrateDraft(snap, nextScope);
  };

  const projectLocked = () => isProjectLayerLocked(snapshot());
  const isReadOnly = () => scope() === "project" && projectLocked();
  const isDirty = () => isDraftDirty(snapshot(), scope(), draft(), numberInputs(), summaryNote());

  const currentSeal = () => {
    const snap = snapshot();
    if (!snap) return "missing" as const;
    return scope() === "global" ? snap.sealStatus.global : snap.sealStatus.project;
  };

  const otherScopeTampered = (): HarnessScope | null => {
    const snap = snapshot();
    if (!snap) return null;
    if (scope() === "global" && snap.sealStatus.project === "tampered") return "project";
    if (scope() === "project" && snap.sealStatus.global === "tampered") return "global";
    return null;
  };

  const hasErrors = () => {
    const snap = snapshot();
    if (!snap) return false;
    return hasDraftValidationErrors(draft(), numberInputs(), snap.evaporationBounds, summaryNote());
  };

  const runMutation = async (
    action: () => Promise<HarnessConfigSnapshot>,
    successMsg: string,
    affectedScope: HarnessScope | "all" = scope(),
  ) => {
    if (saving()) return;
    const epoch = requestEpoch;
    saving.set(true);
    feedback.set(null);
    try {
      const next = await action();
      if (epoch !== requestEpoch) return;
      const shouldHydrate = affectedScope === "all" || affectedScope === scope() || !isDirty();
      snapshot.set(next);
      if (shouldHydrate) {
        hydrateDraft(next, scope());
      } else {
        resetConfirmStates();
      }
      feedback.set({ tone: "ok", text: successMsg });
    } catch (err) {
      if (epoch !== requestEpoch) return;
      feedback.set({
        tone: "err",
        text: extractErrorMessage(err, harnessT("loadErrorFallback"), harnessT("loadErrorFallback")),
      });
    } finally {
      if (epoch === requestEpoch) saving.set(false);
    }
  };

  const handleSave = (reseal = false) => {
    const clientApi = api();
    const snap = snapshot();
    if (!clientApi || !snap || saving() || isReadOnly() || hasErrors()) return;
    const targetScope = scope();
    const override = buildSaveOverridePayload(draft(), numberInputs(), snap.evaporationBounds);
    const note = summaryNote().trim();
    const params = cwdParams();
    void runMutation(
      () =>
        clientApi.save({
          ...params,
          scope: targetScope,
          override,
          ...(note ? { summary: note } : {}),
        }),
      reseal ? harnessT("resealSuccess") : harnessT("saveSuccess"),
      targetScope,
    );
  };

  const handleReset = (section: HarnessModuleId | "all") => {
    const clientApi = api();
    if (!clientApi || saving() || isReadOnly()) return;
    const targetScope = scope();
    const params = cwdParams();
    void runMutation(
      () =>
        clientApi.reset({
          ...params,
          scope: targetScope,
          section,
        }),
      section === "all" ? harnessT("resetAllSuccess") : harnessT("resetModuleSuccess"),
      targetScope,
    );
  };

  const handleRollback = (entry: HarnessHistoryEntry) => {
    const clientApi = api();
    if (!clientApi || saving() || (entry.scope === "project" && projectLocked())) return;
    const params = cwdParams();
    void runMutation(
      () =>
        clientApi.rollback({
          ...params,
          scope: entry.scope,
          historyId: entry.id,
        }),
      harnessT("rollbackSuccess"),
      entry.scope,
    );
  };

  const isWide = () => (props.contentWidth ?? 960) >= 840;
  const editingModule = (): HarnessModuleId | null => {
    const node = activeModule();
    return node === "effective" ? null : node;
  };

  const effectivePane = () => (
    <HarnessEffectivePane
      snapshot={snapshot()!}
      scope={scope()}
      readOnly={isReadOnly()}
      saving={saving()}
      confirmResetAll={confirmResetAll()}
      confirmRollbackKey={confirmRollbackKey()}
      onRequestResetAll={() => confirmResetAll.set(true)}
      onConfirmResetAll={() => handleReset("all")}
      onCancelResetAll={() => confirmResetAll.set(false)}
      onRequestRollback={(key) => confirmRollbackKey.set(key)}
      onConfirmRollback={handleRollback}
      onCancelRollback={() => confirmRollbackKey.set(null)}
    />
  );

  return (
    <View testID="harness-settings-section" style={{ gap: 12 }}>
      <View testID="harness-page-header" style={{ gap: 2 }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>{iaT("customizeTitle")}</Text>
        <Text style={{ fontSize: 12, color: palette().inkMuted }}>{iaT("customizeSubtitle")}</Text>
      </View>
      <If when={!api()}>
        <InlineBanner testID="harness-unavailable" tone="warn" title={harnessT("unavailableTitle")} />
      </If>

      <If when={missingProject() !== null}>
        <InlineBanner testID="harness-missing-project-banner" tone="warn" title={harnessT("missingProjectTitle")}>
          {`${harnessT("missingProjectBody")} ${missingProject() ?? ""}`}
        </InlineBanner>
      </If>

      <If when={feedback() !== null}>
        <InlineBanner
          testID="harness-feedback-banner"
          tone={feedback()!.tone}
          title={feedback()!.text}
        />
      </If>

      <If when={snapshot() !== null}>
        <HarnessScopeHeader
          snapshot={snapshot()!}
          scope={scope()}
          projectLocked={projectLocked()}
          readOnly={isReadOnly()}
          dirty={isDirty()}
          sealState={currentSeal()}
          otherScopeTampered={otherScopeTampered()}
          saving={saving()}
          hasErrors={hasErrors()}
          onSelectScope={switchScope}
          onReseal={() => handleSave(true)}
          onResetDefaults={() => handleReset("all")}
        />

        <HarnessPipelineCanvas
          snapshot={snapshot()!}
          scope={scope()}
          draft={draft()}
          numberInputs={numberInputs()}
          selected={activeModule()}
          saving={saving()}
          onSelect={(node) => {
            activeModule.set(node);
            confirmResetModule.set(false);
          }}
          onSelectScope={switchScope}
        />

        <HarnessBuiltinInventory snapshot={snapshot()!} />

        <View
          testID="harness-workbench-grid"
          style={{
            flexDirection: isWide() && editingModule() !== null ? "row" : "column",
            alignItems: isWide() && editingModule() !== null ? "flex-start" : "stretch",
            gap: 12,
          }}
        >
          <If when={editingModule() !== null}>
            <View style={{ ...(isWide() ? { flex: 1, minWidth: 0 } : {}) }}>
              <HarnessEditorPane
                moduleId={editingModule() ?? "promptFragments"}
                snapshot={snapshot()!}
                draft={draft()}
                numberInputs={numberInputs()}
                summaryNote={summaryNote()}
                readOnly={isReadOnly()}
                saving={saving()}
                hasErrors={hasErrors()}
                resetKey={draftResetRev()}
                confirmResetModule={confirmResetModule()}
                onPatchDraft={(patch) => draft.set({ ...draft(), ...patch })}
                onEditNumber={(key: HarnessEvaporationKey, value: string) =>
                  numberInputs.set({ ...numberInputs(), [key]: value })
                }
                onSummaryChange={(value) => summaryNote.set(value)}
                onSave={() => handleSave(false)}
                onRequestResetModule={() => confirmResetModule.set(true)}
                onConfirmResetModule={() => {
                  const mod = editingModule();
                  if (mod) handleReset(mod);
                }}
                onCancelResetModule={() => confirmResetModule.set(false)}
              />
            </View>
          </If>
          <If when={editingModule() === null}>{effectivePane()}</If>
        </View>

        <Text testID="harness-redline-notice" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {`${harnessT("redlineTitle")} · ${harnessT("redlineBody")}`}
        </Text>
      </If>
    </View>
  );
}
