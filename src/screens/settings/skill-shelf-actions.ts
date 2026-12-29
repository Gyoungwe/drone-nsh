import { signal } from "nsh";
import type {
  DroneClient,
  InstallSkillResult,
  RemoveSkillRepoResult,
  SkillCatalogEntry,
  SkillRepoUpdateCheckItem,
  SkillsUpdateInput,
  SkillsUpdateResult,
  SkillUpdateCheckItem,
} from "../../client";
import { language } from "../../i18n";
import { extractErrorMessage, normalizeSkillRepo } from "./helpers";
import { bioT } from "./strings-biocontext";
import { settingsT } from "./strings";

export type ShelfNotice = { readonly tone: "ok" | "warn" | "err"; readonly text: string };

export interface PendingSkillUpdatePreview {
  readonly input: SkillsUpdateInput;
  readonly loading: boolean;
  readonly result: SkillsUpdateResult | null;
  readonly error: string | null;
}

export interface PendingSkillRepoRemoval {
  readonly repo: string;
  readonly scope?: "global" | "project";
  readonly projectCwd?: string;
  readonly loading: boolean;
  readonly preview: RemoveSkillRepoResult | null;
  readonly error: string | null;
}

const SAFE_SKILL_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function isProtectedSkillSource(source?: string): boolean {
  if (!source) return false;
  const s = source.trim().toLowerCase();
  return s === "builtin" || s === "bundled" || s === "extension" || s.startsWith("npm:") || s.startsWith("builtin:");
}

/** True for any non-builtin/bundled user, project, or externally installed skill when the host supports removal. */
export function isSkillRemovable(sk: SkillCatalogEntry, hasRemoveApi: boolean): boolean {
  if (!hasRemoveApi) return false;
  if (isProtectedSkillSource(sk.source)) return false;
  if (sk.removable === false) return false;
  return true;
}

/** True when a repo group is a valid owner/repo slug containing at least one removable skill. */
export function isRemovableSkillRepo(
  repo: string,
  items: readonly SkillCatalogEntry[],
  hasRemoveRepoApi: boolean,
  hasRemoveSkillApi: boolean,
): boolean {
  if (!hasRemoveRepoApi) return false;
  const raw = repo.trim().toLowerCase();
  if (!raw || raw === "local" || raw === "builtin" || raw.startsWith("/") || raw.startsWith("~/")) return false;
  const normalized = normalizeSkillRepo(repo);
  if (!SAFE_SKILL_REPO_RE.test(normalized)) return false;
  const [owner = "", name = ""] = normalized.split("/");
  if (owner === "." || owner === ".." || name === "." || name === ".." || owner.includes("..") || name.includes("..")) {
    return false;
  }
  return items.some((sk) => isSkillRemovable(sk, hasRemoveSkillApi));
}

export interface SkillShelfActionDeps {
  readonly client: () => DroneClient;
  readonly skills: () => readonly SkillCatalogEntry[];
  readonly onSkillsChange: (next: SkillCatalogEntry[]) => void;
  /** Opens a repo group after an install so the new skill is visible. */
  readonly revealRepo: (repo: string) => void;
  /** Active project folder: the skill list is the one sessions in that project really load. */
  readonly cwd?: () => string | undefined;
}

/** State + async handlers of the 资源库 › Skill shelf (kept apart from the render tree). */
export function createSkillShelfActions(deps: SkillShelfActionDeps) {
  const isZh = () => language() === "zh";
  const notice = signal<ShelfNotice | null>(null);
  const updatingSkillId = signal<string | null>(null);
  const checkingRepoUpdates = signal(false);
  const updatingRepo = signal<string | null>(null);
  const repoUpdateMap = signal<Record<string, SkillRepoUpdateCheckItem>>({});
  const skillUpdateMap = signal<Record<string, SkillUpdateCheckItem>>({});
  const pendingSkillUpdate = signal<PendingSkillUpdatePreview | null>(null);
  const applyingSkillUpdate = signal(false);
  const inlinePreviewSkill = signal<SkillCatalogEntry | null>(null);
  const pendingRemoveSkill = signal<SkillCatalogEntry | null>(null);
  const removingSkill = signal(false);
  const pendingRemoveRepo = signal<PendingSkillRepoRemoval | null>(null);
  const removingRepo = signal(false);

  const settings = () => deps.client().settings;
  const zhEn = (zh: string, en: string) => (isZh() ? zh : en);

  const refreshSkills = async (fallback: () => SkillCatalogEntry[]) => {
    try {
      deps.onSkillsChange(await settings().listSkills(deps.cwd?.() || undefined));
    } catch {
      deps.onSkillsChange(fallback());
    }
  };

  const mergeTranslatedSkills = (updated: readonly SkillCatalogEntry[]) => {
    if (updated.length === 0) return;
    const byId = new Map(updated.map((s) => [s.id, s]));
    const merge = (prev: SkillCatalogEntry, next: SkillCatalogEntry): SkillCatalogEntry => ({
      ...next,
      usageCount: next.usageCount ?? prev.usageCount,
      lastUsedAt: next.lastUsedAt !== undefined ? next.lastUsedAt : prev.lastUsedAt,
    });
    deps.onSkillsChange(deps.skills().map((s) => (byId.has(s.id) ? merge(s, byId.get(s.id)!) : s)));
    const current = inlinePreviewSkill();
    if (current && byId.has(current.id)) inlinePreviewSkill.set(merge(current, byId.get(current.id)!));
  };

  const updateSkill = async (sk: SkillCatalogEntry) => {
    updatingSkillId.set(sk.id);
    notice.set(null);
    try {
      const updated = await settings().updateSkill(sk.id);
      deps.onSkillsChange(deps.skills().map((s) => (s.id === updated.id ? updated : s)));
      if (inlinePreviewSkill()?.id === updated.id) inlinePreviewSkill.set(updated);
      notice.set({ tone: "ok", text: settingsT("extUpdatedHotReload", { name: updated.name, version: updated.version }) });
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "更新技能失败", "Failed to update skill") });
    } finally {
      updatingSkillId.set(null);
    }
  };

  const repoUpdateInfo = (repo: string): SkillRepoUpdateCheckItem | undefined => {
    const map = repoUpdateMap();
    return map[repo] ?? map[normalizeSkillRepo(repo)];
  };
  const skillUpdateInfo = (skillId: string): SkillUpdateCheckItem | undefined => skillUpdateMap()[skillId];
  const updatableSkillIds = (): string[] =>
    Object.values(skillUpdateMap()).filter((s) => s.updateAvailable).map((s) => s.id);

  const checkRepoUpdates = async () => {
    const checkUnified = settings().checkSkillUpdates;
    const checkLegacy = settings().checkSkillRepoUpdates;
    if (checkingRepoUpdates() || (!checkUnified && !checkLegacy)) return;
    checkingRepoUpdates.set(true);
    notice.set(null);
    try {
      const res = checkUnified
        ? await checkUnified({ force: true })
        : { ...(await checkLegacy!()), skills: [] as SkillUpdateCheckItem[], rateLimited: false };
      const nextMap: Record<string, SkillRepoUpdateCheckItem> = {};
      for (const item of res.repos) { nextMap[item.repo] = item; nextMap[normalizeSkillRepo(item.repo)] = item; }
      repoUpdateMap.set(nextMap);
      const nextSkills: Record<string, SkillUpdateCheckItem> = {};
      for (const sk of res.skills ?? []) nextSkills[sk.id] = sk;
      skillUpdateMap.set(nextSkills);
      if (res.rateLimited) { notice.set({ tone: "warn", text: bioT("skillUpdateRateLimited") }); return; }
      const total = res.repos.length;
      const updatable = res.repos.filter((r) => r.updateAvailable).length;
      const failed = res.repos.filter((r) => Boolean(r.error));
      if (updatable > 0) notice.set({ tone: "ok", text: zhEn(`检测到 ${updatable} 个技能仓库有可用更新（共检查 ${total} 个仓库）。`, `Updates available in ${updatable} of ${total} skill repositories.`) });
      else if (failed.length > 0) notice.set({ tone: "err", text: zhEn(`已检查 ${total} 个仓库，其中 ${failed.length} 个检查失败：${failed[0]!.error}`, `Checked ${total} repos; ${failed.length} failed: ${failed[0]!.error}`) });
      else notice.set({ tone: "ok", text: zhEn(`已检查 ${total} 个技能仓库，全部已是最新版本。`, `Checked ${total} skill repositories; all are up to date.`) });
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "检查技能仓库更新失败", "Failed to check skill repository updates") });
    } finally {
      checkingRepoUpdates.set(false);
    }
  };

  let skillUpdateSeq = 0;
  const previewSkillUpdate = async (input: SkillsUpdateInput) => {
    const fn = settings().updateSkills;
    if (!fn || applyingSkillUpdate()) return;
    const seq = ++skillUpdateSeq;
    pendingSkillUpdate.set({ input, loading: true, result: null, error: null });
    try {
      const result = await fn({ ...input, previewOnly: true });
      if (seq === skillUpdateSeq) pendingSkillUpdate.set({ input, loading: false, result, error: null });
    } catch (err) {
      if (seq === skillUpdateSeq) pendingSkillUpdate.set({ input, loading: false, result: null, error: extractErrorMessage(err, "预览技能更新失败", "Failed to preview skill update") });
    }
  };

  const cancelSkillUpdatePreview = () => {
    if (applyingSkillUpdate()) return;
    skillUpdateSeq += 1;
    pendingSkillUpdate.set(null);
  };

  const confirmSkillUpdate = async () => {
    const pending = pendingSkillUpdate();
    const fn = settings().updateSkills;
    if (!pending || pending.loading || !fn || applyingSkillUpdate()) return;
    const diffs = pending.result?.diffs ?? [];
    if (diffs.length === 0 || diffs.some((d) => d.blocked || d.securityFindings.some((f) => f.severity === "block"))) return;
    const validCommits = new Set(diffs.map((d) => d.newCommit.trim().toLowerCase()).filter((c) => /^[0-9a-f]{40}$/.test(c)));
    const targetCommit = validCommits.size === 1 ? [...validCommits][0] : undefined;
    applyingSkillUpdate.set(true);
    notice.set(null);
    try {
      const res = await fn({ ...pending.input, ...(targetCommit ? { targetCommit } : {}), previewOnly: false });
      await refreshSkills(() => [...deps.skills()]);
      const remaining = { ...skillUpdateMap() };
      for (const id of res.updated) delete remaining[id];
      skillUpdateMap.set(remaining);
      if (res.failed.length === 0) {
        const updatedRepos = new Set(diffs.map((d) => normalizeSkillRepo(d.repo)));
        repoUpdateMap.update((prev) => {
          const next = { ...prev };
          for (const r of updatedRepos) {
            if (next[r] && !Object.values(remaining).some((s) => s.updateAvailable && normalizeSkillRepo(s.repo) === r)) {
              next[r] = { ...next[r]!, updateAvailable: false };
            }
          }
          return next;
        });
      }
      pendingSkillUpdate.set(null);
      if (res.failed.length > 0) notice.set({ tone: "err", text: zhEn(`更新完成：成功 ${res.updated.length} 项，失败 ${res.failed.length} 项（${res.failed[0]!.error}）。`, `Updated ${res.updated.length}, failed ${res.failed.length}: ${res.failed[0]!.error}`) });
      else notice.set({ tone: "ok", text: zhEn(`已安全更新 ${res.updated.length} 项技能。`, `Safely updated ${res.updated.length} skill(s).`) });
    } catch (err) {
      const msg = extractErrorMessage(err, "更新技能失败", "Failed to update skills");
      pendingSkillUpdate.set({ ...pending, error: msg });
      notice.set({ tone: "err", text: msg });
    } finally {
      applyingSkillUpdate.set(false);
    }
  };

  const updateRepo = async (repo: string) => {
    const update = settings().updateSkillRepo;
    if (updatingRepo() || !update) return;
    updatingRepo.set(repo);
    notice.set(null);
    try {
      const res = await update(repo);
      await refreshSkills(() => [...deps.skills()]);
      const prev = repoUpdateInfo(repo);
      const hasFailures = res.failed.length > 0;
      const latest = res.commit ?? prev?.latestCommit ?? prev?.installedCommit ?? null;
      const nextItem: SkillRepoUpdateCheckItem = {
        repo, installedCommit: hasFailures && res.updated.length === 0 ? (prev?.installedCommit ?? null) : latest,
        latestCommit: latest, updateAvailable: hasFailures, skillNames: prev?.skillNames ?? [...res.updated, ...res.skipped],
      };
      repoUpdateMap.update((m) => ({ ...m, [repo]: nextItem, [normalizeSkillRepo(repo)]: nextItem }));
      const sha = res.commit ? ` (${res.commit.slice(0, 7)})` : "";
      if (hasFailures) {
        const f = res.failed[0]!;
        notice.set({ tone: "err", text: zhEn(`仓库 ${repo}${sha}：更新 ${res.updated.length} 项，跳过 ${res.skipped.length} 项，失败 ${res.failed.length} 项（${f.name}: ${f.error}）。`, `Repo ${repo}${sha}: updated ${res.updated.length}, skipped ${res.skipped.length}, failed ${res.failed.length} (${f.name}: ${f.error}).`) });
      } else if (res.updated.length > 0) {
        notice.set({ tone: "ok", text: zhEn(`仓库 ${repo}${sha} 已更新 ${res.updated.length} 项技能（${res.updated.join("、")}）。`, `Updated ${res.updated.length} skill(s) from ${repo}${sha}.`) });
      } else {
        notice.set({ tone: "ok", text: zhEn(`仓库 ${repo}${sha} 下所有技能已是最新（跳过 ${res.skipped.length} 项）。`, `All skills in ${repo}${sha} are already up to date (${res.skipped.length} skipped).`) });
      }
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, `更新仓库 ${repo} 失败`, `Failed to update repository ${repo}`) });
    } finally {
      updatingRepo.set(null);
    }
  };

  const skillInstalled = async (result: InstallSkillResult) => {
    await refreshSkills(() => {
      const installed = result.installedSkill;
      const list = deps.skills();
      if (!installed) return [...list];
      return list.some((s) => s.id === installed.id)
        ? list.map((s) => (s.id === installed.id ? installed : s))
        : [...list, installed];
    });
    if (result.sourceRepo) deps.revealRepo(normalizeSkillRepo(result.sourceRepo));
    notice.set({ tone: "ok", text: settingsT("skillPreviewInstalledSuccess", { name: result.name, path: result.targetPath }) });
  };

  const confirmRemoveSkill = async () => {
    const target = pendingRemoveSkill();
    const remove = settings().removeSkill;
    if (!target || !remove) return;
    if (!isSkillRemovable(target, true)) {
      pendingRemoveSkill.set(null);
      return;
    }
    removingSkill.set(true);
    notice.set(null);
    const projectCwd = deps.cwd?.() || undefined;
    const scope = target.source === "project" ? ("project" as const) : ("global" as const);
    try {
      await remove({ id: target.id, scope, ...(projectCwd ? { projectCwd } : {}) });
      await refreshSkills(() => deps.skills().filter((s) => s.id !== target.id));
      if (inlinePreviewSkill()?.id === target.id) inlinePreviewSkill.set(null);
      pendingRemoveSkill.set(null);
      notice.set({ tone: "ok", text: settingsT("skillUninstallSuccess", { name: target.name }) });
    } catch (err) {
      pendingRemoveSkill.set(null);
      notice.set({ tone: "err", text: extractErrorMessage(err, "卸载技能失败", "Failed to uninstall skill") });
    } finally {
      removingSkill.set(false);
    }
  };

  let previewRepoSeq = 0;

  const previewRemoveSkillRepo = async (repo: string, items?: readonly SkillCatalogEntry[]) => {
    const removeRepo = settings().removeSkillRepo;
    if (!removeRepo || removingRepo()) return;
    const repoId = normalizeSkillRepo(repo);
    const seq = ++previewRepoSeq;
    const projectCwd = deps.cwd?.() || undefined;
    const repoItems = items ?? deps.skills().filter((s) => normalizeSkillRepo(s.repo) === repoId);
    const removableItems = repoItems.filter((s) => isSkillRemovable(s, Boolean(settings().removeSkill)));
    const hasProject = removableItems.some((s) => s.source === "project");
    const hasGlobal = removableItems.some((s) => s.source !== "project");
    const scope = hasProject && !hasGlobal ? ("project" as const) : !hasProject && hasGlobal ? ("global" as const) : undefined;
    pendingRemoveRepo.set({ repo: repoId, scope, projectCwd, loading: true, preview: null, error: null });
    notice.set(null);
    try {
      const preview = await removeRepo({
        repoId,
        ...(scope ? { scope } : {}),
        ...(projectCwd ? { projectCwd } : {}),
        dryRun: true,
      });
      if (seq === previewRepoSeq && pendingRemoveRepo()?.repo === repoId) {
        pendingRemoveRepo.set({ repo: repoId, scope, projectCwd, loading: false, preview, error: null });
      }
    } catch (err) {
      const msg = extractErrorMessage(err, `预览卸载仓库 ${repoId} 失败`, `Failed to preview uninstall for ${repoId}`);
      if (seq === previewRepoSeq && pendingRemoveRepo()?.repo === repoId) {
        pendingRemoveRepo.set({ repo: repoId, scope, projectCwd, loading: false, preview: null, error: msg });
      }
    }
  };

  const removeSkillRepo = async () => {
    const pending = pendingRemoveRepo();
    const removeRepo = settings().removeSkillRepo;
    if (!pending || pending.loading || !removeRepo || removingRepo()) return;
    removingRepo.set(true);
    notice.set(null);
    try {
      const res = await removeRepo({
        repoId: pending.repo,
        ...(pending.scope ? { scope: pending.scope } : {}),
        ...(pending.projectCwd ? { projectCwd: pending.projectCwd } : {}),
        dryRun: false,
      });
      const removedIds = new Set(res.removedSkillIds);
      await refreshSkills(() => deps.skills().filter((s) => !removedIds.has(s.id)));
      const curPreview = inlinePreviewSkill();
      if (curPreview && removedIds.has(curPreview.id)) inlinePreviewSkill.set(null);
      pendingRemoveRepo.set(null);
      const skippedCount = res.skipped?.length ?? 0;
      notice.set({
        tone: "ok",
        text: zhEn(
          skippedCount > 0
            ? `已卸载仓库 ${pending.repo} 下的 ${res.removedCount} 项技能（跳过 ${skippedCount} 项受保护技能）。`
            : `已卸载仓库 ${pending.repo} 下的 ${res.removedCount} 项技能。`,
          skippedCount > 0
            ? `Uninstalled ${res.removedCount} skill(s) from ${pending.repo} (${skippedCount} protected skipped).`
            : `Uninstalled ${res.removedCount} skill(s) from ${pending.repo}.`,
        ),
      });
    } catch (err) {
      const msg = extractErrorMessage(err, `卸载仓库 ${pending.repo} 失败`, `Failed to uninstall repository ${pending.repo}`);
      pendingRemoveRepo.set({ ...pending, error: msg });
      notice.set({ tone: "err", text: msg });
    } finally {
      removingRepo.set(false);
    }
  };

  return {
    notice, updatingSkillId, checkingRepoUpdates, updatingRepo, inlinePreviewSkill,
    pendingRemoveSkill, removingSkill, pendingRemoveRepo, removingRepo,
    pendingSkillUpdate, applyingSkillUpdate, repoUpdateInfo, skillUpdateInfo,
    updatableSkillIds, mergeTranslatedSkills, updateSkill, checkRepoUpdates,
    previewSkillUpdate, cancelSkillUpdatePreview, confirmSkillUpdate, updateRepo,
    skillInstalled, confirmRemoveSkill, previewRemoveSkillRepo, removeSkillRepo,
  };
}

export type SkillShelfActions = ReturnType<typeof createSkillShelfActions>;
