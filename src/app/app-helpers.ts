import type { Signal } from "nsh";
import type {
  AccountQuotaSnapshot,
  BotSquadronMember,
  ComputeHost,
  ComputeJob,
  ConnectionState,
  ContextUsageSnapshot,
  DroneClient,
  DroneClientConfig,
  FastBrainStatus,
  KnowledgeProposal,
  MemoryItem,
  MemoryProposal,
  ModelInfo,
  PermissionRequest,
  ProjectSpace,
  ProviderAuthInfo,
  SessionSummary,
  SessionTodoItem,
  SkillCatalogEntry,
  WorkspaceEntry,
} from "../client";
import { modelRef } from "../client/model-options";
import type { SquadronTabId } from "../screens/ops";
import type { SettingsTabId } from "../screens/settings";
import type { ArtifactPreviewInfo, InspectorTabId, InspectorTodoItem, ShellRoute } from "../screens/shell";
import type { InsectId } from "../theme";

export type BackendIssue = "missing" | "timeout" | "stopped" | "startup";

export function classifyFailure(reason: string, wasReady: boolean): BackendIssue {
  if (/not found|missing or invalid|outside installation|no such file/i.test(reason)) return "missing";
  if (/timeout|timed out/i.test(reason)) return "timeout";
  return wasReady ? "stopped" : "startup";
}

export interface ArtifactPreviewState extends ArtifactPreviewInfo {
  readonly path: string;
  readonly sessionId?: string | null;
  readonly content?: string;
  readonly dataUrl?: string;
  readonly readOnly?: boolean;
  readonly onPullToLocal?: () => Promise<void> | void;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly webviewUrl?: string | null;
  readonly webviewKind?: "pdf" | "html" | "mermaid";
}

export type CustomInspectorState =
  | {
      readonly kind: "bot-doc";
      readonly bot: BotSquadronMember;
      readonly docKind: "soul" | "memory";
      readonly requestSeq?: number;
    }
  | {
      readonly kind: "job-log";
      readonly result?: boolean;
      readonly job: ComputeJob;
      readonly logText: string;
    }
  | {
      readonly kind: "skill";
      readonly skill: SkillCatalogEntry;
    }
  | {
      /** Capability governance proposals opened from Settings → Usage. */
      readonly kind: "governance";
      readonly onChanged?: () => void;
    };

export function fileExtensionKind(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx < 0 || idx === name.length - 1) return "FILE";
  return name.slice(idx + 1).toUpperCase();
}

export function pickEnabledModelId(models: readonly ModelInfo[], preferred: string): string {
  const enabled = models.filter((m) => m.enabled === true);
  const match =
    enabled.find((m) => modelRef(m) === preferred) ??
    enabled.find((m) => m.id === preferred) ??
    enabled[0];
  return match ? modelRef(match) : "";
}

const GENERIC_ACCOUNT_NAMES = new Set([
  "antigravity",
  "google-antigravity",
  "google",
  "google gemini",
  "anthropic",
  "claude",
  "openai",
  "codex",
  "openai-codex",
  "copilot",
  "github-copilot",
  "oauth",
  "api key",
  "api-key",
  "unknown",
  "-",
  "—",
]);

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

export function isGenericAccountName(name: string | null | undefined): boolean {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (GENERIC_ACCOUNT_NAMES.has(lower)) return true;
  if (/\boauth\b/i.test(lower) && !EMAIL_PATTERN.test(trimmed)) return true;
  return false;
}

export function extractAccountFromHint(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const emailMatch = trimmed.match(EMAIL_PATTERN);
  if (emailMatch) return emailMatch[0];
  const parts = trimmed
    .split(/[·|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    if (isGenericAccountName(part)) continue;
    if (/^sk[-_•*]/i.test(part)) continue;
    if (/^(pro|plus|team|enterprise)\b/i.test(part)) continue;
    return part;
  }
  return "";
}

export function extractLoggedInAccountLabel(providers: readonly ProviderAuthInfo[]): string {
  const oauthConnected = providers.filter((p) => p.connected && p.authKind !== "api-key");
  let fallback = "";
  for (const provider of oauthConnected) {
    const candidates = [provider.accountHint, provider.authLabel];
    for (const candidate of candidates) {
      const extracted = extractAccountFromHint(candidate);
      if (!extracted) continue;
      if (EMAIL_PATTERN.test(extracted)) return extracted;
      if (!fallback) fallback = extracted;
    }
  }
  return fallback;
}

export function resolveAccountDisplayName(
  quota: AccountQuotaSnapshot | null,
  fallbackLabel: string,
): string {
  const quotaName = (quota?.accountName ?? "").trim();
  if (quotaName && !isGenericAccountName(quotaName)) {
    const emailMatch = quotaName.match(EMAIL_PATTERN);
    return emailMatch ? emailMatch[0] : quotaName;
  }
  if (quota?.providers?.length) {
    let providerFallback = "";
    for (const item of quota.providers) {
      const name = (item.accountName ?? "").trim();
      if (!name || isGenericAccountName(name)) continue;
      const emailMatch = name.match(EMAIL_PATTERN);
      if (emailMatch) return emailMatch[0];
      if (!providerFallback) providerFallback = name;
    }
    if (providerFallback) return providerFallback;
  }
  if (fallbackLabel.trim()) return fallbackLabel.trim();
  return quotaName;
}

export function defaultInspectorOpenForRoute(route: ShellRoute): boolean {
  return route === "conversation" || route === "projects" || route === "knowledge";
}

export function mapSessionTodos(
  items: readonly SessionTodoItem[] | undefined,
): readonly InspectorTodoItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return items.map((item, idx) => ({
    id: `todo-${idx}`,
    label: item.content,
    done: item.status === "completed",
    status: item.status,
  }));
}

export function sameMemoryKey(
  a: Pick<MemoryItem, "scope" | "projectCwd" | "id">,
  b: Pick<MemoryItem, "scope" | "projectCwd" | "id">,
): boolean {
  return a.id === b.id && a.scope === b.scope && (a.projectCwd ?? "") === (b.projectCwd ?? "");
}

export interface DroneAppState {
  readonly defaultConfig: DroneClientConfig;
  readonly client: Signal<DroneClient>;
  readonly backendIssue: Signal<BackendIssue | null>;
  readonly connectionState: Signal<ConnectionState>;
  readonly trustRequests: Signal<PermissionRequest[]>;
  readonly route: Signal<ShellRoute>;
  readonly sessions: Signal<SessionSummary[]>;
  readonly projects: Signal<ProjectSpace[]>;
  readonly hosts: Signal<ComputeHost[]>;
  readonly jobs: Signal<ComputeJob[]>;
  readonly activeSessionId: Signal<string | null>;
  readonly focusedSessionId?: Signal<string | null>;
  readonly activeBot: Signal<InsectId>;
  readonly activeCwd: Signal<string>;
  readonly defaultCwd: Signal<string>;
  readonly displayCwd: (path: string) => string;
  readonly activeProject: () => ProjectSpace | null;
  readonly models: Signal<ModelInfo[]>;
  readonly selectedModelId: Signal<string>;
  readonly workspaceFiles: Signal<WorkspaceEntry[]>;
  readonly contextUsage: Signal<ContextUsageSnapshot>;
  readonly stageSummary: Signal<string | undefined>;
  readonly todos: Signal<readonly InspectorTodoItem[]>;
  readonly submittingHome: Signal<boolean>;
  readonly memoryItems: Signal<MemoryItem[]>;
  readonly memoryProposals: Signal<MemoryProposal[]>;
  readonly knowledgeProposals: Signal<KnowledgeProposal[]>;
  readonly proposalError: Signal<string | null>;
  readonly knowledgeDiffText: Signal<string | null>;
  readonly fastBrainEnabled: Signal<boolean>;
  readonly needsJevKey: Signal<boolean>;
  readonly fastBrainLatencyMs: Signal<number>;
  readonly accountQuota: Signal<AccountQuotaSnapshot | null>;
  readonly loggedInAccountLabel: Signal<string>;
  readonly sidebarOpen: Signal<boolean>;
  readonly inspectorOpen: Signal<boolean>;
  readonly inspectorTab: Signal<InspectorTabId>;
  readonly previewArtifact: Signal<ArtifactPreviewState | null>;
  readonly customInspector: Signal<CustomInspectorState | null>;
  readonly squadronTab: Signal<SquadronTabId>;
  readonly settingsTab: Signal<SettingsTabId>;
  readonly memoryRevision: Signal<number>;
  readonly knowledgeRevision: Signal<number>;
  readonly knowledgeFocusPath: Signal<string | null>;
  readonly squadronRevision: Signal<number>;
  readonly commandOpen: Signal<boolean>;
  readonly getAssistanceRevision: () => number;
  readonly updateAssistance: (state: FastBrainStatus) => void;
  readonly canLeaveNote: () => boolean;
  readonly botDocClosingBlocked: () => boolean;
  readonly leavingBlocked: () => boolean;
}
