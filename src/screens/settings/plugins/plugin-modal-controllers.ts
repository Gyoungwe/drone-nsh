import { signal, untracked } from "nsh";
import type { PluginPreviewResult } from "../../../client/protocol.generated";
import {
  isScienceSkillsOfflineError,
  isScienceSkillsOfflinePreview,
  sanitizePluginError,
  sanitizeSkillDocText,
  validateGithubPluginSource,
  validateLocalPluginDir,
  validateSubPackagePath,
} from "./plugin-security";
import type { Hub } from "./use-plugin-hub-state";

export interface BoundImportPreview {
  readonly mode: "github" | "local";
  readonly source: string;
  readonly subPackage: string;
  readonly projectKey: string;
  readonly result: PluginPreviewResult;
}

export interface ImportCopyLabels {
  readonly invalidGithubSource: () => string;
  readonly invalidSubPackage: () => string;
  readonly invalidLocalPath: () => string;
  readonly importUnavailable: () => string;
  readonly previewStaleError: () => string;
  readonly previewFailed: () => string;
  readonly installFailed: () => string;
  readonly offlineBlocked?: () => string;
}

/** Stateful controller for `ImportPluginModal`: enforces in-flight locks, epoch guards, and digest binding. */
export function createImportModalController(hub: Hub, labels: ImportCopyLabels) {
  const sourceInput = signal("");
  const subPackageInput = signal("");
  const previewBinding = signal<BoundImportPreview | null>(null);
  const busy = signal<"preview" | "install" | null>(null);
  const errMsg = signal<string | null>(null);

  let previewEpoch = 0;
  let pickEpoch = 0;
  let modalOpenEpoch = 0;
  let previewInFlight = false;
  let installInFlight = false;

  const preview = () => previewBinding()?.result ?? null;

  const invalidatePreview = () => {
    previewEpoch += 1;
    if (untracked(() => previewBinding() !== null)) previewBinding.set(null);
    if (untracked(() => errMsg() !== null)) errMsg.set(null);
  };

  const resetForm = () => {
    previewEpoch += 1;
    pickEpoch += 1;
    if (untracked(() => sourceInput() !== "")) sourceInput.set("");
    if (untracked(() => subPackageInput() !== "")) subPackageInput.set("");
    if (untracked(() => previewBinding() !== null)) previewBinding.set(null);
    if (untracked(() => errMsg() !== null)) errMsg.set(null);
  };

  const close = () => {
    modalOpenEpoch += 1;
    resetForm();
    hub.importMode.set(null);
    hub.menu.set(null);
  };

  const bumpOpenEpoch = () => { modalOpenEpoch += 1; };
  const disposeEpochs = () => { previewEpoch += 1; pickEpoch += 1; };

  const validateCurrentInput = ():
    | { readonly ok: true; readonly mode: "github" | "local"; readonly source: string; readonly subPackage?: string }
    | { readonly ok: false; readonly error: string } => {
    const mode = hub.importMode();
    if (mode === "github") {
      const source = validateGithubPluginSource(sourceInput());
      if (!source) return { ok: false, error: labels.invalidGithubSource() };
      const sub = validateSubPackagePath(subPackageInput());
      if (!sub.ok) return { ok: false, error: labels.invalidSubPackage() };
      return { ok: true, mode, source, subPackage: sub.value };
    }
    if (mode === "local") {
      const source = validateLocalPluginDir(sourceInput());
      if (!source) return { ok: false, error: labels.invalidLocalPath() };
      return { ok: true, mode, source };
    }
    return { ok: false, error: labels.importUnavailable() };
  };

  const setSource = (next: string) => {
    sourceInput.set(next);
    invalidatePreview();
  };

  const setSubPackage = (next: string) => {
    subPackageInput.set(next);
    invalidatePreview();
  };

  const pickDir = async () => {
    if (!hub.pickLocalDirectory || previewInFlight || installInFlight) return;
    const reqPick = ++pickEpoch;
    errMsg.set(null);
    try {
      const picked = await hub.pickLocalDirectory();
      if (reqPick !== pickEpoch || hub.menu() !== "add" || hub.importMode() !== "local") return;
      if (picked?.trim()) {
        const clean = validateLocalPluginDir(picked);
        invalidatePreview();
        if (clean) sourceInput.set(clean);
        else errMsg.set(labels.invalidLocalPath());
      }
    } catch (err) {
      if (reqPick === pickEpoch) errMsg.set(sanitizePluginError(err, labels.previewFailed()));
    }
  };

  const fetchPreview = async () => {
    if (previewInFlight || installInFlight) return;
    const validated = validateCurrentInput();
    if (!validated.ok) {
      invalidatePreview();
      errMsg.set(validated.error);
      return;
    }
    if (!hub.previewImport) {
      errMsg.set(labels.importUnavailable());
      return;
    }
    const reqEpoch = ++previewEpoch;
    const reqProject = hub.projectKey();
    previewInFlight = true;
    busy.set("preview");
    errMsg.set(null);
    previewBinding.set(null);
    try {
      const res = await hub.previewImport({
        source: validated.source,
        subPackage: validated.subPackage,
        scope: "project",
      });
      if (reqEpoch !== previewEpoch || hub.menu() !== "add" || hub.importMode() !== validated.mode || hub.projectKey() !== reqProject) {
        return;
      }
      const offline = isScienceSkillsOfflinePreview(res);
      const effectiveRes = offline ? { ...res, blocked: true } : res;
      if (offline && labels.offlineBlocked) errMsg.set(labels.offlineBlocked());
      previewBinding.set({
        mode: validated.mode,
        source: validated.source,
        subPackage: validated.subPackage ?? "",
        projectKey: reqProject,
        result: effectiveRes,
      });
    } catch (err) {
      if (reqEpoch === previewEpoch) {
        errMsg.set(isScienceSkillsOfflineError(err) && labels.offlineBlocked
          ? labels.offlineBlocked()
          : sanitizePluginError(err, labels.previewFailed()));
      }
    } finally {
      previewInFlight = false;
      if (busy() === "preview") busy.set(null);
    }
  };

  const confirmInstall = async () => {
    if (installInFlight || previewInFlight) return;
    const bound = previewBinding();
    const validated = validateCurrentInput();
    const curProject = hub.projectKey();
    if (
      !bound ||
      bound.result.blocked ||
      isScienceSkillsOfflinePreview(bound.result) ||
      !bound.result.previewDigest?.trim() ||
      !validated.ok ||
      bound.mode !== validated.mode ||
      bound.source !== validated.source ||
      bound.subPackage !== (validated.subPackage ?? "") ||
      bound.projectKey !== curProject
    ) {
      if (bound && isScienceSkillsOfflinePreview(bound.result) && labels.offlineBlocked) {
        errMsg.set(labels.offlineBlocked());
        return;
      }
      invalidatePreview();
      errMsg.set(labels.previewStaleError());
      return;
    }
    if (!hub.installImport) {
      errMsg.set(labels.importUnavailable());
      return;
    }
    const reqOpenEpoch = modalOpenEpoch;
    installInFlight = true;
    busy.set("install");
    errMsg.set(null);
    try {
      const res = await hub.installImport({
        source: bound.source,
        subPackage: bound.subPackage || undefined,
        previewDigest: bound.result.previewDigest,
        scope: "project",
      });
      if (reqOpenEpoch === modalOpenEpoch && hub.projectKey() === curProject) {
        close();
        const targetPack = hub.data().packs.find((p) => p.pluginKey === res.pluginKey || p.id === res.pluginKey);
        hub.open(targetPack?.id ?? res.pluginKey);
      }
    } catch (err) {
      if (reqOpenEpoch === modalOpenEpoch) {
        errMsg.set(isScienceSkillsOfflineError(err) && labels.offlineBlocked
          ? labels.offlineBlocked()
          : sanitizePluginError(err, labels.installFailed()));
      }
    } finally {
      installInFlight = false;
      if (busy() === "install") busy.set(null);
    }
  };

  return {
    sourceInput, subPackageInput, previewBinding, preview, busy, errMsg,
    setSource, setSubPackage, invalidatePreview, resetForm, close,
    bumpOpenEpoch, disposeEpochs, pickDir, fetchPreview, confirmInstall,
  };
}

export interface SkillDocModalState {
  readonly packId: string;
  readonly skillId: string;
  readonly loading: boolean;
  readonly content: string | null;
  readonly error: string | null;
}

/** Race-safe SKILL.md modal controller: prevents late responses from reviving closed or switched modals. */
export function createSkillDocController(deps: {
  readonly getPackId: () => string;
  readonly isSkillsTab: () => boolean;
  readonly readSkillDoc?: (packId: string, skillId: string) => Promise<string | null>;
  readonly emptyLabel: () => string;
  readonly errorLabel: () => string;
}) {
  const modal = signal<SkillDocModalState | null>(null);
  let epoch = 0;

  const close = () => {
    epoch += 1;
    if (untracked(() => modal() !== null)) modal.set(null);
  };

  const open = async (skillId: string) => {
    const packId = deps.getPackId();
    const reqEpoch = ++epoch;
    modal.set({ packId, skillId, loading: true, content: null, error: null });
    if (!deps.readSkillDoc) {
      modal.set({ packId, skillId, loading: false, content: null, error: deps.emptyLabel() });
      return;
    }
    try {
      const raw = await deps.readSkillDoc(packId, skillId);
      const cur = untracked(() => modal());
      if (reqEpoch !== epoch || !cur || cur.packId !== packId || cur.skillId !== skillId || deps.getPackId() !== packId || !deps.isSkillsTab()) {
        return;
      }
      const { text } = sanitizeSkillDocText(raw);
      modal.set({ packId, skillId, loading: false, content: text || null, error: text ? null : deps.emptyLabel() });
    } catch (err) {
      const cur = untracked(() => modal());
      if (reqEpoch !== epoch || !cur || cur.packId !== packId || cur.skillId !== skillId || deps.getPackId() !== packId || !deps.isSkillsTab()) {
        return;
      }
      modal.set({ packId, skillId, loading: false, content: null, error: sanitizePluginError(err, deps.errorLabel()) });
    }
  };

  return { modal, open, close };
}
