import { effect, signal, Text, View } from "nsh";
import type { DroneClient, RedundancyArchiveManifestDto, RedundancyAuditItemDto, RedundancyAuditResult } from "../../client";
import { language } from "../../i18n";
import { Checkbox, EditorialSheet, InlineBanner, InsetScrollArea, MetaTag, PressableRow, Segmented, UiIcon, V2Button } from "../../primitives";
import { accentSoft, EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  classificationLabel,
  classificationTone,
  computeSelectedSavingsBytes,
  formatRedundancyBytes,
  formatRedundancyError,
  toggleArchivableSelection,
} from "./redundancy-audit-helpers";
import { RedundancyArchiveHistoryList, RedundancyReadOnlySections } from "./RedundancyArchiveSection";

export interface RedundancyAuditDrawerProps {
  readonly open: boolean;
  readonly client?: DroneClient;
  readonly onClose: () => void;
  readonly onChanged?: () => void;
}

/**
 * Reversible local skill redundancy audit & archive drawer (`<= 240L`).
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
  const notice = signal<{ readonly tone: "ok" | "err" | "info"; readonly text: string } | null>(null);
  let loadEpoch = 0;

  const loadAudit = async () => {
    const api = props.client?.settings.auditSkillRedundancy;
    if (!api) {
      notice.set({ tone: "info", text: isZh() ? "当前后台暂不支持技能去冗余扫描。" : "Redundancy audit is unavailable on this host." });
      return;
    }
    const epoch = ++loadEpoch;
    loading.set(true);
    try {
      const next = await api();
      if (epoch !== loadEpoch) return;
      report.set(next);
      const validIds = new Set(next.archivableItems.map((i) => i.id));
      selectedIds.update((prev) => new Set([...prev].filter((id) => validIds.has(id))));
    } catch (err) {
      if (epoch === loadEpoch) {
        notice.set({ tone: "err", text: formatRedundancyError(err, isZh() ? "扫描冗余技能失败，请稍后重试。" : "Failed to audit redundant skills.") });
      }
    } finally {
      if (epoch === loadEpoch) loading.set(false);
    }
  };

  effect(() => {
    if (!props.open) { loadEpoch++; return; }
    notice.set(null);
    void loadAudit();
  });

  const archivableItems = () => report()?.archivableItems ?? [];
  const protectedItems = () => report()?.protectedItems ?? [];
  const mcpAdvisories = () => report()?.mcpAdvisories ?? [];
  const archives = () => report()?.archives ?? [];
  const restorableCount = () => archives().filter((a) => a.remainingCount > 0).length;
  const toggleItem = (item: RedundancyAuditItemDto) =>
    selectedIds.update((prev) => toggleArchivableSelection(prev, item, archivableItems()));

  const handleArchiveSelected = async () => {
    const ids = [...selectedIds()];
    const api = props.client?.settings.archiveRedundantSkills;
    if (!ids.length || !api || busyAction()) return;
    busyAction.set("archive");
    notice.set(null);
    try {
      const res = await api({ itemIds: ids });
      selectedIds.set(new Set());
      notice.set({
        tone: "ok",
        text: isZh()
          ? `已安全归档 ${res.archived.length} 项（释放 ${formatRedundancyBytes(res.totalBytes)}），可随时在「归档还原」一键原位恢复。`
          : `Archived ${res.archived.length} item(s) (${formatRedundancyBytes(res.totalBytes)}). Restore anytime from Restore.`,
      });
      await loadAudit();
      props.onChanged?.();
    } catch (err) {
      notice.set({ tone: "err", text: formatRedundancyError(err, isZh() ? "安全归档失败，请稍后重试。" : "Archive failed.") });
    } finally {
      busyAction.set(null);
    }
  };

  const handleRestore = async (archive: RedundancyArchiveManifestDto) => {
    const api = props.client?.settings.restoreRedundancyArchive;
    if (!api || busyAction() || archive.remainingCount <= 0) return;
    busyAction.set(`restore:${archive.archiveId}`);
    notice.set(null);
    try {
      const res = await api({ archiveId: archive.archiveId });
      notice.set({
        tone: "ok",
        text: isZh() ? `已原位还原 ${res.restored.length} 项技能，原目录已恢复。` : `Restored ${res.restored.length} item(s) in place.`,
      });
      await loadAudit();
      props.onChanged?.();
    } catch (err) {
      notice.set({ tone: "err", text: formatRedundancyError(err, isZh() ? "原位还原失败，请检查目标目录是否冲突。" : "Restore failed.") });
    } finally {
      busyAction.set(null);
    }
  };

  const selectedCount = () => selectedIds().size;
  const selectedBytes = () => computeSelectedSavingsBytes(selectedIds(), archivableItems());

  const footer = (
    <If when={tab() === "audit"}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingTop: SPACE.md, borderTopWidth: 1, borderTopColor: palette().border }}>
        <Text testID="redundancy-selected-summary" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {selectedCount() > 0
            ? (isZh() ? `已选 ${selectedCount()} 项 · 预计释放 ${formatRedundancyBytes(selectedBytes())}` : `${selectedCount()} selected · ${formatRedundancyBytes(selectedBytes())}`)
            : (isZh() ? "归档支持随时一键原位还原" : "Archival is reversible in one click")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <If when={selectedCount() > 0}>
            <V2Button testID="redundancy-clear-selection" variant="ghost" size="sm" disabled={Boolean(busyAction())} onPress={() => selectedIds.set(new Set())}>
              {isZh() ? "清空" : "Clear"}
            </V2Button>
          </If>
          <V2Button testID="redundancy-archive-submit" variant="primary" size="sm" disabled={selectedCount() === 0 || Boolean(busyAction())} busy={busyAction() === "archive"} onPress={() => void handleArchiveSelected()}>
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
          <V2Button testID="redundancy-refresh-btn" variant="ghost" size="xs" disabled={loading() || Boolean(busyAction())} onPress={() => void loadAudit()}>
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
                {isZh() ? "安全归档仅将旧版或重复副本移至本地归档目录，绝不永久删除；你的自建技能与软链默认永久受保护。" : "Archiving moves duplicates into a local archive folder without deletion. User-authored skills stay protected."}
              </Text>
              <If when={!loading() && archivableItems().length === 0}>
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
                      disabled={Boolean(busyAction())}
                      accessibilityLabel={item().name}
                      onPress={() => toggleItem(item())}
                      style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm, padding: SPACE.md, borderRadius: RADIUS.control, borderWidth: 1, borderColor: checked() ? palette().primary : palette().border, backgroundColor: checked() ? accentSoft() : palette().surface }}
                    >
                      <Checkbox decorative checked={checked()} size="sm" />
                      <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{item().name}</Text>
                          <MetaTag framed tone={classificationTone(item().classification)}>{classificationLabel(item().classification, isZh())}</MetaTag>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {formatRedundancyBytes(item().sizeBytes)}
                          </Text>
                        </View>
                        <If when={Boolean(item().authoritativeReplacement)}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().primary }}>
                            {isZh() ? `保留主版本：${item().authoritativeReplacement}` : `Keep authoritative: ${item().authoritativeReplacement}`}
                          </Text>
                        </If>
                        <If when={Boolean(item().relativePath) && item().relativePath !== item().name}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>{item().relativePath ?? ""}</Text>
                        </If>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{isZh() ? item().reason.zh : item().reason.en}</Text>
                      </View>
                    </PressableRow>
                  );
                }}
              </Each>
            </View>
            <RedundancyReadOnlySections mcpAdvisories={mcpAdvisories()} protectedItems={protectedItems()} isZh={isZh()} />
          </If>

          <If when={tab() === "archives"}>
            <RedundancyArchiveHistoryList archives={archives()} busyAction={busyAction()} isZh={isZh()} onRestore={(arch) => void handleRestore(arch)} />
          </If>
        </InsetScrollArea>
      </View>
    </EditorialSheet>
  );
}
