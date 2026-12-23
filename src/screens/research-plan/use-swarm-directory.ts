import { effect, signal } from "nsh";
import {
  normalizeResearchPlanSnapshot,
  parseResearchPlanUpdatedEvent,
  type DroneClient,
  type ResearchPlanSnapshot,
} from "../../client";
import {
  getScopedResearchPlan,
  listResearchPlansGrouped,
  type ResearchPlanProjectGroup,
  type ResearchPlanSummaryItem,
} from "../../client/research-plan-grouped";
import {
  buildLocalProjectGroups,
  enrichGroupsWithSnapshots,
  isUnassignedProject,
  matchesProjectDir,
  normalizeScopePath,
  projectDisplayLabel,
  projectGroupKey,
  sortProjectGroups,
} from "./swarm-project-scope";

export interface SwarmPreviewState {
  readonly projectDir: string;
  readonly projectName: string;
  readonly planId: string;
  readonly plan: ResearchPlanSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
}

export interface SwarmDirectoryControllerOptions {
  readonly getClient: () => DroneClient;
  readonly getProjectDir: () => string | undefined;
  readonly getIsTreeMode: () => boolean;
  readonly getIsZh: () => boolean;
  readonly getLivePlans: () => readonly ResearchPlanSnapshot[];
  readonly onSelectActivePlan: (planId: string) => void;
  readonly onClearChildView: () => void;
}

/**
 * Manages lightweight grouped directory loading (`researchPlans.listGrouped`),
 * per-project tree expansion defaults (active project only; unassigned collapsed),
 * and strictly scoped cross-project preview loading (`expectedProjectDir`).
 */
export function createSwarmDirectoryController(opts: SwarmDirectoryControllerOptions) {
  const collapsed = signal(false);
  const expandedGroupKeys = signal<string[]>([]);
  const remoteGroups = signal<ResearchPlanProjectGroup[] | null>(null);
  const groupsLoading = signal(false);
  const preview = signal<SwarmPreviewState | null>(null);
  let groupsEpoch = 0;
  let previewEpoch = 0;

  const resetPreview = () => {
    previewEpoch += 1;
    preview.set(null);
  };

  const refreshGroups = async () => {
    if (!opts.getIsTreeMode()) return;
    const req = ++groupsEpoch;
    groupsLoading.set(true);
    try {
      const grouped = await listResearchPlansGrouped(opts.getClient());
      if (req !== groupsEpoch) return;
      remoteGroups.set(grouped);
    } catch {
      if (req !== groupsEpoch) return;
      remoteGroups.set(null);
    } finally {
      if (req === groupsEpoch) groupsLoading.set(false);
    }
  };

  effect(() => {
    const client = opts.getClient();
    const dir = normalizeScopePath(opts.getProjectDir());
    const tree = opts.getIsTreeMode();
    expandedGroupKeys.set(dir ? [projectGroupKey(dir)] : []);
    if (!tree) {
      remoteGroups.set(null);
      return;
    }
    void refreshGroups();
    const unsub = client.events.subscribe((event) => {
      if (parseResearchPlanUpdatedEvent(event)) {
        void refreshGroups();
      } else if (event.type === "connection_state" && event.state === "connected") {
        void refreshGroups();
      }
    });
    return () => {
      groupsEpoch += 1;
      unsub();
    };
  });

  const groups = (): ResearchPlanProjectGroup[] => {
    const base = remoteGroups();
    const live = opts.getLivePlans();
    const merged =
      base !== null ? enrichGroupsWithSnapshots(base, live) : buildLocalProjectGroups(live);
    return sortProjectGroups(merged, opts.getProjectDir());
  };

  const selectRun = async (run: ResearchPlanSummaryItem, group: ResearchPlanProjectGroup) => {
    const activeNorm = normalizeScopePath(opts.getProjectDir());
    const groupNorm = normalizeScopePath(group.projectDir);
    opts.onClearChildView();

    if (activeNorm && groupNorm === activeNorm && !isUnassignedProject(group.projectDir)) {
      resetPreview();
      opts.onSelectActivePlan(run.planId);
      return;
    }

    const req = ++previewEpoch;
    const isZh = opts.getIsZh();
    const expectedDir = isUnassignedProject(group.projectDir) ? undefined : group.projectDir;
    const projectName = projectDisplayLabel(group.projectDir, group.projectName, isZh);
    preview.set({
      projectDir: group.projectDir,
      projectName,
      planId: run.planId,
      plan: null,
      loading: true,
      error: null,
    });
    try {
      const loaded = await getScopedResearchPlan(
        opts.getClient(),
        run.planId,
        expectedDir,
        normalizeResearchPlanSnapshot,
      );
      if (req !== previewEpoch) return;
      if (!loaded) {
        preview.set({
          projectDir: group.projectDir,
          projectName,
          planId: run.planId,
          plan: null,
          loading: false,
          error: isZh
            ? "未能加载该项目的 Swarm 运行（可能已删除或无权访问）"
            : "Unable to load this Swarm run.",
        });
        return;
      }
      if (
        (expectedDir && !matchesProjectDir(loaded.projectDir, expectedDir)) ||
        (!expectedDir && !isUnassignedProject(loaded.projectDir))
      ) {
        preview.set({
          projectDir: group.projectDir,
          projectName,
          planId: run.planId,
          plan: null,
          loading: false,
          error: isZh
            ? "运行记录与目标项目不匹配，已阻止跨项目展示"
            : "Blocked cross-project mismatch.",
        });
        return;
      }
      preview.set({
        projectDir: group.projectDir,
        projectName,
        planId: run.planId,
        plan: loaded,
        loading: false,
        error: null,
      });
    } catch (err) {
      if (req !== previewEpoch) return;
      preview.set({
        projectDir: group.projectDir,
        projectName,
        planId: run.planId,
        plan: null,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const backToCurrentProject = () => {
    resetPreview();
    opts.onClearChildView();
    const activeNorm = normalizeScopePath(opts.getProjectDir());
    if (activeNorm) expandedGroupKeys.set([projectGroupKey(activeNorm)]);
  };

  return {
    collapsed,
    expandedGroupKeys,
    groups,
    groupsLoading,
    preview,
    refreshGroups,
    resetPreview,
    selectRun,
    backToCurrentProject,
  };
}
