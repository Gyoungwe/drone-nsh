import { signal } from "nsh";
import type {
  AppRestartResult, DroneClient, HomebrewUpgradeResult, HotUpdateApplyResult, UpdateChannel, UpdateCheckResult,
  UpdateLifecycleStage, UpdatePreferences, UpdatePreferencesPatch, UpdateProgressEvent, UpdateSkipInput,
  UpdateStateChangedEvent, UpdateStatusSnapshot,
} from "../client";
import { language } from "../i18n";
import {
  clearAppliedCheckResult, compareSemver, formatUpdateError, isOfficialColdReleaseWithoutHotManifest,
  isShellUpgradeRequired, isValidForwardUpdate, resolveRunningFloorVersion, sanitizeUpdateDiagnosticText,
} from "../screens/settings/update-helpers";
import { hasValidStagedUpdate, isColdUpgradeSupersedingStaged, isHomebrewUpgradeVerified, resolveHomebrewInstalledVersion, resolveTargetClientVersion } from "../screens/settings/update-summary-model";

export type GlobalUpdateActionKind = "check" | "hot" | "brew" | "channel" | "prefs" | "skip" | "restart" | null;
export interface UpdateReadyNotice {
  readonly key: string; readonly stage: UpdateLifecycleStage; readonly channel: UpdateChannel;
  readonly isRolling: boolean; readonly version: string; readonly seq: number;
}

const DEFAULT_PREFS: UpdatePreferences = { autoDownloadUpdates: true, checkInterval: "auto" };
const MAX_REMINDED_KEYS = 256;
const snapshotSig = signal<UpdateStatusSnapshot | null>(null);
const checkResultSig = signal<UpdateCheckResult | null>(null);
const progressSig = signal<UpdateProgressEvent | null>(null);
const hotResultSig = signal<HotUpdateApplyResult | null>(null);
const brewResultSig = signal<HomebrewUpgradeResult | null>(null);
const loadingSig = signal(false);
const statusLoadFailedSig = signal(false);
const actionSig = signal<GlobalUpdateActionKind>(null);
const errorSig = signal<string | null>(null);
const modalOpenSig = signal(false);
const pendingNoticeSig = signal<UpdateReadyNotice | null>(null);
const connectedSig = signal(false);

let activeClient: DroneClient | null = null;
let isConnected = false;
let currentAction: GlobalUpdateActionKind = null;
let isLoading = false;
let unsubEvents: (() => void) | null = null;
let generation = 0;
let statusSeq = 0;
let prefsSeq = 0;
let restartingGen: number | null = null;
let nextBinderId = 0;
const activeBinders = new Map<number, { client: DroneClient; connected: boolean }>();
const remindedKeys = new Set<string>();
const isZh = () => language() === "zh";
const setAction = (next: GlobalUpdateActionKind) => { currentAction = next; actionSig.set(next); };
const setLoading = (next: boolean) => { isLoading = next; loadingSig.set(next); };
const dropEventSub = () => { if (!unsubEvents) return; try { unsubEvents(); } catch { /* ignore */ } unsubEvents = null; };

function isColdUpgradeAvailableFor(snap: UpdateStatusSnapshot | null, res: UpdateCheckResult | null): boolean {
  if (!res) return false;
  const shellNeeded = isShellUpgradeRequired(res, snap?.shellVersion ?? res.currentVersion);
  return Boolean(shellNeeded || (res.updateAvailable && !res.hotUpdateAvailable && (res.verified || isOfficialColdReleaseWithoutHotManifest(res))));
}

function resolveEffectiveSkipTarget(
  snap: UpdateStatusSnapshot | null,
  check: UpdateCheckResult | null,
): { readonly version: string | null; readonly seq: number; readonly isCold: boolean } {
  const coldAvail = isColdUpgradeAvailableFor(snap, check);
  if (isColdUpgradeSupersedingStaged(snap, check, coldAvail)) {
    return { version: resolveTargetClientVersion(check) ?? check?.latestVersion ?? null, seq: 0, isCold: true };
  }
  if (hasValidStagedUpdate(snap, check) && snap?.stagedVersion?.trim()) {
    return { version: snap.stagedVersion.trim(), seq: snap.stagedSeq ?? 0, isCold: false };
  }
  if (check?.latestVersion?.trim()) {
    return { version: check.latestVersion.trim(), seq: coldAvail ? 0 : (check.latestSeq ?? 0), isCold: coldAvail };
  }
  return { version: snap?.stagedVersion?.trim() || null, seq: snap?.stagedSeq ?? 0, isCold: false };
}

export function isUpdateSkipped(snap: UpdateStatusSnapshot | null, check: UpdateCheckResult | null): boolean {
  if (!snap) return false;
  const isRolling = (snap.channel ?? check?.channel) === "rolling";
  const target = resolveEffectiveSkipTarget(snap, check);
  if (isRolling && !target.isCold && target.seq > 0 && snap.skippedSeq != null) return target.seq <= snap.skippedSeq;
  if (snap.skippedVersion && target.version) {
    const cmp = compareSemver(target.version, snap.skippedVersion);
    return cmp !== null ? cmp <= 0 : target.version === snap.skippedVersion;
  }
  return false;
}

const shellUpgradeNeeded = () => isShellUpgradeRequired(checkResultSig(), snapshotSig()?.shellVersion ?? checkResultSig()?.currentVersion);
const coldUpgradeAvailable = () => isColdUpgradeAvailableFor(snapshotSig(), checkResultSig());
const canHotUpdate = () => Boolean(checkResultSig()?.hotUpdateAvailable) && !shellUpgradeNeeded();

function resolveStage(): UpdateLifecycleStage {
  const act = actionSig();
  if (act === "restart") return "restarting";
  if (act === "hot" || act === "brew") return "downloading";
  if (act === "check" || act === "channel") return "checking";
  const snap = snapshotSig();
  const check = checkResultSig();
  if (isUpdateSkipped(snap, check)) return "idle";
  const isRolling = (snap?.channel ?? check?.channel) === "rolling";
  const runningVer = resolveRunningFloorVersion(snap?.runningVersion, snap?.shellVersion, snap?.currentVersion, check?.currentVersion);
  const runningSeq = snap?.runningSeq ?? 0;
  const validStaged = hasValidStagedUpdate(snap, check);
  const coldAvail = coldUpgradeAvailable();
  if (isColdUpgradeSupersedingStaged(snap, check, coldAvail)) return "cold-update-available";
  if (validStaged) return "ready";
  if (coldAvail) {
    const coldTarget = resolveTargetClientVersion(check);
    if (isValidForwardUpdate(runningVer, runningSeq, coldTarget, 0, isRolling)) return "cold-update-available";
  }
  if (canHotUpdate() && check?.verified) {
    if (isValidForwardUpdate(runningVer, runningSeq, check.latestVersion, check.latestSeq ?? 0, isRolling)) return "available";
  }
  if (snap?.stage === "checking" || snap?.stage === "downloading" || snap?.stage === "restarting" || snap?.stage === "error") {
    return snap.stage;
  }
  if (snap?.stage === "cold-update-available") {
    const coldTarget = resolveTargetClientVersion(check) ?? check?.latestVersion ?? null;
    if (isValidForwardUpdate(runningVer, runningSeq, coldTarget, 0, isRolling)) return "cold-update-available";
  }
  if (snap?.stage === "available") {
    const hotTarget = check?.latestVersion ?? null;
    if (isValidForwardUpdate(runningVer, runningSeq, hotTarget, check?.latestSeq ?? 0, isRolling)) return "available";
  }
  return "idle";
}

function clearTransient(): void {
  setLoading(false); statusLoadFailedSig.set(false); setAction(null);
  snapshotSig.set(null); checkResultSig.set(null); progressSig.set(null);
  hotResultSig.set(null); brewResultSig.set(null); errorSig.set(null); pendingNoticeSig.set(null);
}

function rememberNoticeKey(key: string): boolean {
  if (remindedKeys.has(key)) return false;
  if (remindedKeys.size >= MAX_REMINDED_KEYS) {
    const oldest = remindedKeys.values().next().value;
    if (oldest !== undefined) remindedKeys.delete(oldest);
  }
  remindedKeys.add(key);
  return true;
}

function handleStateChanged(ev: UpdateStateChangedEvent): void {
  const snap = ev.snapshot;
  const nextCheck = snap.lastResult !== undefined ? snap.lastResult : checkResultSig();
  snapshotSig.set(snap);
  if (snap.lastResult !== undefined) checkResultSig.set(snap.lastResult);
  if (ev.stage === "ready" || ev.stage === "idle" || ev.stage === "cold-update-available") progressSig.set(null);
  const notifiable = ev.stage === "ready" || ev.stage === "cold-update-available" || ev.stage === "available";
  if (!ev.notify || !notifiable || isUpdateSkipped(snap, nextCheck)) return;
  if (ev.stage === "ready" && isColdUpgradeSupersedingStaged(snap, nextCheck, isColdUpgradeAvailableFor(snap, nextCheck))) return;
  const runningVer = resolveRunningFloorVersion(ev.runningVersion, snap.runningVersion, snap.shellVersion, snap.currentVersion);
  const runningSeq = ev.runningSeq ?? snap.runningSeq ?? 0;
  const evSeq = ev.stage === "cold-update-available" ? 0 : ev.seq;
  if (!isValidForwardUpdate(runningVer, runningSeq, ev.version, evSeq, ev.isRolling)) return;
  const key = `${ev.channel}:${ev.version}:${evSeq}`;
  if (!rememberNoticeKey(key)) return;
  pendingNoticeSig.set({ key, stage: ev.stage, channel: ev.channel, isRolling: ev.isRolling, version: ev.version, seq: evSeq });
}

function loadStatus(client: DroneClient, seq: number): void {
  if (!client.updates) return;
  const reqSeq = ++statusSeq;
  setLoading(true); statusLoadFailedSig.set(false);
  void client.updates.status().then((snap) => {
    if (seq !== generation || reqSeq !== statusSeq) return;
    snapshotSig.set(snap); checkResultSig.set(snap.lastResult ?? null);
  }).catch((err) => {
    if (seq !== generation || reqSeq !== statusSeq) return;
    statusLoadFailedSig.set(true);
    errorSig.set(formatUpdateError(err, "读取版本与更新状态失败", "Failed to read update status", isZh()));
  }).finally(() => { if (seq === generation && reqSeq === statusSeq) setLoading(false); });
}

export function bindGlobalUpdatesClient(client: DroneClient, connected: boolean, opts?: { forceRefresh?: boolean }): () => void {
  const id = ++nextBinderId;
  const sameClient = activeClient === client;
  const reuse = sameClient && isConnected && connected && activeBinders.size > 0;
  activeBinders.set(id, { client, connected });
  if (!reuse || opts?.forceRefresh) {
    const seq = ++generation; statusSeq++; prefsSeq++;
    const switchedClient = activeClient !== null && !sameClient;
    const shouldReset = Boolean(opts?.forceRefresh) || !connected || switchedClient;
    if (switchedClient) remindedKeys.clear();
    activeClient = client; isConnected = connected; dropEventSub();
    if (connected && client.events?.subscribe) {
      unsubEvents = client.events.subscribe((ev) => {
        if (ev.type === "update_progress") progressSig.set(ev);
        else if (ev.type === "update_state_changed") handleStateChanged(ev);
      });
    }
    queueMicrotask(() => {
      if (seq !== generation) return;
      connectedSig.set(connected);
      if (shouldReset) clearTransient();
      if (connected && client.updates && currentAction === null) loadStatus(client, seq);
    });
  }
  return () => {
    activeBinders.delete(id);
    if (activeBinders.size === 0) {
      generation++; statusSeq++; prefsSeq++; dropEventSub(); activeClient = null; isConnected = false;
      queueMicrotask(() => { if (activeBinders.size === 0) connectedSig.set(false); });
    }
  };
}

export async function checkNow(skipBusyGuard = false): Promise<UpdateCheckResult | null> {
  const client = activeClient;
  if (!isConnected || !client?.updates || (!skipBusyGuard && (currentAction !== null || isLoading))) return null;
  const seq = generation; statusSeq++; setAction("check"); errorSig.set(null); progressSig.set(null);
  try {
    if (snapshotSig() === null) { try { const s = await client.updates.status(); if (seq === generation) { snapshotSig.set(s); statusLoadFailedSig.set(false); } } catch { /* continue */ } }
    const res = await client.updates.check();
    if (seq !== generation) return null;
    checkResultSig.set(res);
    snapshotSig.update((p) => p ? { ...p, currentVersion: res.currentVersion, channel: res.channel ?? p.channel, lastCheckedAt: res.checkedAt, lastResult: res, skippedVersion: null, skippedSeq: null } : p);
    return res;
  } catch (err) { if (seq === generation) errorSig.set(formatUpdateError(err, "检查更新失败", "Failed to check for updates", isZh())); return null; }
  finally { if (seq === generation) setAction(null); }
}

export async function applyHotUpdate(): Promise<HotUpdateApplyResult | null> {
  const client = activeClient;
  if (!isConnected || !client?.updates || currentAction !== null || !canHotUpdate() || !checkResultSig()?.verified) return null;
  const seq = generation; statusSeq++; setAction("hot"); errorSig.set(null); progressSig.set(null); hotResultSig.set(null);
  try {
    const res = await client.updates.applyHotUpdate();
    if (seq !== generation) return null;
    hotResultSig.set(res);
    if (res.status) { snapshotSig.set(res.status); checkResultSig.set(res.ok ? clearAppliedCheckResult(res.status.lastResult, res.activeVersion) : res.status.lastResult); }
    else { snapshotSig.update((p) => p ? { ...p, currentVersion: res.activeVersion, activeSlot: res.activeSlot, highWaterSeq: res.highWaterSeq, restartRecommended: res.restartRecommended, stage: res.ok && res.restartRecommended ? "ready" : p.stage } : p); if (res.ok) checkResultSig.update((p) => clearAppliedCheckResult(p, res.activeVersion)); }
    return res;
  } catch (err) { if (seq === generation) errorSig.set(formatUpdateError(err, "执行更新失败", "Failed to apply update", isZh())); return null; }
  finally { if (seq === generation && currentAction === "hot") setAction(null); }
}

export async function upgradeHomebrew(): Promise<HomebrewUpgradeResult | null> {
  const client = activeClient;
  if (!isConnected || !client?.updates || currentAction !== null) return null;
  const seq = generation; statusSeq++; setAction("brew"); errorSig.set(null); progressSig.set(null); brewResultSig.set(null);
  try {
    const target = resolveTargetClientVersion(checkResultSig());
    const res = await client.updates.upgradeHomebrew();
    if (seq !== generation) return null;
    brewResultSig.set(res);
    const verified = isHomebrewUpgradeVerified(res, target);
    const installed = resolveHomebrewInstalledVersion(res);
    const clearedStaged = { stagedSlot: null, stagedSeq: 0, stagedCommitSha: null, stagedAt: null, stagedUiReady: false } as const;
    if (res.status) {
      const needsRestart = verified && Boolean(installed && (compareSemver(installed, res.status.shellVersion) ?? 0) > 0);
      snapshotSig.set(
        needsRestart
          ? { ...res.status, ...clearedStaged, restartRecommended: true, stage: "ready", stagedVersion: installed }
          : verified
            ? { ...res.status, ...clearedStaged, restartRecommended: false, stage: "idle", stagedVersion: null }
            : res.status,
      );
      const cleared = verified ? clearAppliedCheckResult(res.status.lastResult ?? checkResultSig(), installed ?? res.status.currentVersion) : null;
      checkResultSig.set(verified ? (cleared ? { ...cleared, minShellVersion: null } : null) : (checkResultSig() ?? res.status.lastResult));
    } else if (verified && installed) {
      snapshotSig.update((p) => {
        if (!p) return p;
        const needsRestart = (compareSemver(installed, p.shellVersion) ?? 0) > 0;
        return needsRestart
          ? { ...p, ...clearedStaged, restartRecommended: true, stage: "ready", stagedVersion: installed }
          : { ...p, ...clearedStaged, restartRecommended: false, stage: "idle", stagedVersion: null };
      });
      const cleared = clearAppliedCheckResult(checkResultSig(), installed);
      checkResultSig.set(cleared ? { ...cleared, minShellVersion: null } : null);
    }
    return res;
  } catch (err) { if (seq === generation) errorSig.set(formatUpdateError(err, "Homebrew 升级失败", "Homebrew upgrade failed", isZh())); return null; }
  finally { if (seq === generation) setAction(null); }
}

export async function setChannel(next: UpdateChannel): Promise<UpdateStatusSnapshot | null> {
  const client = activeClient;
  if (!isConnected || !client?.updates || currentAction !== null || isLoading) return null;
  const seq = generation; statusSeq++; setAction("channel"); errorSig.set(null);
  try {
    const snap = await (client.updates.setChannel ?? client.updates.setUpdateChannel)(next);
    if (seq !== generation) return null;
    snapshotSig.set(snap); statusLoadFailedSig.set(false); checkResultSig.set(null);
    await checkNow(true);
    return snap;
  } catch (err) { if (seq === generation) errorSig.set(formatUpdateError(err, "切换更新通道失败", "Failed to switch update channel", isZh())); return null; }
  finally { if (seq === generation && currentAction === "channel") setAction(null); }
}

export async function setPreferences(patch: UpdatePreferencesPatch): Promise<UpdateStatusSnapshot | null> {
  const client = activeClient;
  if (!isConnected || !client?.updates?.setPreferences) return null;
  const seq = generation; const reqSeq = ++prefsSeq; statusSeq++; errorSig.set(null);
  try {
    const snap = await client.updates.setPreferences(patch);
    if (seq !== generation || reqSeq !== prefsSeq) return null;
    snapshotSig.set(snap); return snap;
  } catch (err) { if (seq === generation && reqSeq === prefsSeq) errorSig.set(formatUpdateError(err, "保存更新偏好失败", "Failed to save update preferences", isZh())); return null; }
}

export async function skipCurrentUpdate(input?: UpdateSkipInput): Promise<UpdateStatusSnapshot | null> {
  if (currentAction !== null) return null;
  const client = activeClient; const snap = snapshotSig(); const check = checkResultSig();
  const target = resolveEffectiveSkipTarget(snap, check);
  const payload: UpdateSkipInput = input ?? { version: target.version, seq: target.isCold ? null : (target.seq > 0 ? target.seq : null) };
  modalOpenSig.set(false);
  if (!isConnected || !client?.updates?.skipVersion) { snapshotSig.update((p) => p ? { ...p, skippedVersion: payload.version ?? null, skippedSeq: payload.seq ?? null, stage: "idle" } : p); return snapshotSig(); }
  const seq = generation; statusSeq++; setAction("skip"); errorSig.set(null);
  try { const next = await client.updates.skipVersion(payload); if (seq === generation) snapshotSig.set(next); return seq === generation ? next : null; }
  catch (err) { if (seq === generation) errorSig.set(formatUpdateError(err, "跳过版本失败", "Failed to skip version", isZh())); return null; }
  finally { if (seq === generation && currentAction === "skip") setAction(null); }
}

export async function restartApp(fromAutoRestart = false): Promise<AppRestartResult | null> {
  const client = activeClient; const seq = generation;
  if (!isConnected || !client?.updates || restartingGen === seq || (fromAutoRestart ? currentAction !== "restart" : currentAction !== null)) return null;
  restartingGen = seq; setAction("restart"); errorSig.set(null);
  try {
    const res = await client.updates.restartApp();
    if (seq !== generation) return null;
    if (!res.ok) errorSig.set(sanitizeUpdateDiagnosticText(res.message, 200) || (isZh() ? "当前环境不支持自动重启，请手动退出并重新打开应用。" : "Automatic restart is unavailable; please restart Drone manually."));
    return res;
  } catch (err) { if (seq === generation) errorSig.set(formatUpdateError(err, "重启应用失败", "Failed to restart Drone", isZh())); return null; }
  finally { if (restartingGen === seq) restartingGen = null; if (seq === generation) setAction(null); }
}

export const reloadGlobalUpdatesStatus = () => { if (isConnected && activeClient?.updates && !isLoading && currentAction === null) { errorSig.set(null); loadStatus(activeClient, generation); } };
export const openGlobalUpdateModal = () => modalOpenSig.set(true);
export const closeGlobalUpdateModal = () => modalOpenSig.set(false);
export const setGlobalUpdateAction = (next: GlobalUpdateActionKind) => setAction(next);
export const getGlobalUpdatesGeneration = () => generation;
export const consumePendingUpdateNotice = () => { const n = pendingNoticeSig(); if (n) pendingNoticeSig.set(null); return n; };
export function resetGlobalUpdatesForTests(): void {
  generation++; statusSeq++; prefsSeq++; restartingGen = null; dropEventSub();
  activeBinders.clear(); activeClient = null; isConnected = false; connectedSig.set(false);
  remindedKeys.clear(); modalOpenSig.set(false); clearTransient();
}
export function useGlobalUpdates() {
  return {
    snapshot: snapshotSig, checkResult: checkResultSig, stage: resolveStage, progress: progressSig,
    hotResult: hotResultSig, brewResult: brewResultSig, loading: loadingSig, statusLoadFailed: statusLoadFailedSig,
    action: actionSig, connected: connectedSig, modalOpen: modalOpenSig, pendingNotice: pendingNoticeSig,
    preferences: () => snapshotSig()?.preferences ?? DEFAULT_PREFS,
    isSkipped: () => isUpdateSkipped(snapshotSig(), checkResultSig()),
    shellUpgradeNeeded, coldUpgradeAvailable, canHotUpdate,
    openModal: openGlobalUpdateModal, closeModal: closeGlobalUpdateModal,
    checkNow, applyHotUpdate, upgradeHomebrew, setChannel, setPreferences, skipCurrentUpdate, restartApp,
    reloadStatus: reloadGlobalUpdatesStatus, error: errorSig, clearError: () => errorSig.set(null),
  };
}
