import { signal } from "nsh";
import type { BuiltinExtensionInfo, DiscoveredExtensionEntry, DroneClient, LocalExtensionEntry } from "../../client";
import { language } from "../../i18n";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import { extensionName, extractErrorMessage } from "./helpers";
import type { ShelfNotice } from "./skill-shelf-actions";
import { settingsT } from "./strings";

export interface ExtensionShelfActionDeps {
  readonly client: () => DroneClient;
  readonly builtins: () => readonly BuiltinExtensionInfo[];
  readonly locals: () => readonly LocalExtensionEntry[];
  readonly onBuiltinsChange: (next: BuiltinExtensionInfo[]) => void;
  readonly onLocalsChange: (next: LocalExtensionEntry[]) => void;
  /** Active project folder, passed to the host so project extensions resolve against it. */
  readonly cwd?: () => string | undefined;
  /** Pi-native inventory (null on older hosts). */
  readonly discovered?: () => readonly DiscoveredExtensionEntry[] | null;
  readonly onDiscoveredChange?: (next: DiscoveredExtensionEntry[]) => void;
  /** Re-reads the inventory after an add / remove. */
  readonly reload?: () => void;
}

/** State + async handlers of the 资源库 › 拓展 shelf. */
export function createExtensionShelfActions(deps: ExtensionShelfActionDeps) {
  const isZh = () => language() === "zh";
  const notice = signal<ShelfNotice | null>(null);
  const updatingExtId = signal<string | null>(null);
  const checkingAll = signal(false);
  const localPathDraft = signal("");
  const addingLocal = signal(false);
  const togglingId = signal<string | null>(null);
  const cwd = () => deps.cwd?.() || undefined;
  const fail = (zh: string, en: string) => notice.set({ tone: "err", text: isZh() ? zh : en });
  const track = (label: string) => {
    const slug = toSafeUsageSlug(label);
    if (slug) trackUsageEvent(deps.client(), "plugins", slug);
  };

  const toggleExtension = async (id: string, enabled: boolean, isLocal: boolean) => {
    notice.set(null);
    const setEnabled = deps.client().settings.setExtensionEnabled;
    if (!setEnabled) return fail("当前后台暂不支持切换扩展开关。", "Toggling extensions is unavailable in this host.");
    try {
      await deps.client().settings.setExtensionEnabled!(id, enabled, cwd());
      if (isLocal) {
        track(deps.locals().find((e) => e.id === id)?.label || id);
        deps.onLocalsChange(deps.locals().map((e) => (e.id === id ? { ...e, enabled } : e)));
      } else {
        track(deps.builtins().find((e) => e.id === id)?.name || id);
        deps.onBuiltinsChange(deps.builtins().map((e) => (e.id === id ? { ...e, enabled } : e)));
      }
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "切换扩展状态失败", "Failed to toggle extension") });
    }
  };

  type BuiltinUpdate = BuiltinExtensionInfo & { updated?: boolean; upToDate?: boolean };
  /** Updates one official extension and returns the refreshed entry. */
  const runBuiltinUpdate = async (ext: BuiltinExtensionInfo): Promise<BuiltinUpdate> => {
    const updated = await deps.client().settings.updateBuiltinExtension(ext.name);
    track(updated.name || ext.name);
    deps.onBuiltinsChange(
      deps.builtins().map((e) => (e.id === updated.id || e.name === updated.name ? updated : e)),
    );
    return updated;
  };

  const updateBuiltin = async (ext: BuiltinExtensionInfo) => {
    updatingExtId.set(ext.id);
    notice.set(null);
    try {
      const updated = await runBuiltinUpdate(ext);
      notice.set({
        tone: "ok",
        text:
          updated.updated === false && updated.upToDate
            ? `${extensionName(updated.name)} (${settingsT("upToDateBadge")} · v${updated.version})`
            : settingsT("extUpdatedHotReload", { name: extensionName(updated.name), version: updated.version }),
      });
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "更新扩展失败", "Failed to update extension") });
    } finally {
      updatingExtId.set(null);
    }
  };

  /** Toolbar 「检查更新」: walks every listed official extension and reports one summary line. */
  const updateAllBuiltins = async (list: readonly BuiltinExtensionInfo[]) => {
    if (checkingAll() || list.length === 0) return;
    checkingAll.set(true);
    notice.set(null);
    let changed = 0;
    let failed = 0;
    for (const ext of list) {
      updatingExtId.set(ext.id);
      try {
        const updated = await runBuiltinUpdate(ext);
        if (!(updated.updated === false && updated.upToDate)) changed++;
      } catch {
        failed++;
      }
    }
    updatingExtId.set(null);
    checkingAll.set(false);
    const total = list.length;
    if (failed > 0) {
      fail(`已检查 ${total} 个扩展，${failed} 个更新失败。`, `Checked ${total} extensions; ${failed} failed.`);
    } else {
      notice.set({
        tone: "ok",
        text: changed > 0
          ? (isZh() ? `已检查 ${total} 个扩展，更新了 ${changed} 个。` : `Checked ${total} extensions; ${changed} updated.`)
          : (isZh() ? `已检查 ${total} 个扩展，全部已是最新。` : `Checked ${total} extensions; all up to date.`),
      });
    }
  };

  const addLocalPath = async (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) return fail("请先选择或输入本地扩展目录路径。", "Choose or enter a local extension folder path.");
    const addLocal = deps.client().extensions?.addLocal;
    if (!addLocal) return fail("当前后台暂不支持添加本地扩展。", "Adding local extensions is unavailable in this host.");
    addingLocal.set(true);
    notice.set(null);
    try {
      const added = await deps.client().extensions!.addLocal!(trimmed);
      deps.onLocalsChange([...deps.locals(), added]);
      localPathDraft.set("");
      deps.reload?.();
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "添加本地扩展失败", "Failed to add local extension") });
    } finally {
      addingLocal.set(false);
    }
  };

  const pickExtensionFolder = async () => {
    const pick = deps.client().settings.pickExtensionFolder;
    if (!pick) return fail("当前环境暂不支持原生目录选择，请手动输入路径。", "Native folder picker is unavailable; enter the path manually.");
    notice.set(null);
    try {
      const picked = await deps.client().settings.pickExtensionFolder!();
      if (picked) await addLocalPath(picked);
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "选择扩展目录失败", "Failed to pick extension folder") });
    }
  };

  const removeLocal = async (id: string) => {
    const remove = deps.client().extensions?.removeLocal;
    if (!remove) return fail("当前后台暂不支持移除本地扩展。", "Removing local extensions is unavailable in this host.");
    notice.set(null);
    try {
      await deps.client().extensions!.removeLocal!(id);
      deps.onLocalsChange(deps.locals().filter((e) => e.id !== id));
      const list = deps.discovered?.();
      if (list) deps.onDiscoveredChange?.(list.filter((e) => e.id !== id));
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "移除本地扩展失败", "Failed to remove local extension") });
    }
  };

  /** Real Drone-side switch for one Pi-discovered extension (e.g. `~/.pi/agent/extensions/orca-*.ts`). */
  const toggleDiscovered = async (entry: DiscoveredExtensionEntry, enabled: boolean) => {
    if (!entry.toggleable || togglingId() !== null) return;
    notice.set(null);
    if (!deps.client().settings.setExtensionEnabled) {
      return fail("当前后台暂不支持切换扩展开关。", "Toggling extensions is unavailable in this host.");
    }
    togglingId.set(entry.id);
    try {
      await deps.client().settings.setExtensionEnabled!(entry.id, enabled, cwd());
      track(entry.label || entry.id);
      const list = deps.discovered?.() ?? [];
      deps.onDiscoveredChange?.(
        list.map((e) =>
          e.id === entry.id
            ? { ...e, disabledByDrone: !enabled, enabled: enabled && e.enabledNative && !e.shadowedByBundled }
            : e,
        ),
      );
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "切换扩展状态失败", "Failed to toggle extension") });
    } finally {
      togglingId.set(null);
    }
  };

  return {
    notice,
    togglingId,
    toggleDiscovered,
    updatingExtId,
    checkingAll,
    localPathDraft,
    addingLocal,
    toggleExtension,
    updateBuiltin,
    updateAllBuiltins,
    addLocalPath,
    pickExtensionFolder,
    removeLocal,
  };
}
