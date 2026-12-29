import { signal, untracked } from "nsh";
import type { DroneClient } from "../../../client";
import type {
  PluginsCheckUpdatesResult,
  PluginsInstallResult,
  PluginUpdateCheckItemDto,
} from "../../../client/protocol.generated";
import { isScienceSkillsOfflinePreview, sanitizePluginError } from "./plugin-security";
import type { PackRpcMeta } from "./rpc-hub-mappers";
import { copy } from "./strings-plugins";
import type { PluginUpdatePreviewData } from "./types";

export interface RpcHubUpdatesDeps {
  readonly client: DroneClient;
  readonly metaByPackId: Map<string, PackRpcMeta>;
  readonly resolveCwd: () => string | undefined;
  readonly isDisposed: () => boolean;
  readonly setBusy: (key: string, active: boolean) => void;
  readonly onUpdated: (packId: string) => Promise<void>;
}

export function createRpcHubUpdatesController(deps: RpcHubUpdatesDeps) {
  const updates = signal<Readonly<Record<string, PluginUpdateCheckItemDto>>>({});
  const checkingUpdates = signal(false);
  const inFlightUpdates = new Set<string>();

  const findMeta = (packId: string): PackRpcMeta | undefined => deps.metaByPackId.get(packId);

  const checkUpdates = async (force = true): Promise<PluginsCheckUpdatesResult | null> => {
    const fn = deps.client.plugins?.checkUpdates;
    if (!fn || deps.isDisposed() || checkingUpdates()) return null;
    checkingUpdates.set(true);
    try {
      const res = await fn({ force });
      if (deps.isDisposed()) return null;
      const byKey: Record<string, PluginUpdateCheckItemDto> = {};
      for (const item of res.items) {
        byKey[item.pluginKey] = item;
        for (const [packId, meta] of deps.metaByPackId.entries()) {
          if (meta.pluginKey === item.pluginKey || meta.installId === item.installId) {
            byKey[packId] = item;
          }
        }
      }
      updates.set(byKey);
      return res;
    } finally {
      if (!deps.isDisposed()) checkingUpdates.set(false);
    }
  };

  const previewUpdate = async (packId: string): Promise<PluginUpdatePreviewData | null> => {
    const api = deps.client.plugins;
    if (!api || deps.isDisposed()) return null;
    const meta = findMeta(packId);
    const pluginKey = meta?.pluginKey ?? packId;
    const info = untracked(() => updates()[packId] ?? updates()[pluginKey]);
    const targetCommit = info?.latestCommit ?? undefined;
    const preview = await api.preview({
      source: pluginKey,
      projectCwd: deps.resolveCwd(),
      ...(targetCommit ? { targetCommit } : {}),
    });
    const safePreview = isScienceSkillsOfflinePreview(preview) ? { ...preview, blocked: true } : preview;
    return {
      preview: safePreview,
      currentCommit: info?.currentCommit ?? null,
      targetCommit: info?.latestCommit ?? null,
      commitMessage: info?.commitMessage,
    };
  };

  const applyUpdate = async (
    packId: string,
    previewDigest: string,
    targetCommit?: string,
  ): Promise<PluginsInstallResult | null> => {
    const api = deps.client.plugins;
    if (!api || deps.isDisposed()) return null;
    if (!previewDigest.trim()) throw new Error(copy("actionErrorUpdate"));
    const meta = findMeta(packId);
    if (!meta?.installId) throw new Error(copy("actionErrorUpdate"));
    const busyKey = `update:${packId}`;
    if (inFlightUpdates.has(busyKey)) return null;
    inFlightUpdates.add(busyKey);
    deps.setBusy(busyKey, true);
    try {
      const res = await api.update({
        installId: meta.installId,
        previewDigest: previewDigest.trim(),
        source: meta.pluginKey,
        ...(targetCommit ? { targetCommit } : {}),
      });
      if (deps.isDisposed()) return null;
      updates.update((prev) => {
        const next = { ...prev };
        delete next[packId];
        delete next[meta.pluginKey];
        return next;
      });
      await deps.onUpdated(packId);
      return res;
    } catch (err) {
      throw new Error(sanitizePluginError(err, copy("actionErrorUpdate")));
    } finally {
      inFlightUpdates.delete(busyKey);
      deps.setBusy(busyKey, false);
    }
  };

  return { updates, checkingUpdates, checkUpdates, previewUpdate, applyUpdate };
}
