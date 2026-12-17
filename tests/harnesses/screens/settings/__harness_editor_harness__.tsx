import { host, mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import {
  type DroneClientWithHarnessConfig,
  type HarnessConfigApi,
  type HarnessConfigSnapshot,
  type HarnessEffectiveConfig,
  type HarnessOverridePayload,
  type HarnessScope,
  type HarnessSealState,
} from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { ExtensionsSettingsScreen, type SettingsTabId } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const BUILTIN: HarnessEffectiveConfig = {
  promptFragments: [],
  domainAliases: {
    bioinformatics: ["scRNA-seq", "DESeq2"],
    statistics: ["ANOVA", "FDR"],
    literature: ["PubMed", "DOI"],
  },
  deliveryStyle: {
    verbosity: "balanced",
    language: "auto",
    includeEvidenceSummary: false,
    customNote: "",
  },
  evaporation: {
    snipThreshold: 4000,
    pruneThreshold: 8000,
    summarizeThreshold: 12000,
    protectedHeadLines: 20,
    protectedTailLines: 40,
    budgetTokens: 32000,
    protectedTokens: 4000,
  },
};

const BOUNDS: HarnessConfigSnapshot["evaporationBounds"] = {
  snipThreshold: { min: 1000, max: 16000 },
  pruneThreshold: { min: 2000, max: 32000 },
  summarizeThreshold: { min: 4000, max: 64000 },
  protectedHeadLines: { min: 5, max: 200 },
  protectedTailLines: { min: 10, max: 200 },
  budgetTokens: { min: 8000, max: 128000 },
  protectedTokens: { min: 1000, max: 32000 },
};

function createStatefulHarnessApi(opts: {
  projectTrusted: boolean;
  projectCwd: string | null;
  globalSeal: HarnessSealState;
  projectSeal: HarnessSealState | "skipped";
  slowFirstProjectMs?: number;
  includeProjectHistory?: boolean;
  missingProjectDir?: boolean;
}): HarnessConfigApi & { trust(): void } {
  let version = 1;
  let globalOverride: HarnessOverridePayload = {
    promptFragments: [
      { id: "stat-ci", title: "统计置信区间", content: "所有检验必须汇报 95% CI", enabled: true },
    ],
    evaporation: { budgetTokens: 48000 },
  };
  let projectOverridesByCwd: Record<string, HarnessOverridePayload> = {
    [opts.projectCwd ?? "/lab/lung-gut-axis"]: {
      deliveryStyle: { verbosity: "detailed" },
    },
    "/lab/project-b": {
      promptFragments: [
        { id: "proj-b-rule", title: "Project B Rule", content: "Report Project B metrics", enabled: true },
      ],
      deliveryStyle: { verbosity: "concise" },
    },
  };
  let globalSeal: HarnessSealState = opts.globalSeal;
  let projectSeal: HarnessSealState | "skipped" = opts.projectTrusted ? opts.projectSeal : "skipped";
  let warnings: string[] = ["evaporation.budgetTokens 已按安全上界校准"];
  const historyStore: Array<{
    id: string;
    scope: HarnessScope;
    timestamp: string;
    summary: string;
    override: HarnessOverridePayload;
  }> = [
    {
      id: "hist-001",
      scope: "global",
      timestamp: "2026-12-16 18:00",
      summary: "基线全局配置",
      override: {
        promptFragments: [
          { id: "baseline-rule", title: "基线核查", content: "引用原始文献页码", enabled: true },
        ],
      },
    },
    ...(opts.includeProjectHistory
      ? [
          {
            id: "proj-hist-001",
            scope: "project" as const,
            timestamp: "2026-12-16 19:00",
            summary: "项目基线配置",
            override: { deliveryStyle: { verbosity: "concise" as const } },
          },
        ]
      : []),
  ];

  const computeSnapshot = (cwdOverride?: string | null): HarnessConfigSnapshot => {
    const activeCwd = cwdOverride === undefined ? opts.projectCwd : cwdOverride;
    const projectOverride = (activeCwd ? projectOverridesByCwd[activeCwd] : undefined) ?? {};
    const activeProject = opts.projectTrusted && activeCwd ? projectOverride : {};
    const effective: HarnessEffectiveConfig = {
      promptFragments: [
        ...(globalOverride.promptFragments ?? []),
        ...(activeProject.promptFragments ?? []),
      ],
      domainAliases: {
        ...BUILTIN.domainAliases,
        ...(globalOverride.domainAliases ?? {}),
        ...(activeProject.domainAliases ?? {}),
      },
      deliveryStyle: {
        ...BUILTIN.deliveryStyle,
        ...(globalOverride.deliveryStyle ?? {}),
        ...(activeProject.deliveryStyle ?? {}),
      },
      evaporation: {
        ...BUILTIN.evaporation,
        ...(globalOverride.evaporation ?? {}),
        ...(activeProject.evaporation ?? {}),
      },
    };

    const provenance: HarnessConfigSnapshot["provenance"] = {};
    const diffs: HarnessConfigSnapshot["diffs"] = [];

    if (effective.promptFragments.length > 0) {
      const src = activeProject.promptFragments?.length ? "project" : "global";
      provenance.promptFragments = { source: src };
      diffs.push({ path: "promptFragments", before: [], after: effective.promptFragments });
    }
    if (effective.deliveryStyle.verbosity !== BUILTIN.deliveryStyle.verbosity) {
      const src = activeProject.deliveryStyle?.verbosity ? "project" : "global";
      provenance["deliveryStyle.verbosity"] = { source: src };
      diffs.push({
        path: "deliveryStyle.verbosity",
        before: BUILTIN.deliveryStyle.verbosity,
        after: effective.deliveryStyle.verbosity,
      });
    }
    if (effective.deliveryStyle.language !== BUILTIN.deliveryStyle.language) {
      const src = activeProject.deliveryStyle?.language ? "project" : "global";
      provenance["deliveryStyle.language"] = { source: src };
      diffs.push({
        path: "deliveryStyle.language",
        before: BUILTIN.deliveryStyle.language,
        after: effective.deliveryStyle.language,
      });
    }
    if (effective.deliveryStyle.includeEvidenceSummary !== BUILTIN.deliveryStyle.includeEvidenceSummary) {
      const src = activeProject.deliveryStyle?.includeEvidenceSummary !== undefined ? "project" : "global";
      provenance["deliveryStyle.includeEvidenceSummary"] = { source: src };
      diffs.push({
        path: "deliveryStyle.includeEvidenceSummary",
        before: BUILTIN.deliveryStyle.includeEvidenceSummary,
        after: effective.deliveryStyle.includeEvidenceSummary,
      });
    }
    if (effective.evaporation.budgetTokens !== BUILTIN.evaporation.budgetTokens) {
      const src = activeProject.evaporation?.budgetTokens !== undefined ? "project" : "global";
      provenance["evaporation.budgetTokens"] = { source: src, clamped: true };
      diffs.push({
        path: "evaporation.budgetTokens",
        before: BUILTIN.evaporation.budgetTokens,
        after: effective.evaporation.budgetTokens,
      });
    }
    for (const domain of Object.keys(effective.domainAliases)) {
      const before = BUILTIN.domainAliases[domain] ?? [];
      const after = effective.domainAliases[domain] ?? [];
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        const src = activeProject.domainAliases?.[domain] ? "project" : "global";
        provenance[`domainAliases.${domain}`] = { source: src };
        diffs.push({ path: `domainAliases.${domain}`, before, after });
      }
    }

    return {
      effectiveHash:
        activeCwd === "/lab/project-b"
          ? `sha256-projb-v${version}`
          : `sha256-v${version}ab90ef1234`,
      builtin: BUILTIN,
      globalOverride,
      projectOverride,
      effective,
      provenance,
      diffs,
      projectTrusted: opts.projectTrusted,
      projectCwd: activeCwd,
      sealStatus: { global: globalSeal, project: projectSeal },
      validationWarnings: warnings,
      builtinDomainIds: ["bioinformatics", "statistics", "literature"],
      evaporationBounds: BOUNDS,
      history: historyStore.map(({ id, scope, timestamp, summary }) => ({
        id,
        scope,
        timestamp,
        summary,
      })),
    };
  };

  let getCount = 0;

  return {
    trust: () => {
      opts.projectTrusted = true;
      if (projectSeal === "skipped") projectSeal = "ok";
    },
    get: async (params) => {
      getCount += 1;
      const cwd = params?.projectCwd ?? null;
      if (opts.missingProjectDir && cwd) {
        throw new Error(`ENOENT: no such file or directory, realpath '${cwd}'`);
      }
      if (getCount === 1 && opts.slowFirstProjectMs && cwd !== "/lab/project-b") {
        await new Promise((resolve) => setTimeout(resolve, opts.slowFirstProjectMs));
      }
      return computeSnapshot(cwd);
    },
    save: async (params) => {
      const cwd = params.projectCwd ?? opts.projectCwd ?? "/lab/lung-gut-axis";
      version += 1;
      if (params.scope === "global") {
        globalOverride = params.override;
        globalSeal = "ok";
      } else {
        projectOverridesByCwd[cwd] = params.override;
        projectSeal = "ok";
      }
      warnings = [];
      historyStore.unshift({
        id: `hist-00${version}`,
        scope: params.scope,
        timestamp: `2026-12-17 00:0${version}`,
        summary: params.summary ?? `保存 v${version}`,
        override: params.override,
      });
      return computeSnapshot(params.projectCwd ?? opts.projectCwd);
    },
    reset: async (params) => {
      const cwd = params.projectCwd ?? opts.projectCwd ?? "/lab/lung-gut-axis";
      version += 1;
      const clearSection = (cur: HarnessOverridePayload): HarnessOverridePayload => {
        if (!params.section || params.section === "all") return {};
        const next = { ...cur };
        delete next[params.section];
        return next;
      };
      if (params.scope === "global" || params.scope === "all") {
        globalOverride = clearSection(globalOverride);
        globalSeal = "ok";
      }
      if (params.scope === "project" || params.scope === "all") {
        projectOverridesByCwd[cwd] = clearSection(projectOverridesByCwd[cwd] ?? {});
        if (opts.projectTrusted) projectSeal = "ok";
      }
      return computeSnapshot(params.projectCwd ?? opts.projectCwd);
    },
    rollback: async (params) => {
      const cwd = params.projectCwd ?? opts.projectCwd ?? "/lab/lung-gut-axis";
      if (params.scope === "project" && !opts.projectTrusted) {
        throw new Error("PROJECT_UNTRUSTED");
      }
      version += 1;
      const found = historyStore.find((h) => h.id === params.historyId && h.scope === params.scope);
      if (found) {
        if (params.scope === "global") {
          globalOverride = found.override;
          globalSeal = "ok";
        } else {
          projectOverridesByCwd[cwd] = found.override;
          projectSeal = "ok";
        }
      }
      return computeSnapshot(params.projectCwd ?? opts.projectCwd);
    },
  };
}

export default function HarnessEditorHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    projectTrusted?: boolean;
    projectCwd?: string | null;
    globalSeal?: HarnessSealState;
    projectSeal?: HarnessSealState | "skipped";
    stageWidth?: number;
    initialTab?: SettingsTabId;
    language?: Language;
    slowFirstProjectMs?: number;
    includeProjectHistory?: boolean;
    enableSwitchControls?: boolean;
    missingProjectDir?: boolean;
  };

  setLanguage(params.language ?? "zh");

  const projectTrusted = params.projectTrusted ?? true;
  const initialCwd = params.projectCwd === undefined ? "/lab/lung-gut-axis" : params.projectCwd;
  const activeCwd = signal<string | null>(initialCwd);

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 }) as DroneClientWithHarnessConfig;
  const harnessApi = createStatefulHarnessApi({
    projectTrusted,
    projectCwd: initialCwd,
    globalSeal: params.globalSeal ?? "ok",
    projectSeal: params.projectSeal ?? "ok",
    slowFirstProjectMs: params.slowFirstProjectMs,
    includeProjectHistory: params.includeProjectHistory,
    missingProjectDir: params.missingProjectDir,
  });
  (client as { harnessConfig?: HarnessConfigApi }).harnessConfig = harnessApi;
  // Project list for the inline "trust this project" action: trusting flips the harness layer too.
  let trusted = projectTrusted;
  const project = () => ({ id: "proj-lung", name: "Lung-gut axis", cwd: `${initialCwd ?? ""}/`, trusted, archived: false });
  const ops = client.ops as unknown as Record<string, unknown>;
  ops.listProjects = async () => [project()];
  ops.updateProject = async (_id: string, patch: { trusted?: boolean }) => {
    if (patch.trusted) {
      trusted = true;
      harnessApi.trust();
    }
    return project();
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={Boolean(params.enableSwitchControls)}>
        <View style={{ flexDirection: "row", gap: 8, padding: 8 }}>
          <Button testID="harness-test-switch-project-b" onPress={() => activeCwd.set("/lab/project-b")}>
            Switch Project B
          </Button>
        </View>
      </If>
      <ExtensionsSettingsScreen
        client={client}
        connectionState="connected"
        stageWidth={params.stageWidth ?? 1160}
        activeTab={params.initialTab ?? "harness"}
        activeProjectCwd={activeCwd() ?? undefined}
      />
    </View>
  );
}

mount(() => <HarnessEditorHarness />);
