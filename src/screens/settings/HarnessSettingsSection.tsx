import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import {
  getHarnessConfigApi,
  type DroneClient,
  type HarnessConfigSnapshot,
  type HarnessEvaporationKey,
  type HarnessHistoryEntry,
  type HarnessOverridePayload,
  type HarnessScope,
} from "../../client";
import {
  CardFrame,
  CountBadge,
  InlineBanner,
  selectableRowStyle,
} from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { HarnessEditorPane } from "./HarnessEditorPane";
import { HarnessEffectivePane } from "./HarnessEffectivePane";
import { HarnessScopeHeader } from "./HarnessScopeHeader";
import {
  buildSaveOverridePayload,
  countModuleOverrides,
  evaporationToInputs,
  getScopeOverride,
  HARNESS_MODULES,
  hasDraftValidationErrors,
  isProjectLayerLocked,
  type HarnessModuleId,
} from "./harness-helpers";
import { harnessT } from "./harness-strings";
import { extractErrorMessage } from "./helpers";

export interface HarnessSettingsSectionProps {
  client: DroneClient;
  activeProjectCwd?: string;
  contentWidth?: number;
}

export function HarnessSettingsSection(props: HarnessSettingsSectionProps) {
  const snapshot = signal<HarnessConfigSnapshot | null>(null);
  const scope = signal<HarnessScope>("global");
  const activeModule = signal<HarnessModuleId>("promptFragments");
  const draft = signal<HarnessOverridePayload>({});
  const numberInputs = signal<Record<string, string>>({});
  const summaryNote = signal("");
  const saving = signal(false);
  const feedback = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const confirmResetModule = signal(false);
  const confirmResetAll = signal(false);
  const confirmRollbackId = signal<string | null>(null);

  const api = () => getHarnessConfigApi(props.client);

  const hydrateDraft = (snap: HarnessConfigSnapshot, nextScope: HarnessScope) => {
    const layer = getScopeOverride(snap, nextScope);
    draft.set(layer);
    numberInputs.set(evaporationToInputs(layer));
    confirmResetModule.set(false);
    confirmResetAll.set(false);
    confirmRollbackId.set(null);
  };

  effect(() => {
    const clientApi = api();
    const projectCwd = props.activeProjectCwd;
    if (!clientApi) {
      snapshot.set(null);
      return;
    }
    let cancelled = false;
    void clientApi.get(projectCwd ? { projectCwd } : {}).then(
      (snap) => {
        if (cancelled) return;
        snapshot.set(snap);
        hydrateDraft(snap, scope());
      },
      (err) => {
        if (cancelled) return;
        feedback.set({
          tone: "err",
          text: extractErrorMessage(err, harnessT("loadErrorFallback"), harnessT("loadErrorFallback")),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  });

  const switchScope = (nextScope: HarnessScope) => {
    scope.set(nextScope);
    feedback.set(null);
    const snap = snapshot();
    if (snap) hydrateDraft(snap, nextScope);
  };

  const projectLocked = () => isProjectLayerLocked(snapshot());
  const isReadOnly = () => scope() === "project" && projectLocked();

  const currentSeal = () => {
    const snap = snapshot();
    if (!snap) return "missing" as const;
    return scope() === "global" ? snap.sealStatus.global : snap.sealStatus.project;
  };

  const hasErrors = () => {
    const snap = snapshot();
    if (!snap) return false;
    return hasDraftValidationErrors(draft(), numberInputs(), snap.evaporationBounds);
  };

  const runMutation = async (
    action: () => Promise<HarnessConfigSnapshot>,
    successMsg: string,
  ) => {
    saving.set(true);
    feedback.set(null);
    try {
      const next = await action();
      snapshot.set(next);
      hydrateDraft(next, scope());
      summaryNote.set("");
      feedback.set({ tone: "ok", text: successMsg });
    } catch (err) {
      feedback.set({
        tone: "err",
        text: extractErrorMessage(err, harnessT("loadErrorFallback"), harnessT("loadErrorFallback")),
      });
    } finally {
      saving.set(false);
    }
  };

  const handleSave = (reseal = false) => {
    const clientApi = api();
    const snap = snapshot();
    if (!clientApi || !snap || isReadOnly() || hasErrors()) return;
    const override = buildSaveOverridePayload(draft(), numberInputs(), snap.evaporationBounds);
    const note = summaryNote().trim();
    void runMutation(
      () =>
        clientApi.save({
          ...(props.activeProjectCwd ? { projectCwd: props.activeProjectCwd } : {}),
          scope: scope(),
          override,
          ...(note ? { summary: note } : {}),
        }),
      reseal ? harnessT("resealSuccess") : harnessT("saveSuccess"),
    );
  };

  const handleReset = (section: HarnessModuleId | "all") => {
    const clientApi = api();
    if (!clientApi || isReadOnly()) return;
    void runMutation(
      () =>
        clientApi.reset({
          ...(props.activeProjectCwd ? { projectCwd: props.activeProjectCwd } : {}),
          scope: scope(),
          section,
        }),
      section === "all" ? harnessT("resetAllSuccess") : harnessT("resetModuleSuccess"),
    );
  };

  const handleRollback = (entry: HarnessHistoryEntry) => {
    const clientApi = api();
    if (!clientApi) return;
    void runMutation(
      () =>
        clientApi.rollback({
          ...(props.activeProjectCwd ? { projectCwd: props.activeProjectCwd } : {}),
          scope: entry.scope,
          historyId: entry.id,
        }),
      harnessT("rollbackSuccess"),
    );
  };

  const moduleLabel = (id: HarnessModuleId) => {
    switch (id) {
      case "promptFragments":
        return harnessT("modPrompt");
      case "domainAliases":
        return harnessT("modAliases");
      case "deliveryStyle":
        return harnessT("modDelivery");
      case "evaporation":
        return harnessT("modEvaporation");
    }
  };

  const isThreePane = () => (props.contentWidth ?? 960) >= 840;

  return (
    <View testID="harness-settings-section" style={{ gap: 14 }}>
      <If when={!api()}>
        <InlineBanner testID="harness-unavailable" tone="warn" title={harnessT("unavailableTitle")} />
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
          sealState={currentSeal()}
          saving={saving()}
          hasErrors={hasErrors()}
          onSelectScope={switchScope}
          onReseal={() => handleSave(true)}
          onResetDefaults={() => handleReset("all")}
        />

        <View
          testID="harness-workbench-grid"
          style={{
            flexDirection: isThreePane() ? "row" : "column",
            alignItems: isThreePane() ? "flex-start" : "stretch",
            gap: 12,
          }}
        >
          <View
            testID="harness-module-pane"
            style={{
              ...(isThreePane() ? { width: 196 } : {}),
              gap: 10,
            }}
          >
            <CardFrame density="compact">
              <View style={{ gap: 6 }}>
                <Each of={HARNESS_MODULES} key={(id) => id}>
                  {(id) => {
                    const selected = () => activeModule() === id();
                    const count = () => countModuleOverrides(draft(), numberInputs(), id());
                    return (
                      <Button
                        testID={`harness-mod-${id()}`}
                        selected={selected()}
                        onPress={() => {
                          activeModule.set(id());
                          confirmResetModule.set(false);
                        }}
                        style={{
                          ...selectableRowStyle({ selected: selected() }),
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: selected() ? "600" : "400",
                            color: selected() ? palette().ink : palette().inkMuted,
                          }}
                        >
                          {moduleLabel(id())}
                        </Text>
                        <CountBadge testID={`harness-mod-badge-${id()}`} count={count()} />
                      </Button>
                    );
                  }}
                </Each>
              </View>
            </CardFrame>

            <View
              testID="harness-redline-notice"
              style={{
                padding: 10,
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surfaceSubtle,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink }}>
                {harnessT("redlineTitle")}
              </Text>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {harnessT("redlineBody")}
              </Text>
            </View>
          </View>

          <View style={{ ...(isThreePane() ? { flex: 1.25, minWidth: 0 } : {}) }}>
            <HarnessEditorPane
              moduleId={activeModule()}
              snapshot={snapshot()!}
              draft={draft()}
              numberInputs={numberInputs()}
              summaryNote={summaryNote()}
              readOnly={isReadOnly()}
              saving={saving()}
              hasErrors={hasErrors()}
              confirmResetModule={confirmResetModule()}
              onPatchDraft={(patch) => draft.set({ ...draft(), ...patch })}
              onEditNumber={(key: HarnessEvaporationKey, value: string) =>
                numberInputs.set({ ...numberInputs(), [key]: value })
              }
              onSummaryChange={(value) => summaryNote.set(value)}
              onSave={() => handleSave(false)}
              onRequestResetModule={() => confirmResetModule.set(true)}
              onConfirmResetModule={() => handleReset(activeModule())}
              onCancelResetModule={() => confirmResetModule.set(false)}
            />
          </View>

          <View style={{ ...(isThreePane() ? { flex: 1, minWidth: 0 } : {}) }}>
            <HarnessEffectivePane
              snapshot={snapshot()!}
              scope={scope()}
              readOnly={isReadOnly()}
              saving={saving()}
              confirmResetAll={confirmResetAll()}
              confirmRollbackId={confirmRollbackId()}
              onRequestResetAll={() => confirmResetAll.set(true)}
              onConfirmResetAll={() => handleReset("all")}
              onCancelResetAll={() => confirmResetAll.set(false)}
              onRequestRollback={(id) => confirmRollbackId.set(id)}
              onConfirmRollback={handleRollback}
              onCancelRollback={() => confirmRollbackId.set(null)}
            />
          </View>
        </View>
      </If>
    </View>
  );
}
