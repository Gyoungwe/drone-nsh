import type {
  AddComputeHostInput,
  ComputeHost,
  ComputeHostAuthType,
  ComputeHostExtended,
  DiscoveredSshHost,
  DiscoveredSshKey,
  UpdateComputeHostPatch,
} from "../../client";
import type { SelectOption } from "../../primitives";

export const CUSTOM_IDENTITY_VALUE = "__custom__";

const HOST_ALIAS_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export function isValidHostAlias(raw: string | undefined): boolean {
  const s = (raw ?? "").trim();
  return Boolean(s && s !== "." && s !== ".." && !s.startsWith("-") && s.toLowerCase() !== "local" && HOST_ALIAS_RE.test(s));
}

function hasControlOrSpace(raw: string): boolean {
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f) return true;
  }
  return false;
}

function sanitizeHostAlias(candidate: string): string {
  const cleaned = candidate.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 64);
  return isValidHostAlias(cleaned) ? cleaned : "compute-host";
}

export interface ComputeHostFormDraft {
  readonly alias: string;
  readonly label: string;
  readonly hostname: string;
  readonly port: string;
  readonly username: string;
  readonly authType: ComputeHostAuthType;
  readonly identitySelect: string;
  readonly customIdentityFile: string;
  readonly password: string;
  readonly clearPassword: boolean;
  readonly passphrase: string;
  readonly clearPassphrase: boolean;
  readonly defaultRemoteDir: string;
  readonly scheduler: "slurm" | "ssh";
}

export interface ParsedAddressParts {
  readonly username: string;
  readonly hostname: string;
  readonly port: string;
}

export function parseAddressParts(rawAddress: string): ParsedAddressParts {
  const trimmed = rawAddress.trim();
  if (!trimmed) return { username: "", hostname: "", port: "22" };
  let rest = trimmed;
  let username = "";
  const atIdx = rest.indexOf("@");
  if (atIdx > 0) {
    username = rest.slice(0, atIdx).trim();
    rest = rest.slice(atIdx + 1).trim();
  }
  let hostname = rest;
  let port = "22";
  const colonIdx = rest.lastIndexOf(":");
  if (colonIdx > 0 && !rest.includes("]")) {
    const maybePort = rest.slice(colonIdx + 1).trim();
    if (/^\d+$/.test(maybePort)) {
      hostname = rest.slice(0, colonIdx).trim();
      port = maybePort;
    }
  }
  return { username, hostname, port };
}

export function createEmptyHostDraft(
  defaultScheduler: "slurm" | "ssh" = "slurm",
): ComputeHostFormDraft {
  return {
    alias: "",
    label: "",
    hostname: "",
    port: "22",
    username: "",
    authType: "key",
    identitySelect: "",
    customIdentityFile: "",
    password: "",
    clearPassword: false,
    passphrase: "",
    clearPassphrase: false,
    defaultRemoteDir: "",
    scheduler: defaultScheduler,
  };
}

export function createEditHostDraft(
  host: ComputeHostExtended,
  discoveredKeys: readonly DiscoveredSshKey[] = [],
): ComputeHostFormDraft {
  const parsed = parseAddressParts(host.address ?? "");
  const hostname = host.hostname?.trim() || parsed.hostname || host.address.trim();
  const username = host.username?.trim() || parsed.username;
  const port = host.port !== undefined ? String(host.port) : parsed.port;
  const authType: ComputeHostAuthType =
    host.authType ??
    (host.passwordSet ? "password" : host.identityFile ? "key" : "ssh-config");
  const existingKey = host.identityFile?.trim() ?? "";
  const matchesDiscovered = existingKey !== "" && discoveredKeys.some((k) => k.path === existingKey);
  const rawAlias = host.alias?.trim() || (isValidHostAlias(host.address) ? host.address.trim() : "");
  return {
    alias: rawAlias,
    label: host.label ?? "",
    hostname,
    port,
    username,
    authType,
    identitySelect: existingKey ? (matchesDiscovered ? existingKey : CUSTOM_IDENTITY_VALUE) : "",
    customIdentityFile: existingKey && !matchesDiscovered ? existingKey : "",
    // Never echo secrets back into edit form inputs.
    password: "",
    clearPassword: false,
    passphrase: "",
    clearPassphrase: false,
    defaultRemoteDir: host.defaultRemoteDir?.trim() ?? "",
    scheduler: host.scheduler,
  };
}

export function filterDiscoverableSshHosts(
  discovered: readonly DiscoveredSshHost[],
  existingHosts: readonly ComputeHost[],
): DiscoveredSshHost[] {
  const taken = new Set<string>();
  for (const host of existingHosts) {
    const ext = host as ComputeHostExtended;
    if (ext.alias?.trim()) taken.add(ext.alias.trim().toLowerCase());
    if (host.address?.trim()) taken.add(host.address.trim().toLowerCase());
    if (host.label?.trim()) taken.add(host.label.trim().toLowerCase());
  }
  return discovered.filter((item) => {
    const aliasKey = item.alias.trim().toLowerCase();
    return aliasKey !== "" && !taken.has(aliasKey);
  });
}

export function applyDiscoveredSshHost(
  draft: ComputeHostFormDraft,
  sshHost: DiscoveredSshHost,
  discoveredKeys: readonly DiscoveredSshKey[] = [],
): ComputeHostFormDraft {
  const firstKey = sshHost.identityFiles[0]?.trim() ?? "";
  const matchesDiscovered = firstKey !== "" && discoveredKeys.some((k) => k.path === firstKey);
  return {
    ...draft,
    alias: sshHost.alias.trim(),
    label: sshHost.alias.trim(),
    hostname: (sshHost.hostname?.trim() || sshHost.alias.trim()),
    port: String(sshHost.port ?? 22),
    username: sshHost.user?.trim() ?? "",
    authType: "ssh-config",
    identitySelect: firstKey ? (matchesDiscovered ? firstKey : CUSTOM_IDENTITY_VALUE) : draft.identitySelect,
    customIdentityFile: firstKey && !matchesDiscovered ? firstKey : "",
  };
}

export function buildIdentityKeyOptions(
  keys: readonly DiscoveredSshKey[],
  zh: boolean,
): SelectOption[] {
  const items: SelectOption[] = keys.map((k) => ({
    value: k.path,
    label: k.hasPublicKey
      ? `${k.name} (${zh ? "含公钥" : "with .pub"})`
      : k.name,
  }));
  items.push({
    value: CUSTOM_IDENTITY_VALUE,
    label: zh ? "自定义路径…" : "Custom path…",
  });
  return items;
}

export function resolveIdentityFile(draft: ComputeHostFormDraft): string | undefined {
  if (draft.authType === "password") return undefined;
  const chosen =
    draft.identitySelect === CUSTOM_IDENTITY_VALUE
      ? draft.customIdentityFile.trim()
      : draft.identitySelect.trim();
  return chosen || undefined;
}

export function parsePortNumber(rawPort: string): number | null {
  const trimmed = rawPort.trim();
  if (!trimmed) return 22;
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1 || num > 65535) return null;
  return num;
}

export function isHostDraftSubmittable(draft: ComputeHostFormDraft): boolean {
  const host = draft.hostname.trim();
  const user = draft.username.trim();
  return Boolean(
    draft.label.trim() &&
      host &&
      host.toLowerCase() !== "local" &&
      !host.startsWith("-") &&
      !hasControlOrSpace(host) &&
      (!user || (!user.startsWith("-") && !user.includes("@") && !hasControlOrSpace(user))) &&
      parsePortNumber(draft.port) !== null,
  );
}

function deriveAddress(draft: ComputeHostFormDraft, fallbackAlias?: string): string {
  if (isValidHostAlias(draft.alias)) return draft.alias.trim();
  if (isValidHostAlias(fallbackAlias)) return fallbackAlias!.trim();
  if (isValidHostAlias(draft.hostname)) return draft.hostname.trim();
  return sanitizeHostAlias(draft.hostname || draft.label);
}

export function buildAddHostInput(draft: ComputeHostFormDraft): AddComputeHostInput {
  const port = parsePortNumber(draft.port) ?? 22;
  const hostname = draft.hostname.trim();
  const username = draft.username.trim() || undefined;
  const alias = isValidHostAlias(draft.alias) ? draft.alias.trim() : undefined;
  const identityFile = resolveIdentityFile(draft);
  const defaultRemoteDir = draft.defaultRemoteDir.trim() || undefined;
  const password = draft.authType === "password" && draft.password ? draft.password : undefined;
  const passphrase = draft.authType === "key" && draft.passphrase ? draft.passphrase : undefined;

  return {
    ...(alias ? { alias } : {}),
    label: draft.label.trim(),
    address: deriveAddress(draft),
    hostname,
    port,
    ...(username ? { username } : {}),
    authType: draft.authType,
    ...(identityFile ? { identityFile } : {}),
    ...(password ? { password } : {}),
    ...(passphrase ? { passphrase } : {}),
    ...(defaultRemoteDir ? { defaultRemoteDir } : {}),
    scheduler: draft.scheduler,
  };
}

export function buildUpdateHostPatch(
  draft: ComputeHostFormDraft,
  originalHost: ComputeHostExtended,
): UpdateComputeHostPatch {
  const port = parsePortNumber(draft.port) ?? 22;
  const hostname = draft.hostname.trim();
  const username = draft.username.trim() || undefined;
  const preservedAlias =
    (isValidHostAlias(originalHost.alias) ? originalHost.alias!.trim() : undefined) ??
    (isValidHostAlias(originalHost.address) ? originalHost.address.trim() : undefined) ??
    (isValidHostAlias(originalHost.id) ? originalHost.id.trim() : undefined);
  const address = deriveAddress(draft, preservedAlias);
  const identityFile = resolveIdentityFile(draft);
  const defaultRemoteDir = draft.defaultRemoteDir.trim() || undefined;

  const patch: Record<string, unknown> = {
    label: draft.label.trim(),
    address,
    hostname,
    port,
    authType: draft.authType,
    scheduler: draft.scheduler,
  };
  if (isValidHostAlias(draft.alias)) patch.alias = draft.alias.trim();
  if (username) patch.username = username;
  if (identityFile) patch.identityFile = identityFile;
  if (defaultRemoteDir) patch.defaultRemoteDir = defaultRemoteDir;

  if (draft.authType === "password") {
    if (draft.password.length > 0) {
      patch.password = draft.password;
    } else if (draft.clearPassword && originalHost.passwordSet) {
      patch.clearPassword = true;
    }
  }
  if (draft.authType === "key") {
    if (draft.passphrase.length > 0) {
      patch.passphrase = draft.passphrase;
    } else if (draft.clearPassphrase && originalHost.passphraseSet) {
      patch.clearPassphrase = true;
    }
  }
  return patch as UpdateComputeHostPatch;
}

export function formatHostCompactMeta(
  host: ComputeHostExtended,
  zh: boolean,
): string {
  const parts: string[] = [];
  const hostname = host.hostname?.trim();
  const username = host.username?.trim();
  const port = host.port;
  if (hostname) {
    const userPrefix = username ? `${username}@` : "";
    const portSuffix = port && port !== 22 ? `:${port}` : "";
    parts.push(`${userPrefix}${hostname}${portSuffix}`);
  } else if (host.address?.trim()) {
    parts.push(host.address.trim());
  }

  if (host.authType === "key") {
    parts.push(zh ? "SSH 密钥" : "SSH Key");
  } else if (host.authType === "password") {
    parts.push(
      host.passwordSet
        ? (zh ? "密码（已保存）" : "Password (saved)")
        : (zh ? "密码" : "Password"),
    );
  } else if (host.authType === "ssh-config") {
    parts.push(zh ? "本机 SSH 配置" : "SSH Config");
  }

  if (host.defaultRemoteDir?.trim()) {
    parts.push(host.defaultRemoteDir.trim());
  }
  return parts.join(" · ");
}
