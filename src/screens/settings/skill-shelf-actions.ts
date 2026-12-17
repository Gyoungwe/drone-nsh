import { signal } from "nsh";
import type {
  DroneClient,
  InstallSkillResult,
  SkillCatalogEntry,
  SkillRepoUpdateCheckItem,
} from "../../client";
import { language } from "../../i18n";
import { extractErrorMessage, normalizeSkillRepo } from "./helpers";
import { settingsT } from "./strings";

export type ShelfNotice = { readonly tone: "ok" | "warn" | "err"; readonly text: string };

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
  const inlinePreviewSkill = signal<SkillCatalogEntry | null>(null);
  const pendingRemoveSkill = signal<SkillCatalogEntry | null>(null);
  const removingSkill = signal(false);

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

  const checkRepoUpdates = async () => {
    const check = settings().checkSkillRepoUpdates;
    if (checkingRepoUpdates() || !check) return;
    checkingRepoUpdates.set(true);
    notice.set(null);
    try {
      const res = await settings().checkSkillRepoUpdates!();
      const nextMap: Record<string, SkillRepoUpdateCheckItem> = {};
      for (const item of res.repos) {
        nextMap[item.repo] = item;
        nextMap[normalizeSkillRepo(item.repo)] = item;
      }
      repoUpdateMap.set(nextMap);
      const total = res.repos.length;
      const updatable = res.repos.filter((r) => r.updateAvailable).length;
      const failed = res.repos.filter((r) => Boolean(r.error));
      if (updatable > 0) {
        notice.set({ tone: "ok", text: zhEn(`检测到 ${updatable} 个技能仓库有可用更新（共检查 ${total} 个仓库）。`, `Updates available in ${updatable} of ${total} skill repositories.`) });
      } else if (failed.length > 0) {
        notice.set({ tone: "err", text: zhEn(`已检查 ${total} 个仓库，其中 ${failed.length} 个检查失败：${failed[0]!.error}`, `Checked ${total} repos; ${failed.length} failed: ${failed[0]!.error}`) });
      } else {
        notice.set({ tone: "ok", text: zhEn(`已检查 ${total} 个技能仓库，全部已是最新版本。`, `Checked ${total} skill repositories; all are up to date.`) });
      }
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "检查技能仓库更新失败", "Failed to check skill repository updates") });
    } finally {
      checkingRepoUpdates.set(false);
    }
  };

  const updateRepo = async (repo: string) => {
    const update = settings().updateSkillRepo;
    if (updatingRepo() || !update) return;
    updatingRepo.set(repo);
    notice.set(null);
    try {
      const res = await settings().updateSkillRepo!(repo);
      try {
        deps.onSkillsChange(await settings().listSkills(deps.cwd?.() || undefined));
      } catch {
        // Keep the current list when the refresh fails.
      }
      const prev = repoUpdateInfo(repo);
      const hasFailures = res.failed.length > 0;
      const latest = res.commit ?? prev?.latestCommit ?? prev?.installedCommit ?? null;
      const nextItem: SkillRepoUpdateCheckItem = {
        repo,
        installedCommit: hasFailures && res.updated.length === 0 ? (prev?.installedCommit ?? null) : latest,
        latestCommit: latest,
        updateAvailable: hasFailures,
        skillNames: prev?.skillNames ?? [...res.updated, ...res.skipped],
      };
      repoUpdateMap.update((m) => ({ ...m, [repo]: nextItem, [normalizeSkillRepo(repo)]: nextItem }));
      const sha = res.commit ? ` (${res.commit.slice(0, 7)})` : "";
      if (hasFailures) {
        const f = res.failed[0]!;
        notice.set({ tone: "err", text: zhEn(
          `仓库 ${repo}${sha}：更新 ${res.updated.length} 项，跳过 ${res.skipped.length} 项，失败 ${res.failed.length} 项（${f.name}: ${f.error}）。`,
          `Repo ${repo}${sha}: updated ${res.updated.length}, skipped ${res.skipped.length}, failed ${res.failed.length} (${f.name}: ${f.error}).`,
        ) });
      } else if (res.updated.length > 0) {
        notice.set({ tone: "ok", text: zhEn(
          `仓库 ${repo}${sha} 已更新 ${res.updated.length} 项技能（${res.updated.join("、")}）。`,
          `Updated ${res.updated.length} skill(s) from ${repo}${sha}.`,
        ) });
      } else {
        notice.set({ tone: "ok", text: zhEn(
          `仓库 ${repo}${sha} 下所有技能已是最新（跳过 ${res.skipped.length} 项）。`,
          `All skills in ${repo}${sha} are already up to date (${res.skipped.length} skipped).`,
        ) });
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
    removingSkill.set(true);
    notice.set(null);
    try {
      await settings().removeSkill!({ id: target.id });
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

  return {
    notice,
    updatingSkillId,
    checkingRepoUpdates,
    updatingRepo,
    inlinePreviewSkill,
    pendingRemoveSkill,
    removingSkill,
    repoUpdateInfo,
    mergeTranslatedSkills,
    updateSkill,
    checkRepoUpdates,
    updateRepo,
    skillInstalled,
    confirmRemoveSkill,
  };
}

export type SkillShelfActions = ReturnType<typeof createSkillShelfActions>;
