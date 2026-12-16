import { host, mount, View } from "nsh";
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
}): HarnessConfigApi {
  let version = 1;
  let globalOverride: HarnessOverridePayload = {
    promptFragments: [
      { id: "stat-ci", title: "统计置信区间", content: "所有检验必须汇报 95% CI", enabled: true },
    ],
    evaporation: { budgetTokens: 48000 },
  };
  let projectOverride: HarnessOverridePayload = {
    deliveryStyle: { verbosity: "detailed" },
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
  ];

  const computeSnapshot = (): HarnessConfigSnapshot => {
    const activeProject = opts.projectTrusted && opts.projectCwd ? projectOverride : {};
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
      effectiveHash: `sha256-v${version}ab90ef1234`,
      builtin: BUILTIN,
      globalOverride,
      projectOverride,
      effective,
      provenance,
      diffs,
      projectTrusted: opts.projectTrusted,
      projectCwd: opts.projectCwd,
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

  return {
    get: async () => computeSnapshot(),
    save: async (params) => {
      version += 1;
      if (params.scope === "global") {
        globalOverride = params.override;
        globalSeal = "ok";
      } else {
        projectOverride = params.override;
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
      return computeSnapshot();
    },
    reset: async (params) => {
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
        projectOverride = clearSection(projectOverride);
        if (opts.projectTrusted) projectSeal = "ok";
      }
      return computeSnapshot();
    },
    rollback: async (params) => {
      version += 1;
      const found = historyStore.find((h) => h.id === params.historyId);
      if (found) {
        if (params.scope === "global") {
          globalOverride = found.override;
          globalSeal = "ok";
        } else {
          projectOverride = found.override;
          projectSeal = "ok";
        }
      }
      return computeSnapshot();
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
  };

  setLanguage(params.language ?? "zh");

  const projectTrusted = params.projectTrusted ?? true;
  const projectCwd = params.projectCwd === undefined ? "/lab/lung-gut-axis" : params.projectCwd;

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 }) as DroneClientWithHarnessConfig;
  (client as { harnessConfig?: HarnessConfigApi }).harnessConfig = createStatefulHarnessApi({
    projectTrusted,
    projectCwd,
    globalSeal: params.globalSeal ?? "ok",
    projectSeal: params.projectSeal ?? "ok",
  });

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <ExtensionsSettingsScreen
        client={client}
        connectionState="connected"
        stageWidth={params.stageWidth ?? 1160}
        activeTab={params.initialTab ?? "harness"}
        activeProjectCwd={projectCwd ?? undefined}
      />
    </View>
  );
}

mount(() => <HarnessEditorHarness />);
