import type {
  LocalLayaInstallProgress as ProtocolLocalLayaInstallProgress,
  LocalLayaRuntimeState,
  LocalLayaStatusView as ProtocolLocalLayaStatusView,
} from "./protocol.generated";

export type {
  OpsDeleteJobInput,
  OpsDeleteJobResult,
  OpsClearFinishedJobsResult,
  SkillRepoUpdateCheckItem,
  SkillRepoUpdateCheckResult,
  SkillRepoUpdateInput,
  SkillRepoUpdateResult,
  SkillTranslateInput,
  McpToolInfo,
  McpServerRefreshResult,
  LocalLayaUpdateCheckResult,
} from "./protocol.generated";

export type LocalLayaInstallState =
  | LocalLayaRuntimeState
  | "not_installed"
  | "downloading"
  | "ready";

export interface LocalLayaInstallProgress
  extends Partial<Omit<ProtocolLocalLayaInstallProgress, "stage">> {
  readonly stage?: string;
}

export interface LocalLayaStatusView
  extends Omit<
    ProtocolLocalLayaStatusView,
    "state" | "runtimeReady" | "platformSupported" | "modelId" | "modelSource" | "modelDir" | "diskBytes" | "progress"
  > {
  readonly state: LocalLayaInstallState;
  readonly runtimeReady?: boolean;
  readonly platformSupported?: boolean;
  readonly modelId?: string | null;
  readonly modelSource?: string | null;
  readonly modelDir?: string | null;
  readonly diskBytes?: number;
  readonly dir?: string;
  readonly repoId?: string;
  readonly fileName?: string;
  readonly percent?: number;
  readonly downloadedBytes?: number;
  readonly totalBytes?: number;
  readonly progress?: LocalLayaInstallProgress;
}

export interface AddMcpServerInput {
  readonly name: string;
  readonly transport: "https" | "stdio";
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export interface UpdateMcpServerPatch {
  readonly transport?: "https" | "stdio";
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly enabled?: boolean;
  readonly exposure?: "codemode" | "deferred" | "hidden" | "direct";
}
