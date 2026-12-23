import type { DroneClient } from "./types-client";
import type { DroneCommentsClient } from "./types-client-comments";

export type RpcInvokeFn = <T>(method: string, args: unknown[]) => Promise<T>;

export function createCommentsRpcApi(invoke: RpcInvokeFn): DroneCommentsClient {
  return {
    list: (input) => invoke("comments.list", [input]),
    save: (input) => invoke("comments.save", [input]),
    delete: (input) => invoke("comments.delete", [input]),
    resolve: (input) => invoke("comments.resolve", [input]),
    reanchor: (input) => invoke("comments.reanchor", [input]),
  };
}

export function createMemoryRpcApi(invoke: RpcInvokeFn): NonNullable<DroneClient["memory"]> {
  return {
    list: (...args) => invoke("memory.list", args),
    upsert: (...args) => invoke("memory.upsert", args),
    remove: (...args) => invoke("memory.remove", args),
    listProposals: (filter) =>
      invoke("memory.listProposals", filter !== undefined ? [filter] : []),
    listRecentAccepted: (filter) =>
      invoke("memory.listRecentAccepted", filter !== undefined ? [filter] : []),
    resolveProposal: (...args) => invoke("memory.resolveProposal", args),
    groomPreview: (input) =>
      invoke("memory.groomPreview", input !== undefined ? [input] : []),
    groomApply: (input) => invoke("memory.groomApply", [input]),
  };
}
