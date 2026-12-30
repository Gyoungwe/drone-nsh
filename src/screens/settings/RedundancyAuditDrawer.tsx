import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import type { DroneClient, RedundancyArchiveManifestDto, RedundancyAuditItemDto, RedundancyAuditResult } from "../../client";
import { language } from "../../i18n";
import { Checkbox, EditorialSheet, InlineBanner, InsetScrollArea, MetaTag, PressableRow, Segmented, UiIcon, V2Button } from "../../primitives";
import { accentSoft, EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  classificationLabel,
  classificationTone,
  computeSelectedSavingsBytes,
  extractRedundancyReloadError,
  formatConciseRedundancyReason,
  formatPartialRestoreNotice,
  formatRedundancyBytes,
  formatRedundancyError,
  formatRedundancyReloadSuffix,
  formatRestoreNameConflictNotice,
  isBlockedByProtectedAsset,
  isPartialRestoreError,
  isRestoreConflictError,
  toggleArchivableSelection,
} from "./redundancy-audit-helpers";
import { RedundancyArchiveHistoryList, RedundancyReadOnlySections } from "./RedundancyArchiveSection";

export interface RedundancyAuditDrawerProps {
  readonly open: boolean;
  readonly client?: DroneClient;
  readonly projectCwd?: string;
  readonly onClose: () => void;
  readonly onChanged?: () => void;
}

const PROTECTED_CLASSIFICATIONS = new Set(["user_authored_protected", "system_symlink_protected"]);
const isSafeArchivable = (
  item: RedundancyAuditItemDto,
  protectedItems: readonly RedundancyAuditItemDto[],
) =>
  item.archivable === true &&
  !PROTECTED_CLASSIFICATIONS.has(item.classification) &&
  !isBlockedByProtectedAsset(item, protectedItems);

/**
 * Reversible local skill redundancy audit & archive drawer (`<= 280L`).
 * Uses `EditorialSheet` (zero raw `<Dialog>`/`<Collapsible>`), supports safe archival
 * and one-click in-place restore while keeping user-authored skills permanently protected.
 */
export function RedundancyAuditDrawer(props: RedundancyAuditDrawerProps) {
  const isZh = () => language() === "zh";
  const tab = signal<"audit" | "archives">("audit");
  const loading = signal(false);
  const busyAction = signal<string | null>(null);
  const report = signal<RedundancyAuditResult | null>(null);
  const selectedIds = signal<ReadonlySet<string>>(new Set());
  const notice = signal<{ readonly tone: "ok" | "warn" | "err" | "info"; readonly text: string } | null>(null);
  let loadEpoch = 0;
  let mutationEpoch = 0;
  let lastClient: DroneClient | undefined = props.client;
  let lastProjectCwd: string | undefined = props.projectCwd?.trim() || undefined;
  let disposed = false;

  cleanup(() => {
    disposed = true;
    loadEpoch++;
    mutationEpoch++;
  });

  const currentProjectCwd = () => (typeof props.projectCwd === "string" ? props.projectCwd.trim() || undefined : undefined);

  const loadAudit = async (opts?: { readonly preserveNotice?: boolean }): Promise<boolean> => {
    const api = props.client?.settings.auditSkillRedundancy;
    if (!api) {
      if (!disposed && !opts?.preserveNotice) {
        notice.set({ tone: "info", text: isZh() ? "当前后台暂不支持技能去冗余扫描。" : "Redundancy audit is unavailable on this host." });
      }
      return false;
    }
    const epoch = ++loadEpoch;
    const cwd = currentProjectCwd();
    if (!opts?.preserveNotice) notice.set(null);
    loading.set(true);
    try {
      const next = await api(cwd ? { cwd } : undefined);
      if (disposed || epoch !== loadEpoch) return false;
      const nextArchivable = Array.isArray(next?.archivableItems) ? next.archivableItems : [];
      const nextProtected = Array.isArray(next?.protectedItems) ? next.protectedItems : [];
      report.set(next);
      const validIds = new Set(
        nextArchivable
          .filter((i) => isSafeArchivable(i, nextProtected))
          .map((i) => i.id),
      );
      selectedIds.update((prev) => new Set([...prev].filter((id) => validIds.has(id))));
      return true;
    } catch (err) {
      if (!disposed && epoch === loadEpoch && !opts?.preserveNotice) {
        notice.set({ tone: "err", text: formatRedundancyError(err, isZh() ? "扫描冗余技能失败，请稍后重试。" : "Failed to audit redundant skills.") });
      }
      return false;
    } finally {
      if (!disposed && epoch === loadEpoch) loading.set(false);
    }
  };

  effect(() => {
    const client = props.client;
    const nextCwd = currentProjectCwd();
    const isOpen = props.open;
    untracked(() => {
      if (client !== lastClient || nextCwd !== lastProjectCwd) {
        lastClient = client;
        lastProjectCwd = nextCwd;
        selectedIds.set(new Set());
        report.set(null);
      }
      loadEpoch++;
      mutationEpoch++;
      loading.set(false);
      busyAction.set(null);
      if (!isOpen) return;
      notice.set(null);
      void loadAudit();
    });
  });

  const protectedItems = () => report()?.protectedItems ?? [];
  const archivableItems = () => (report()?.archivableItems ?? []).filter((i) => isSafeArchivable(i, protectedItems()));
  const mcpAdvisories = () => report()?.mcpAdvisories ?? [];
  const archives = () => report()?.archives ?? [];
  const restorableCount = () => archives().filter((a) => a.remainingCount > 0).length;
  const isBusyOrLoading = () => loading() || Boolean(busyAction());
  const toggleItem = (item: RedundancyAuditItemDto) => {
    if (isBusyOrLoading()) return;
    selectedIds.update((prev) => toggleArchivableSelection(prev, item, archivableItems(), protectedItems()));
  };

  const handleArchiveSelected = async () => {
    const safeIdSet = new Set(archivableItems().map((i) => i.id));
    const ids = [...selectedIds()].filter((id) => safeIdSet.has(id));
    const api = props.client?.settings.archiveRedundantSkills;
    if (!ids.length || !api || isBusyOrLoading()) return;
    const epoch = ++mutationEpoch;
    const cwd = currentProjectCwd();
    busyAction.set("archive");
    notice.set(null);
    try {
      const res = await api(cwd ? { itemIds: ids, cwd } : { itemIds: ids });
      if (disposed || epoch !== mutationEpoch) return;
      const archived = Array.isArray(res?.archived) ? res.archived : [];
      const archivedIdSet = new Set(archived.map((e) => e.id));
      const remainingSelected = ids.filter((id) => !archivedIdSet.has(id));
      const reloadErr = extractRedundancyReloadError(res);
      const reloadSuffix = formatRedundancyReloadSuffix(reloadErr, isZh());
      selectedIds.set(new Set(remainingSelected));
      if (archived.length === 0) {
        notice.set({
          tone: "err",
          text: (isZh() ? "未能归档所选项目，请重新扫描后再试。" : "No selected items were archived. Rescan and retry.") + reloadSuffix,
        });
      } else if (archived.length < ids.length) {
        notice.set({
          tone: reloadErr ? "warn" : "info",
          text: (isZh()
            ? `已安全归档 ${archived.length}/${ids.length} 项（移出活动目录 ${formatRedundancyBytes(res.totalBytes)}，可随时恢复），剩余 ${remainingSelected.length} 项未归档，请核查列表`
            : `Archived ${archived.length}/${ids.length} item(s) (moved ${formatRedundancyBytes(res.totalBytes)} out of active dir; reversible); ${remainingSelected.length} remained`) + reloadSuffix,
        });
      } else {
        notice.set({
          tone: reloadErr ? "warn" : "ok",
          text: (isZh()
            ? `已安全归档 ${archived.length} 项（移出活动目录 ${formatRedundancyBytes(res.totalBytes)}，可随时恢复）`
            : `Archived ${archived.length} item(s) (moved ${formatRedundancyBytes(res.totalBytes)} out of active dir; reversible)`) + reloadSuffix,
        });
      }
      const refreshed = await loadAudit({ preserveNotice: true });
      if (!refreshed && !disposed && epoch === mutationEpoch && archivedIdSet.size > 0) {
        report.update((cur) => (cur ? { ...cur, archivableItems: cur.archivableItems.filter((i) => !archivedIdSet.has(i.id)) } : cur));
      }
      if (!disposed && epoch === mutationEpoch && archived.length > 0) props.onChanged?.();
    } catch (err) {
      if (!disposed && epoch === mutationEpoch) {
        notice.set({ tone: "err", text: formatRedundancyError(err, isZh() ? "安全归档失败，请稍后重试。" : "Archive failed.") });
      }
    } finally {
      if (!disposed && epoch === mutationEpoch) busyAction.set(null);
    }
  };

  const handleRestore = async (archive: RedundancyArchiveManifestDto) => {
    const api = props.client?.settings.restoreRedundancyArchive;
    if (!api || isBusyOrLoading() || archive.remainingCount <= 0) return;
    const epoch = ++mutationEpoch;
    const beforeRemaining = archive.remainingCount;
    busyAction.set(`restore:${archive.archiveId}`);
    notice.set(null);
    try {
      const res = await api({ archiveId: archive.archiveId });
      if (disposed || epoch !== mutationEpoch) return;
      const restored = Array.isArray(res?.restored) ? res.restored : [];
      const restoredCount = Array.isArray(res?.restoredItems) ? res.restoredItems.length : restored.length;
      const remainingCount =
        typeof res?.remainingCount === "number" && Number.isFinite(res.remainingCount)
          ? Math.max(0, res.remainingCount)
          : Array.isArray(res?.remainingItems)
            ? res.remainingItems.length
            : 0;
      const reloadErr = extractRedundancyReloadError(res);
      const reloadSuffix = formatRedundancyReloadSuffix(reloadErr, isZh());
      const isPartial =
        res?.status === "partial_restore" ||
        isPartialRestoreError(res) ||
        res?.partialRestore === true;
      if (isPartial) {
        notice.set({
          tone: "warn",
          text: formatPartialRestoreNotice(restoredCount, remainingCount, reloadErr, isZh(), res.cleanupError),
        });
      } else if (isRestoreConflictError(res)) {
        notice.set({ tone: "warn", text: formatRestoreNameConflictNotice(res, isZh()) });
      } else if (restoredCount === 0) {
        notice.set({
          tone: "err",
          text: (isZh() ? "未还原任何技能，请重新扫描检查归档状态。" : "No items were restored. Rescan to check archive state.") + reloadSuffix,
        });
      } else if (remainingCount > 0) {
        notice.set({
          tone: reloadErr ? "warn" : "info",
          text: (isZh() ? `已原位还原 ${restoredCount} 项技能，仍有 ${remainingCount} 项留在归档中` : `Restored ${restoredCount} item(s); ${remainingCount} remain archived`) + reloadSuffix,
        });
      } else {
        notice.set({
          tone: reloadErr ? "warn" : "ok",
          text: (isZh() ? `已原位还原 ${restoredCount} 项技能，原目录已恢复` : `Restored ${restoredCount} item(s) in place`) + reloadSuffix,
        });
      }
      await loadAudit({ preserveNotice: true });
      if (!disposed && epoch === mutationEpoch && (restoredCount > 0 || isPartial)) props.onChanged?.();
    } catch (err) {
      if (disposed || epoch !== mutationEpoch) return;
      if (isPartialRestoreError(err)) {
        const refreshedOk = await loadAudit({ preserveNotice: true });
        if (disposed || epoch !== mutationEpoch) return;
        const refreshed = refreshedOk ? report()?.archives.find((a) => a.archiveId === archive.archiveId) : undefined;
        const afterRemaining = refreshed ? refreshed.remainingCount : 0;
        const restoredDelta = refreshed ? Math.max(0, beforeRemaining - afterRemaining) : 0;
        const errCleanup = typeof (err as { cleanupError?: unknown })?.cleanupError === "string"
          ? (err as { cleanupError: string }).cleanupError
          : undefined;
        notice.set({
          tone: "warn",
          text: formatPartialRestoreNotice(restoredDelta, afterRemaining, undefined, isZh(), errCleanup),
        });
        props.onChanged?.();
      } else if (isRestoreConflictError(err)) {
        notice.set({
          tone: "warn",
          text: formatRestoreNameConflictNotice(err, isZh()),
        });
        await loadAudit({ preserveNotice: true });
      } else {
        notice.set({ tone: "err", text: formatRedundancyError(err, isZh() ? "原位还原失败，请检查目标目录是否冲突。" : "Restore failed.") });
      }
    } finally {
      if (!disposed && epoch === mutationEpoch) busyAction.set(null);
    }
  };

  const selectedCount = () => selectedIds().size;
  const selectedBytes = () => computeSelectedSavingsBytes(selectedIds(), archivableItems());

  const footer = (
    <If when={tab() === "audit"}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingTop: SPACE.md, borderTopWidth: 1, borderTopColor: palette().border }}>
        <Text testID="redundancy-selected-summary" style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {selectedCount() > 0
            ? (isZh()
              ? `已选 ${selectedCount()} 项 · 移出活动目录 ${formatRedundancyBytes(selectedBytes())}（可随时原位恢复；若目标位置存在同名冲突将中止并保留归档）`
              : `${selectedCount()} selected · Move ${formatRedundancyBytes(selectedBytes())} out of active dir (reversible; aborts & keeps archive on conflict)`)
            : (isZh()
              ? "归档支持随时原位恢复；若目标位置存在同名冲突将中止并保留归档"
              : "Archival is reversible; aborts & keeps archive on same-name conflict")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <If when={selectedCount() > 0}>
            <V2Button testID="redundancy-clear-selection" variant="ghost" size="sm" disabled={isBusyOrLoading()} onPress={() => selectedIds.set(new Set())}>
              {isZh() ? "清空" : "Clear"}
            </V2Button>
          </If>
          <V2Button testID="redundancy-archive-submit" variant="primary" size="sm" disabled={selectedCount() === 0 || isBusyOrLoading()} busy={busyAction() === "archive"} onPress={() => void handleArchiveSelected()}>
            {isZh() ? "安全归档所选" : "Archive selected"}
          </V2Button>
        </View>
      </View>
    </If>
  );

  return (
    <EditorialSheet
      open={props.open} side="right" width={540} maxWidth="92%"
      testID="redundancy-audit-drawer"
      title={isZh() ? "本机技能去冗余体检" : "Local skill redundancy audit"}
      onClose={props.onClose} footer={footer}
    >
      <View style={{ flex: 1, minHeight: 0, gap: SPACE.md }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <Segmented
            testID="redundancy-tab-bar"
            label={isZh() ? "体检视图切换" : "Audit view"}
            value={tab()}
            onChange={(v) => tab.set(v as "audit" | "archives")}
            options={[
              { value: "audit", label: isZh() ? `可归档 (${archivableItems().length})` : `Redundant (${archivableItems().length})` },
              { value: "archives", label: isZh() ? `归档还原 (${restorableCount()})` : `Restore (${restorableCount()})` },
            ]}
          />
          <V2Button testID="redundancy-refresh-btn" variant="ghost" size="xs" disabled={isBusyOrLoading()} onPress={() => void loadAudit()}>
            {loading() ? (isZh() ? "扫描中…" : "Scanning…") : (isZh() ? "重新扫描" : "Rescan")}
          </V2Button>
        </View>

        <If when={Boolean(notice())}>
          <InlineBanner
            tone={notice()?.tone ?? "info"}
            testID="redundancy-notice-banner"
            title={notice()?.text ?? ""}
            actions={<V2Button size="xs" variant="ghost" onPress={() => notice.set(null)}>{isZh() ? "知道了" : "Dismiss"}</V2Button>}
          />
        </If>

        <InsetScrollArea testID="redundancy-scroll-body" style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: SPACE.md, paddingBottom: SPACE.md }}>
          <If when={tab() === "audit"}>
            <View style={{ gap: SPACE.sm }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
                {isZh() ? "安全归档仅将旧版或重复副本移至本地归档目录，绝不永久删除；你的自建技能与本地链接默认受保护。" : "Archiving moves duplicates into a local archive folder without deletion. User-authored skills and local links stay protected."}
              </Text>
              <If when={!loading() && report() !== null && archivableItems().length === 0}>
                <View testID="redundancy-empty-state" style={{ padding: SPACE.lg, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, alignItems: "center", gap: SPACE.xs }}>
                  <UiIcon name="check-circle" size={16} color={palette().ok} />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                    {isZh() ? "未发现可归档的冗余技能" : "No redundant skills found"}
                  </Text>
                </View>
              </If>
              <Each of={archivableItems()} key={(i) => i.id}>
                {(item) => {
                  const checked = () => selectedIds().has(item().id);
                  return (
                    <PressableRow
                      testID={"redundancy-item-" + item().id}
                      selected={checked()}
                      disabled={isBusyOrLoading()}
                      accessibilityLabel={item().name}
                      onPress={() => toggleItem(item())}
                      style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm, padding: SPACE.md, borderRadius: RADIUS.control, borderWidth: 1, borderColor: checked() ? palette().primary : palette().border, backgroundColor: checked() ? accentSoft() : palette().surface }}
                    >
                      <Checkbox decorative checked={checked()} size="sm" />
                      <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{item().name}</Text>
                          <MetaTag tone={classificationTone(item().classification)} style={{ borderWidth: 0 }}>
                            {classificationLabel(item().classification, isZh())}
                          </MetaTag>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {formatRedundancyBytes(item().sizeBytes)}
                          </Text>
                        </View>
                        <If when={Boolean(item().authoritativeReplacement)}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().primary }}>
                            {isZh() ? `保留主版本：${item().authoritativeReplacement}` : `Keep authoritative: ${item().authoritativeReplacement}`}
                          </Text>
                        </If>
                        <If when={Boolean(item().relativePath && item().relativePath !== item().name)}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>
                            {isZh() ? `所在目录：${item().relativePath}` : `Location: ${item().relativePath}`}
                          </Text>
                        </If>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{formatConciseRedundancyReason(item(), isZh())}</Text>
                      </View>
                    </PressableRow>
                  );
                }}
              </Each>
            </View>
            <RedundancyReadOnlySections mcpAdvisories={mcpAdvisories()} protectedItems={protectedItems()} isZh={isZh()} />
          </If>

          <If when={tab() === "archives"}>
            <RedundancyArchiveHistoryList archives={archives()} busyAction={loading() ? "loading" : busyAction()} isZh={isZh()} onRestore={(arch) => void handleRestore(arch)} />
          </If>
        </InsetScrollArea>
      </View>
    </EditorialSheet>
  );
}
