
export type HubView = "discover" | "installed" | "accounts" | "components";
export type DetailTab = "overview" | "accounts" | "skills" | "mcp" | "permissions" | "ui";
export type Viewer = "citations" | "dataset";
export type Localized = readonly [string, string];
export interface PackCommand { name: string; task: Localized }
export interface PackProviderAccount {
  provider: string;
  domains: string[];
  method: "key" | "oauth" | "email";
  required: boolean;
}
export interface PackSkillItem { id: string; enabled: boolean }
export interface PackMcpServer { id: string; tools: string[]; refreshed: boolean; provider?: string }
export interface PackPermissionRule { id: string; label: Localized; scope: "exclusive" | "shared" | "system" }
export interface PackUiView { id: Viewer; name: string; owner: string }
export interface CitationAuditClaim { id: string; status: Localized; page: number; claim: Localized; quote: Localized }
export interface DatasetCurationRow { field: Localized; unit: Localized; missing: string; status: Localized; page: string }
export interface SciencePackSummary {
  id: string;
  pluginKey?: string;
  requiresAccount?: boolean;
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
  commands: PackCommand[];
  skills: PackSkillItem[];
  providers: PackProviderAccount[];
  servers: PackMcpServer[];
  permissions: PackPermissionRule[];
  views: PackUiView[];
}
export interface Grant { accountId?: string; paused: boolean }
export interface Account { id: string; label: Localized }
export interface PluginHubState {
  packs: SciencePackDetail[];
  accounts: Record<string, Account[]>;
  grants: Record<string, Grant>;
  claims: CitationAuditClaim[];
  rows: DatasetCurationRow[];
}
export type PackAction =
  | { type: "install"; installed: boolean }
  | { type: "switch"; provider: string; accountId?: string }
  | { type: "pause" | "sign"; provider: string }
  | { type: "addAccount"; provider: string; secret?: string; email?: string; label?: string }
  | { type: "skill" | "refresh"; id: string }
  | { type: "revoke"; id?: string };

// A project-scoped adapter publishes sanitized snapshots after each accepted mutation.
// The UI never sees credentials or relies on the ordering of asynchronous responses.
export interface PluginHubDataSource {
  snapshot: () => PluginHubState;
  dispatch: (packId: string, action: PackAction) => void;
  disconnect: (provider: string) => void;
  readonly isRpc?: boolean;
  readonly loading?: () => boolean;
  readonly error?: () => string | null;
  readonly unsupported?: () => boolean;
  readonly disconnected?: () => boolean;
  readonly refresh?: () => Promise<void> | void;
  readonly loadDetail?: (packId: string) => Promise<void> | void;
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
