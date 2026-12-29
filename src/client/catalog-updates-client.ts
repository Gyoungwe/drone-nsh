import type {
  BioContextBrowseParams,
  BioContextBrowseResult,
  BioContextServerToolsParams,
  BioContextServerToolsResult,
  SkillsCheckUpdatesInput,
  SkillsCheckUpdatesResult,
  SkillsUpdateInput,
  SkillsUpdateResult,
} from "./protocol.generated";
import type { RpcInvokeFn } from "./rust-pipe-comments";

export interface DroneCatalogUpdatesSettingsApi {
  browseBioContextCatalog(params?: BioContextBrowseParams): Promise<BioContextBrowseResult>;
  getBioContextServerTools(params: BioContextServerToolsParams | string): Promise<BioContextServerToolsResult>;
  checkSkillUpdates(input?: SkillsCheckUpdatesInput): Promise<SkillsCheckUpdatesResult>;
  updateSkills(input?: SkillsUpdateInput): Promise<SkillsUpdateResult>;
}

export function createCatalogUpdatesSettingsRpcApi(
  invoke: RpcInvokeFn,
): DroneCatalogUpdatesSettingsApi {
  return {
    browseBioContextCatalog: (params) =>
      invoke("settings.browseBioContextCatalog", params !== undefined ? [params] : []),
    getBioContextServerTools: (params) =>
      invoke("settings.getBioContextServerTools", [params]),
    checkSkillUpdates: (input) =>
      invoke("skills.checkUpdates", input !== undefined ? [input] : []),
    updateSkills: (input) =>
      invoke("skills.update", input !== undefined ? [input] : []),
  };
}
