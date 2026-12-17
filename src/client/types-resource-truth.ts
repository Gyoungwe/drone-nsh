/**
 * Pi resource-truth contract (Item #544 backend round): every field is optional/incremental so an
 * older host that never sends them keeps working.
 */
import type { BuiltinExtensionInfo, IntegrationToggleEntry, LocalExtensionEntry } from "./types";

export type DiscoveredExtensionSourceKind =
  | "drone-bundled"
  | "drone-local"
  | "pi-user"
  | "pi-project"
  | "pi-package"
  | "pi-builtin";

/** One extension Pi would really load for a project (or one it would skip, with the reason). */
export interface DiscoveredExtensionEntry {
  readonly id: string;
  readonly path: string;
  readonly label: string;
  readonly sourceKind: DiscoveredExtensionSourceKind;
  readonly scope: "global" | "project" | "builtin";
  readonly enabled: boolean;
  readonly enabledNative: boolean;
  readonly disabledByDrone: boolean;
  readonly shadowedByBundled?: boolean;
  readonly missing?: boolean;
  readonly toggleable: boolean;
  readonly removable: boolean;
  readonly source?: string;
  readonly version?: string;
}

export interface ExtensionListSnapshot {
  readonly builtin: BuiltinExtensionInfo[];
  readonly local: LocalExtensionEntry[];
  /** Absent on hosts older than the Pi resource-truth round. */
  readonly discovered?: DiscoveredExtensionEntry[];
}

/** Scope metadata a project-aware host adds to MCP / ACP integration rows. */
export interface IntegrationScopeMeta {
  readonly scope?: "global" | "project";
  readonly overriddenByProject?: boolean;
  readonly configPath?: string;
  readonly builtinMcpEnabled?: boolean;
  readonly readOnly?: boolean;
  readonly mode?: "detected-only";
}

export type ScopedIntegrationEntry = IntegrationToggleEntry & IntegrationScopeMeta;

export interface McpStatusSnapshot {
  readonly cwd: string;
  readonly projectTrusted: boolean;
  readonly builtinMcpEnabled: boolean;
  readonly builtinMcpDisabledBy?: "global" | "project";
  readonly thirdPartyMcp: boolean;
  readonly globalConfig: string;
  readonly projectConfig?: string;
  readonly errors: string[];
}

export interface LoadedResourceFile {
  readonly path: string;
  readonly displayPath: string;
  readonly scope: "global" | "project" | "ancestor";
}

export interface SessionLoadedResources {
  readonly sessionId: string;
  readonly cwd: string;
  readonly projectTrusted: boolean;
  readonly contextFiles: readonly LoadedResourceFile[];
  readonly systemPromptSource?: LoadedResourceFile;
  readonly appendSystemPromptSources: readonly LoadedResourceFile[];
  readonly extensionErrors: readonly { readonly path: string; readonly error: string }[];
}

/** True when an error means "this host does not know the method" (old host → degrade quietly). */
export function isMethodMissingError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "METHOD_NOT_FOUND" || code === "UNSUPPORTED_METHOD" || code === "UNKNOWN_METHOD") return true;
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /method not found|unknown method|unsupported method|not implemented/i.test(message);
}

/** Drops trailing `undefined` args so an omitted `cwd` is not sent as `null` to the host. */
export function trimArgs(args: readonly unknown[]): unknown[] {
  const out = [...args];
  while (out.length > 0 && out[out.length - 1] === undefined) out.pop();
  return out;
}
