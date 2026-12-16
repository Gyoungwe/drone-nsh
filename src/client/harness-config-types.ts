export type HarnessScope = "global" | "project";
export type HarnessLayerSource = HarnessScope | "builtin";
export type HarnessSealState = "ok" | "missing" | "tampered";
export type HarnessEvaporationKey =
  | "snipThreshold"
  | "pruneThreshold"
  | "summarizeThreshold"
  | "protectedHeadLines"
  | "protectedTailLines"
  | "budgetTokens"
  | "protectedTokens";

export interface HarnessPromptFragment {
  id: string;
  title: string;
  content: string;
  enabled: boolean;
}

export interface HarnessDeliveryStyle {
  verbosity?: "concise" | "balanced" | "detailed";
  language?: "auto" | "zh" | "en";
  includeEvidenceSummary?: boolean;
  customNote?: string;
}

export type HarnessEvaporationOverride = Partial<Record<HarnessEvaporationKey, number>>;

export interface HarnessEffectiveConfig {
  promptFragments: HarnessPromptFragment[];
  domainAliases: Record<string, string[]>;
  deliveryStyle: {
    verbosity: "concise" | "balanced" | "detailed";
    language: "auto" | "zh" | "en";
    includeEvidenceSummary: boolean;
    customNote: string;
  };
  evaporation: Record<HarnessEvaporationKey, number>;
}

export interface HarnessOverridePayload {
  promptFragments?: HarnessPromptFragment[];
  domainAliases?: Record<string, string[]>;
  deliveryStyle?: HarnessDeliveryStyle;
  evaporation?: HarnessEvaporationOverride;
}

export interface HarnessFieldProvenance {
  source: HarnessLayerSource;
  clamped?: boolean;
}

export interface HarnessDiffEntry {
  path: string;
  before: unknown;
  after: unknown;
}

export interface HarnessHistoryEntry {
  id: string;
  scope: HarnessScope;
  timestamp: string;
  summary: string;
}

export interface HarnessConfigSnapshot {
  effectiveHash: string;
  builtin: HarnessEffectiveConfig;
  globalOverride: HarnessOverridePayload;
  projectOverride: HarnessOverridePayload;
  effective: HarnessEffectiveConfig;
  provenance: Record<string, HarnessFieldProvenance>;
  diffs: HarnessDiffEntry[];
  projectTrusted: boolean;
  projectCwd: string | null;
  sealStatus: {
    global: HarnessSealState;
    project: HarnessSealState | "skipped";
  };
  validationWarnings: string[];
  builtinDomainIds: string[];
  evaporationBounds: Record<HarnessEvaporationKey, { min: number; max: number }>;
  history: HarnessHistoryEntry[];
}

export interface HarnessProjectParams {
  projectCwd?: string;
}

export interface HarnessSaveInput extends HarnessProjectParams {
  scope: HarnessScope;
  override: HarnessOverridePayload;
  summary?: string;
}

export interface HarnessResetInput extends HarnessProjectParams {
  scope: HarnessScope | "all";
  section?: keyof HarnessEffectiveConfig | "all";
}

export interface HarnessRollbackInput extends HarnessProjectParams {
  scope: HarnessScope;
  historyId: string;
}

export interface HarnessConfigApi {
  get(params?: HarnessProjectParams): Promise<HarnessConfigSnapshot>;
  save(params: HarnessSaveInput): Promise<HarnessConfigSnapshot>;
  reset(params: HarnessResetInput): Promise<HarnessConfigSnapshot>;
  rollback(params: HarnessRollbackInput): Promise<HarnessConfigSnapshot>;
}
