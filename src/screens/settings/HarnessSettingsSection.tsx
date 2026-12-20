import { effect, signal, View } from "nsh";
import {
  getHarnessConfigApi,
  type ConnectionState,
  type DroneClient,
  type HarnessConfigSnapshot,
  type HarnessEvaporationKey,
  type HarnessConfigHistoryEntry,
  type HarnessOverridePayload,
  type HarnessScope,
} from "../../client";
import { InlineBanner } from "../../primitives";
import { normalizeProjectCwd } from "../shell/sidebar-projects";
import { HarnessEffectivePane } from "./HarnessEffectivePane";
import { harnessNodeTitle, HarnessPipelineCanvas } from "./HarnessPipelineCanvas";
import { HarnessScopeHeader } from "./HarnessScopeHeader";
import { HarnessWorkbench } from "./HarnessWorkbench";
import { isMissingProjectDirError, type HarnessWorkbenchView } from "./harness-canvas-helpers";
import {
  buildSaveOverridePayload,
  changedModules,
  countModuleOverrides,
  evaporationToInputs,
  getScopeOverride,
  hasDraftValidationErrors,
  isDraftDirty,
  isProjectLayerLocked,
  type HarnessModuleId,
} from "./harness-helpers";
import { harnessT } from "./harness-strings";
import { extractErrorMessage } from "./helpers";

export interface HarnessSettingsSectionProps {
  client: DroneClient;
  connectionState?: ConnectionState;
  activeProjectCwd?: string;
  contentWidth?: number;
}

/**
 * 自定义: a one-screen, two-layer page. The 4-step pipeline on top picks a stage; the workbench right
 * under it shows that stage's built-in baseline next to the editable customization, with save / revert
 * in its own header.
 */
export function HarnessSettingsSection(props: HarnessSettingsSectionProps) {
  const snapshot = signal<HarnessConfigSnapshot | null>(null);
  const scope = signal<HarnessScope>("global");
  const view = signal<HarnessWorkbenchView>("promptFragments");
  /** Project folder that failed to load because it no longer exists; requests then go global-only. */
  const missingProject = signal<string | null>(null);
  const draft = signal<HarnessOverridePayload>({});
  const numberInputs = signal<Record<string, string>>({});
  const draftResetRev = signal(0);
  const saving = signal(false);
  const trusting = signal(false);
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
  const errText = (err: unknown) => extractErrorMessage(err, harnessT("loadErrorFallback"), harnessT("loadErrorFallback"));

  const resetConfirmStates = () => {
    confirmResetModule.set(false);
    confirmResetAll.set(false);
    confirmRollbackKey.set(null);
  };

  const hydrateDraft = (snap: HarnessConfigSnapshot, nextScope: HarnessScope) => {
    const layer = getScopeOverride(snap, nextScope);
    draft.set(layer);
    numberInputs.set(evaporationToInputs(layer));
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
    draftResetRev.set(++resetRevCounter);
    saving.set(false);
    trusting.set(false);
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
      if (!stale()) feedback.set({ tone: "err", text: errText(err) });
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

  const projectLocked = () => isProjectLayerLocked(snapshot());
  const isReadOnly = () => scope() === "project" && projectLocked();
  const isDirty = () => isDraftDirty(snapshot(), scope(), draft(), numberInputs(), "");

  const switchScope = (nextScope: HarnessScope) => {
    if (saving()) return;
    scope.set(nextScope);
    feedback.set(null);
    const snap = snapshot();
    if (snap) hydrateDraft(snap, nextScope);
  };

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
    return snap ? hasDraftValidationErrors(draft(), numberInputs(), snap.evaporationBounds) : false;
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
      if (shouldHydrate) hydrateDraft(next, scope());
      else resetConfirmStates();
      feedback.set({ tone: "ok", text: successMsg });
    } catch (err) {
      if (epoch === requestEpoch) feedback.set({ tone: "err", text: errText(err) });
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
    const modules = changedModules(snap, targetScope, draft(), numberInputs()).map(harnessNodeTitle);
    const summary = modules.length > 0 ? harnessT("saveSummary", { modules: modules.join("、") }) : undefined;
    const params = cwdParams();
    void runMutation(
      () => clientApi.save({ ...params, scope: targetScope, override, ...(summary ? { summary } : {}) }),
      reseal ? harnessT("resealSuccess") : harnessT("saveSuccess"),
      targetScope,
    );
  };

  const handleRevert = () => {
    const snap = snapshot();
    if (snap && !saving()) hydrateDraft(snap, scope());
  };

  const handleReset = (section: HarnessModuleId | "all") => {
    const clientApi = api();
    if (!clientApi || saving() || isReadOnly()) return;
    const targetScope = scope();
    const params = cwdParams();
    void runMutation(
      () => clientApi.reset({ ...params, scope: targetScope, section }),
      section === "all" ? harnessT("resetAllSuccess") : harnessT("resetModuleSuccess"),
      targetScope,
    );
  };

  const handleRollback = (entry: HarnessConfigHistoryEntry) => {
    const clientApi = api();
    if (!clientApi || saving() || (entry.scope === "project" && projectLocked())) return;
    const params = cwdParams();
    void runMutation(
      () => clientApi.rollback({ ...params, scope: entry.scope, historyId: entry.id }),
      harnessT("rollbackSuccess"),
      entry.scope,
    );
  };

  /** Mark the open project trusted (same project flag as 项目 → 受信任), then reload the layers. */
  const handleTrustProject = async () => {
    const clientApi = api();
    const cwd = snapshot()?.projectCwd ?? projectCwd();
    const ops = props.client.ops;
    if (!clientApi || !cwd || trusting() || saving()) return;
    trusting.set(true);
    feedback.set(null);
    const epoch = requestEpoch;
    try {
      const target = normalizeProjectCwd(cwd);
      const project = (await ops.listProjects()).find((p) => !p.archived && normalizeProjectCwd(p.cwd) === target);
      if (epoch !== requestEpoch) return;
      if (!project) {
        feedback.set({ tone: "err", text: harnessT("trustNotFound") });
        return;
      }
      await ops.updateProject(project.id, { trusted: true });
      if (epoch !== requestEpoch) return;
      trusting.set(false);
      await runMutation(() => clientApi.get(cwdParams()), harnessT("trustSuccess"), "project");
    } catch (err) {
      if (epoch === requestEpoch) feedback.set({ tone: "err", text: errText(err) });
    } finally {
      if (epoch === requestEpoch) trusting.set(false);
    }
  };

  const stageCustomized = () => {
    const snap = snapshot();
    const v = view();
    if (!snap || v === "redlines" || v === "effective") return false;
    const saved = getScopeOverride(snap, scope());
    return countModuleOverrides(saved, evaporationToInputs(saved), v) > 0;
  };

  return (
    <View testID="harness-settings-section" style={{ gap: 12 }}>
      <If when={!api()}>
        <InlineBanner testID="harness-unavailable" tone="warn" title={harnessT("unavailableTitle")} />
      </If>

      <If when={missingProject() !== null}>
        <InlineBanner testID="harness-missing-project-banner" tone="info" title={harnessT("missingProjectTitle")}>
          {`${harnessT("missingProjectBody")} ${missingProject() ?? ""}`}
        </InlineBanner>
      </If>

      <HarnessScopeHeader
        scope={scope()}
        readOnly={snapshot() !== null && isReadOnly()}
        hasProject={Boolean(snapshot()?.projectCwd)}
        trusting={trusting()}
        sealState={currentSeal()}
        otherScopeTampered={otherScopeTampered()}
        saving={saving()}
        hasErrors={hasErrors()}
        onSelectScope={switchScope}
        onTrustProject={() => void handleTrustProject()}
        onReseal={() => handleSave(true)}
        onResetDefaults={() => handleReset("all")}
      />

      <If when={feedback() !== null}>
        <InlineBanner testID="harness-feedback-banner" tone={feedback()!.tone} title={feedback()!.text} />
      </If>

      <If when={snapshot() !== null}>
        <HarnessPipelineCanvas
          snapshot={snapshot()!}
          draft={draft()}
          numberInputs={numberInputs()}
          selected={view()}
          onSelect={(next) => {
            view.set(next);
            resetConfirmStates();
          }}
        />

        <HarnessWorkbench
          view={view()}
          snapshot={snapshot()!}
          draft={draft()}
          numberInputs={numberInputs()}
          readOnly={isReadOnly()}
          saving={saving()}
          hasErrors={hasErrors()}
          dirty={isDirty()}
          wide={(props.contentWidth ?? 960) >= 760}
          resetKey={draftResetRev()}
          stageCustomized={stageCustomized()}
          confirmResetModule={confirmResetModule()}
          effectivePane={
            <HarnessEffectivePane
              snapshot={snapshot()!}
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
          }
          onPatchDraft={(patch) => draft.set({ ...draft(), ...patch })}
          onEditNumber={(key: HarnessEvaporationKey, value: string) => numberInputs.set({ ...numberInputs(), [key]: value })}
          onSave={() => handleSave(false)}
          onRevert={handleRevert}
          onRequestResetModule={() => confirmResetModule.set(true)}
          onConfirmResetModule={() => {
            const v = view();
            if (v !== "redlines" && v !== "effective") handleReset(v);
          }}
          onCancelResetModule={() => confirmResetModule.set(false)}
        />
      </If>
    </View>
  );
}
