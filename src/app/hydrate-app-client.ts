import { batch } from "nsh";
import type {
  ComputeHost,
  ComputeJob,
  DroneClient,
  KnowledgeProposal,
  MemoryItem,
  MemoryProposal,
  ModelInfo,
  ProjectSpace,
  ProviderAuthInfo,
  SessionSummary,
} from "../client";
import {
  connectedModels,
  resolveModelContextWindow,
  withContextWindow,
} from "../client/model-options";
import { mergeMemoryItems } from "../screens/knowledge/SharedMemoryItemRow";
import { isSameNormalizedProjectPath } from "../screens/shell/memory-proposal-scope";
import { syncBotAvatarPrefsFromHost } from "../theme/bot-avatar-prefs";
import { uiOverridesStore } from "./ui-overrides-store";
import {
  extractLoggedInAccountLabel,
  pickEnabledModelId,
  type DroneAppState,
} from "./app-helpers";

/**
 * Runs the two-wave non-blocking hydration after `nextClient.connect()` succeeds:
 * Wave 1 (fast first paint): sessions, projects, models/providers/settings.
 * Wave 2 (background): quota, fast-brain, hosts, jobs, memory & knowledge proposals.
 */
export function hydrateAppClient(opts: {
  readonly state: DroneAppState;
  readonly nextClient: DroneClient;
  readonly isCurrent: () => boolean;
  readonly initialRevision: number;
  readonly initialModelsSeq: number;
  readonly getModelsRefreshSeq: () => number;
  readonly initialAccountLabelSeq?: number;
  readonly getAccountLabelSeq?: () => number;
  readonly initialQuotaSeq?: number;
  readonly getQuotaRefreshSeq?: () => number;
  readonly commitSessionsList?: (list: SessionSummary[]) => SessionSummary[] | null;
  readonly refreshWorkspaceFiles: (cwd: string, activeClient: DroneClient) => Promise<void>;
  readonly refreshSessionContext: (sessionId: string, activeClient: DroneClient) => Promise<void>;
  readonly refreshMemoryProposals?: (activeClient: DroneClient) => Promise<void>;
}) {
  const { state, nextClient, isCurrent, initialRevision, initialModelsSeq } = opts;

  if (state.activeCwd()) {
    void opts.refreshWorkspaceFiles(state.activeCwd(), nextClient);
  }

  // Fast first-paint wave: each stream resolves & updates signals independently.
  void nextClient.sessions
    .list()
    .catch(() => [] as SessionSummary[])
    .then((rawSessionList) => {
      if (!isCurrent()) return;
      const committed = opts.commitSessionsList
        ? opts.commitSessionsList(rawSessionList)
        : rawSessionList;
      const sessionList = committed ?? state.sessions();
      let newlySetCwd = "";
      let contextSessionId: string | null = null;
      batch(() => {
        if (committed) state.sessions.set(committed);
        if (
          state.activeSessionId() &&
          !sessionList.some((s) => s.id === state.activeSessionId() && !s.archived)
        ) {
          state.activeSessionId.set(null);
          state.stageSummary.set(undefined);
          state.todos.set([]);
          if (state.route() === "conversation") state.route.set("home");
        }
        const activeSession = sessionList.find(
          (s) => s.id === state.activeSessionId() && !s.archived,
        );
        if (!state.activeCwd() && activeSession?.cwd) {
          state.activeCwd.set(activeSession.cwd);
          newlySetCwd = activeSession.cwd;
        }
        contextSessionId = activeSession?.id ?? null;
      });
      if (newlySetCwd) void opts.refreshWorkspaceFiles(newlySetCwd, nextClient);
      if (contextSessionId) void opts.refreshSessionContext(contextSessionId, nextClient);
    });

  void nextClient.ops
    .listProjects()
    .catch(() => [] as ProjectSpace[])
    .then((projectList) => {
      if (!isCurrent()) return;
      let newlySetCwd = "";
      batch(() => {
        state.projects.set(projectList);
        if (!state.activeCwd()) {
          const firstActiveProject = projectList.find((p) => !p.archived);
          if (firstActiveProject?.cwd) {
            state.activeCwd.set(firstActiveProject.cwd);
            newlySetCwd = firstActiveProject.cwd;
          }
        }
      });
      if (newlySetCwd) void opts.refreshWorkspaceFiles(newlySetCwd, nextClient);
    });

  void Promise.all([
    nextClient.settings.listModels().catch(() => [] as ModelInfo[]),
    nextClient.settings.listProviders().catch(() => [] as ProviderAuthInfo[]),
    nextClient.settings.get().catch(() => null),
  ]).then(([rawModels, providers, settingsSnap]) => {
    if (!isCurrent()) return;
    const modelList = connectedModels(rawModels, providers);
    const oauthAccount = extractLoggedInAccountLabel(providers);
    batch(() => {
      if (initialModelsSeq === opts.getModelsRefreshSeq()) {
        state.models.set(modelList);
        const nextModelId = pickEnabledModelId(modelList, settingsSnap?.defaultModel ?? "");
        state.selectedModelId.set(nextModelId);
        const configuredWindow = resolveModelContextWindow(modelList, nextModelId);
        if (
          configuredWindow !== undefined &&
          state.contextUsage().usedTokens === 0 &&
          !state.contextUsage().breakdown
        ) {
          state.contextUsage.set(withContextWindow(state.contextUsage(), configuredWindow));
        }
      }
      if (
        opts.initialAccountLabelSeq === undefined ||
        !opts.getAccountLabelSeq ||
        opts.initialAccountLabelSeq === opts.getAccountLabelSeq()
      ) {
        state.loggedInAccountLabel.set(oauthAccount);
      }
      if (settingsSnap?.fastBrainLatencyMs !== undefined) {
        state.fastBrainLatencyMs.set(settingsSnap.fastBrainLatencyMs);
      }
      if (
        initialRevision === state.getAssistanceRevision() &&
        settingsSnap?.fastBrainEnabled !== undefined
      ) {
        state.fastBrainEnabled.set(Boolean(settingsSnap.fastBrainEnabled));
      }
      syncBotAvatarPrefsFromHost(
        settingsSnap as { botAvatarStyle?: unknown; botAvatarLiveEyes?: unknown } | null,
      );
    });
  });

  void uiOverridesStore.load(nextClient, state.activeCwd().trim() || undefined);

  // Background async wave: never blocks sidebar sessions, projects, or composer.
  if (nextClient.statusBar) {
    const initialQuotaSeq = opts.initialQuotaSeq;
    const isQuotaCurrent = () =>
      isCurrent() &&
      (initialQuotaSeq === undefined ||
        !opts.getQuotaRefreshSeq ||
        initialQuotaSeq === opts.getQuotaRefreshSeq());
    void nextClient.statusBar
      .quota()
      .catch(() => null)
      .then((quotaSnap) => {
        if (!isQuotaCurrent()) return;
        state.accountQuota.set(quotaSnap);
      });
  } else {
    state.accountQuota.set(null);
  }

  void nextClient.settings
    .getFastBrain()
    .catch(() => null)
    .then((assistance) => {
      if (!isCurrent()) return;
      if (initialRevision === state.getAssistanceRevision()) {
        if (assistance) state.updateAssistance(assistance);
        else state.needsJevKey.set(false);
      }
    });

  void nextClient.ops
    .listHosts()
    .catch(() => [] as ComputeHost[])
    .then((hostList) => {
      if (isCurrent()) state.hosts.set(hostList);
    });

  void nextClient.ops
    .listJobs()
    .catch(() => [] as ComputeJob[])
    .then((jobList) => {
      if (isCurrent()) state.jobs.set(jobList);
    });

  if (nextClient.memory) {
    const cwd = state.activeCwd().trim();
    const initialMemRev = state.memoryRevision();
    const listGlobal = nextClient.memory.list("global").catch(() => [] as MemoryItem[]);
    const listProject = cwd
      ? nextClient.memory.list("project", cwd).catch(() => [] as MemoryItem[])
      : Promise.resolve([] as MemoryItem[]);
    void Promise.all([listProject, listGlobal]).then(([projList, globalList]) => {
      if (!isCurrent() || state.activeCwd().trim() !== cwd || state.memoryRevision() !== initialMemRev) return;
      const scopedProj = cwd
        ? projList
            .filter((m) => m.scope === "project" && (!m.projectCwd || isSameNormalizedProjectPath(m.projectCwd, cwd)))
            .map((m) => (m.projectCwd ? m : { ...m, projectCwd: cwd }))
        : [];
      const scopedGlobal = globalList.filter((m) => m.scope === "global");
      state.memoryItems.set(mergeMemoryItems([scopedProj, scopedGlobal]));
    });
    if (opts.refreshMemoryProposals) {
      void opts.refreshMemoryProposals(nextClient);
    } else {
      void nextClient.memory
        .listProposals()
        .catch(() => [] as MemoryProposal[])
        .then((propList) => {
          if (isCurrent()) state.memoryProposals.set(propList);
        });
    }
  }

  void nextClient.knowledge
    .listProposals()
    .catch(() => [] as KnowledgeProposal[])
    .then((wikiPropList) => {
      if (isCurrent()) state.knowledgeProposals.set(wikiPropList);
    });
}
