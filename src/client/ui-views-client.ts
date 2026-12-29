import type {
  UiCustomizationUpdatedEvent,
  UiViewApplyImportParams,
  UiViewDeleteParams,
  UiViewExportParams,
  UiViewExportResult,
  UiViewGetParams,
  UiViewGetResult,
  UiViewImportPreviewResult,
  UiViewPreviewImportParams,
  UiViewRollbackParams,
  UiViewSaveParams,
  UiViewsListParams,
  UiViewsListResult,
} from "./protocol.generated";
import type { DroneClient, DroneEvent } from "./types";

export interface UiViewsClient {
  list(params?: UiViewsListParams): Promise<UiViewsListResult>;
  get(params: UiViewGetParams): Promise<UiViewGetResult>;
  save(params: UiViewSaveParams): Promise<UiViewsListResult>;
  delete(params: UiViewDeleteParams): Promise<UiViewsListResult>;
  rollback(params: UiViewRollbackParams): Promise<UiViewsListResult>;
  exportBundle(params: UiViewExportParams): Promise<UiViewExportResult>;
  previewImport(params: UiViewPreviewImportParams): Promise<UiViewImportPreviewResult>;
  applyImport(params: UiViewApplyImportParams): Promise<UiViewsListResult>;
}

export interface DroneClientWithUiViews extends DroneClient {
  readonly uiViews?: UiViewsClient;
}

export function createUiViewsRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): UiViewsClient {
  return {
    list: (params: UiViewsListParams = {}) => invoke<UiViewsListResult>("uiViews.list", [params]),
    get: (params: UiViewGetParams) => invoke<UiViewGetResult>("uiViews.get", [params]),
    save: (params: UiViewSaveParams) => invoke<UiViewsListResult>("uiViews.save", [params]),
    delete: (params: UiViewDeleteParams) => invoke<UiViewsListResult>("uiViews.delete", [params]),
    rollback: (params: UiViewRollbackParams) => invoke<UiViewsListResult>("uiViews.rollback", [params]),
    exportBundle: (params: UiViewExportParams) => invoke<UiViewExportResult>("uiViews.exportBundle", [params]),
    previewImport: (params: UiViewPreviewImportParams) =>
      invoke<UiViewImportPreviewResult>("uiViews.previewImport", [params]),
    applyImport: (params: UiViewApplyImportParams) => invoke<UiViewsListResult>("uiViews.applyImport", [params]),
  };
}

export function getUiViewsApi(client: DroneClient): UiViewsClient | null {
  return (client as DroneClientWithUiViews).uiViews ?? null;
}

export function isUiCustomizationUpdatedEvent(event: DroneEvent): event is UiCustomizationUpdatedEvent {
  return event.type === "ui_customization_updated";
}
