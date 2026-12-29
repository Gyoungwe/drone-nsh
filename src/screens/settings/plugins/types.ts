import type { DroneClient } from "../../../client";
import type {
  DomainDriftDiff,
  PluginAccountStatus,
  PluginPreviewResult,
  PluginPromptDto,
  PluginsCheckUpdatesResult,
  PluginsInstallResult,
  PluginSecretDelivery,
  PluginUpdateCheckItemDto,
  PluginViewerKind,
} from "../../../client/protocol.generated";

export type HubView = "discover" | "installed" | "accounts" | "components";
export type DetailTab = "overview" | "accounts" | "skills" | "mcp" | "permissions" | "ui";
export type Viewer = PluginViewerKind;
export type Localized = readonly [string, string];
export interface PackCommand { name: string; task: Localized }
export interface PackProviderAccount {
  provider: string;
  displayName?: Localized;
  domains: string[];
  method: "key" | "oauth" | "email";
  delivery?: PluginSecretDelivery;
  required: boolean;
  tokenFallback?: "pat" | "integration_token";
  keyGuideUrl?: string;
  privacyNote?: string;
}
export interface PackSkillItem {
  id: string;
  name?: string;
  nameEn?: string;
  description?: string;
  descriptionEn?: string;
  summary?: string;
  summaryEn?: string;
  enabled: boolean;
  hasScripts?: boolean;
  readableDoc?: boolean;
}
export interface PackMcpServer {
  id: string;
  tools: string[];
  refreshed: boolean;
  provider?: string;
  transport?: "stdio" | "streamable-http" | "https";
  exposure?: "deferred" | "codemode";
  state?: "idle" | "running" | "error";
  error?: string;
}
export interface PackPermissionRule { id: string; label: Localized; scope: "exclusive" | "shared" | "system" }
export interface PackUiView { id: Viewer; name: string; owner: string }
export interface SciencePackSummary {
  id: string;
  pluginKey?: string;
  scope?: "global" | "project";
  requiresAccount?: boolean;
  accountStatus?: PluginAccountStatus;
  skillCount?: number;
  mcpCount?: number;
  viewCount?: number;
  sourceLabel?: string;
  icon: number;
  name: Localized;
  category: Localized;
  description: Localized;
  sources: string;
  version: string;
  license: string;
  installed: boolean;
  recent: boolean;
}
export interface SciencePackDetail extends SciencePackSummary {
  prompts: Localized[];
  promptItems?: PluginPromptDto[];
  commands: PackCommand[];
  skills: PackSkillItem[];
  providers: PackProviderAccount[];
  servers: PackMcpServer[];
  permissions: PackPermissionRule[];
  views: PackUiView[];
}
export interface Grant {
  accountId?: string;
  scope?: "global" | "project";
  projectCwd?: string | null;
  paused: boolean;
  driftDiff?: DomainDriftDiff | null;
}
export interface Account { id: string; label: Localized }
export interface PluginHubState {
  packs: SciencePackDetail[];
  accounts: Record<string, Account[]>;
  grants: Record<string, Grant>;
}
export type PackAction =
  | { type: "install"; installed: boolean }
  | { type: "switch"; provider: string; accountId?: string; scope?: "global" | "project"; upgradeFeedback?: boolean }
  | { type: "sign"; provider: string }
  | { type: "addAccount"; provider: string; secret?: string; email?: string; label?: string; scope?: "global" | "project" }
  | { type: "skill" | "refresh"; id: string }
  | { type: "revoke"; id?: string };

export interface ConnectAccountInput {
  readonly provider: string;
  readonly method: "key" | "oauth" | "email";
  readonly secret?: string;
  readonly email?: string;
  readonly label?: string;
  readonly scope?: "global" | "project";
}

export interface ConnectAccountOutcome {
  readonly ok: boolean;
  readonly authorizationUrl?: string;
  readonly error?: string;
}

export interface PluginUpdatePreviewData {
  readonly preview: PluginPreviewResult;
  readonly currentCommit: string | null;
  readonly targetCommit: string | null;
  readonly commitMessage?: string;
}

// A project-scoped adapter publishes sanitized snapshots after each accepted mutation.
// The UI never sees credentials or relies on the ordering of asynchronous responses.
export interface PluginHubDataSource {
  snapshot: () => PluginHubState;
  dispatch: (packId: string, action: PackAction) => void;
  disconnect: (provider: string) => void;
  readonly isRpc?: boolean;
  readonly client?: DroneClient;
  readonly activeProjectCwd?: () => string | undefined;
  readonly loading?: () => boolean;
  readonly error?: () => string | null;
  readonly errorTitle?: () => string | null;
  readonly isBusy?: (key: string) => boolean;
  readonly unsupported?: () => boolean;
  readonly disconnected?: () => boolean;
  readonly updates?: () => Readonly<Record<string, PluginUpdateCheckItemDto>>;
  readonly checkingUpdates?: () => boolean;
  readonly checkUpdates?: (force?: boolean) => Promise<PluginsCheckUpdatesResult | null>;
  readonly previewUpdate?: (packId: string) => Promise<PluginUpdatePreviewData | null>;
  readonly applyUpdate?: (packId: string, previewDigest: string, targetCommit?: string) => Promise<PluginsInstallResult | null>;
  readonly refresh?: () => Promise<void> | void;
  readonly loadDetail?: (packId: string) => Promise<void> | void;
  readonly connectAccount?: (packId: string, input: ConnectAccountInput) => Promise<ConnectAccountOutcome>;
  readonly previewImport?: (input: {
    readonly source: string;
    readonly subPackage?: string;
    readonly scope?: "global" | "project";
  }) => Promise<PluginPreviewResult>;
  readonly installImport?: (input: {
    readonly source: string;
    readonly subPackage?: string;
    readonly previewDigest: string;
    readonly scope?: "global" | "project";
  }) => Promise<{
    readonly installId: string;
    readonly pluginKey: string;
    readonly reloaded?: boolean;
    readonly pendingReload?: boolean;
    readonly reloadError?: string;
  }>;
  readonly pickLocalDirectory?: () => Promise<string | null>;
  readonly readSkillDoc?: (packId: string, skillId: string) => Promise<string | null>;
  readonly openSidecar?: (packId: string, viewId: Viewer, sessionId?: string) => Promise<{
    readonly instanceId: string;
    readonly pluginKey: string;
    readonly viewId: string;
    readonly panelKey: string;
    readonly state: string;
    readonly url?: string;
    readonly error?: string;
  } | null>;
  readonly stopSidecar?: (input: { readonly instanceId?: string; readonly pluginKey?: string; readonly viewId?: Viewer }) => Promise<void>;
  readonly dispose?: () => void;
}
