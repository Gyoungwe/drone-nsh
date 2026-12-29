import type {
  AccountsChangedEvent,
  AccountsConnectInput,
  AccountsConnectResult,
  AccountsDisconnectProviderInput,
  AccountsDisconnectProviderResult,
  AccountsListInput,
  AccountsListResult,
  AccountsMigrationPlanResult,
  AccountsResignInput,
  AccountsResignResult,
  AccountsRevokeInput,
  AccountsRevokeResult,
  AccountsRunMigrationInput,
  AccountsRunMigrationResult,
  AccountsSwitchInput,
  AccountsSwitchResult,
  PluginDetailDto,
  PluginPreviewResult,
  PluginsCatalogInput,
  PluginsCatalogResult,
  PluginsChangedEvent,
  PluginsCheckUpdatesInput,
  PluginsCheckUpdatesResult,
  PluginsClearPermissionsInput,
  PluginsClearPermissionsResult,
  PluginsDiscoverLocalAgResult,
  PluginsExportSidecarDatasetFormat,
  PluginsExportSidecarDatasetInput,
  PluginsExportSidecarDatasetResult,
  PluginsGetDetailInput,
  PluginsInstallInput,
  PluginsInstallResult,
  PluginsListInput,
  PluginsListPermissionsInput,
  PluginsListPermissionsResult,
  PluginsListResult,
  PluginsOpenSidecarInput,
  PluginsPreviewInput,
  PluginsReadSkillDocInput,
  PluginsReadSkillDocResult,
  PluginsRemoveInput,
  PluginsRemoveResult,
  PluginsRevokePermissionInput,
  PluginsRevokePermissionResult,
  PluginsSidecarActionInput,
  PluginsSidecarActionResult,
  PluginsSidecarStatusDto,
  PluginsStopSidecarInput,
  PluginsToggleInput,
  PluginsToggleResult,
  PluginsUpdateInput,
  SidecarStatusChangedEvent,
} from "./protocol.generated";

export interface DronePluginAccountsClient {
  readonly list: (input?: AccountsListInput) => Promise<AccountsListResult>;
  readonly connect: (input: AccountsConnectInput) => Promise<AccountsConnectResult>;
  readonly switch: (input: AccountsSwitchInput) => Promise<AccountsSwitchResult>;
  readonly revoke: (input: AccountsRevokeInput) => Promise<AccountsRevokeResult>;
  readonly resign: (input: AccountsResignInput) => Promise<AccountsResignResult>;
  readonly disconnectProvider: (
    input: AccountsDisconnectProviderInput,
  ) => Promise<AccountsDisconnectProviderResult>;
  readonly migrationPlan: () => Promise<AccountsMigrationPlanResult>;
  readonly runMigration: (input: AccountsRunMigrationInput) => Promise<AccountsRunMigrationResult>;
}

export interface DronePluginsClient {
  readonly catalog: (input?: PluginsCatalogInput) => Promise<PluginsCatalogResult>;
  readonly discoverLocalAntigravity?: () => Promise<PluginsDiscoverLocalAgResult>;
  readonly list: (input?: PluginsListInput) => Promise<PluginsListResult>;
  readonly getDetail: (input: PluginsGetDetailInput) => Promise<PluginDetailDto>;
  readonly preview: (input: PluginsPreviewInput) => Promise<PluginPreviewResult>;
  readonly install: (input: PluginsInstallInput) => Promise<PluginsInstallResult>;
  readonly checkUpdates?: (input?: PluginsCheckUpdatesInput) => Promise<PluginsCheckUpdatesResult>;
  readonly update: (input: PluginsUpdateInput) => Promise<PluginsInstallResult>;
  readonly remove: (input: PluginsRemoveInput) => Promise<PluginsRemoveResult>;
  readonly toggle: (input: PluginsToggleInput) => Promise<PluginsToggleResult>;
  readonly readSkillDoc: (input: PluginsReadSkillDocInput) => Promise<PluginsReadSkillDocResult>;
  readonly accounts: DronePluginAccountsClient;
  readonly listPermissions: (
    input: PluginsListPermissionsInput,
  ) => Promise<PluginsListPermissionsResult>;
  readonly revokePermission: (
    input: PluginsRevokePermissionInput,
  ) => Promise<PluginsRevokePermissionResult>;
  readonly clearPermissions: (
    input: PluginsClearPermissionsInput,
  ) => Promise<PluginsClearPermissionsResult>;
  readonly openSidecar: (input: PluginsOpenSidecarInput) => Promise<PluginsSidecarStatusDto>;
  readonly stopSidecar: (input: PluginsStopSidecarInput) => Promise<{ readonly ok: true }>;
  readonly sidecarStatus: (
    input?: PluginsStopSidecarInput,
  ) => Promise<readonly PluginsSidecarStatusDto[]>;
  readonly sidecarAction: (
    input: PluginsSidecarActionInput,
  ) => Promise<PluginsSidecarActionResult>;
  readonly exportSidecarDataset?: (
    input: PluginsExportSidecarDatasetInput,
  ) => Promise<PluginsExportSidecarDatasetResult>;
}

export type {
  PluginsExportSidecarDatasetFormat,
  PluginsExportSidecarDatasetInput,
  PluginsExportSidecarDatasetResult,
};

export type PluginRpcRequest = <T>(method: string, args: unknown[]) => Promise<T>;

export function createPluginsClient(request: PluginRpcRequest): DronePluginsClient {
  return {
    catalog: (input) => request("plugins.catalog", input !== undefined ? [input] : []),
    discoverLocalAntigravity: () => request("plugins.discoverLocalAntigravity", []),
    list: (input) => request("plugins.list", input !== undefined ? [input] : []),
    getDetail: (input) => request("plugins.getDetail", [input]),
    preview: (input) => request("plugins.preview", [input]),
    install: (input) => request("plugins.install", [input]),
    checkUpdates: (input) => request("plugins.checkUpdates", input !== undefined ? [input] : []),
    update: (input) => request("plugins.update", [input]),
    remove: (input) => request("plugins.remove", [input]),
    toggle: (input) => request("plugins.toggle", [input]),
    readSkillDoc: (input) => request("plugins.readSkillDoc", [input]),
    accounts: {
      list: (input) => request("accounts.list", input !== undefined ? [input] : []),
      connect: (input) => request("accounts.connect", [input]),
      switch: (input) => request("accounts.switch", [input]),
      revoke: (input) => request("accounts.revoke", [input]),
      resign: (input) => request("accounts.resign", [input]),
      disconnectProvider: (input) => request("accounts.disconnectProvider", [input]),
      migrationPlan: () => request("accounts.migrationPlan", []),
      runMigration: (input) => request("accounts.runMigration", [input]),
    },
    listPermissions: (input) => request("plugins.listPermissions", [input]),
    revokePermission: (input) => request("plugins.revokePermission", [input]),
    clearPermissions: (input) => request("plugins.clearPermissions", [input]),
    openSidecar: (input) => request("plugins.openSidecar", [input]),
    stopSidecar: (input) => request("plugins.stopSidecar", [input]),
    sidecarStatus: (input) =>
      request("plugins.sidecarStatus", input !== undefined ? [input] : []),
    sidecarAction: (input) => request("plugins.sidecarAction", [input]),
    exportSidecarDataset: (input) => request("plugins.exportSidecarDataset", [input]),
  };
}

export function isPluginsChangedEvent(event: unknown): event is PluginsChangedEvent {
  return Boolean(
    event &&
      typeof event === "object" &&
      (event as { readonly type?: unknown }).type === "plugins.changed",
  );
}

export function isAccountsChangedEvent(event: unknown): event is AccountsChangedEvent {
  return Boolean(
    event &&
      typeof event === "object" &&
      (event as { readonly type?: unknown }).type === "accounts.changed",
  );
}

export function isSidecarStatusChangedEvent(event: unknown): event is SidecarStatusChangedEvent {
  return Boolean(
    event &&
      typeof event === "object" &&
      (event as { readonly type?: unknown }).type === "sidecar.statusChanged",
  );
}
