import { Text, View } from "nsh";
import type { RedundancyArchiveManifestDto, RedundancyAuditItemDto } from "../../client";
import { InlineCount, MetaTag, UiIcon, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  classificationLabel,
  extractArchiveEntryName,
  formatArchiveTimestamp,
  formatRedundancyBytes,
  middleTruncateSkillPath,
  normalizeStorageUnitText,
} from "./redundancy-audit-helpers";

export function RedundancyReadOnlySections(props: {
  readonly mcpAdvisories: readonly RedundancyAuditItemDto[];
  readonly protectedItems: readonly RedundancyAuditItemDto[];
  readonly isZh: boolean;
}) {
  return (
    <View style={{ gap: SPACE.md }}>
      <If when={props.mcpAdvisories.length > 0}>
        <View style={{ gap: SPACE.xs, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {props.isZh ? "重叠工具服务建议（仅提示 · 不自动修改）" : "Overlapping service advisories (read-only)"}
            </Text>
            <InlineCount count={props.mcpAdvisories.length} />
          </View>
          <Each of={props.mcpAdvisories} key={(i) => i.id}>
            {(item) => (
              <View testID={"redundancy-mcp-" + item().name} style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.xxs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{item().name}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{normalizeStorageUnitText(props.isZh ? item().reason.zh : item().reason.en)}</Text>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={props.protectedItems.length > 0}>
        <View style={{ gap: SPACE.xs, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {props.isZh ? "受保护资产（永久不清理）" : "Protected assets (never archived)"}
            </Text>
            <InlineCount count={props.protectedItems.length} />
          </View>
          <Each of={props.protectedItems} key={(i) => i.id}>
            {(item) => {
              const isMixedOrUserDir = () =>
                item().classification === "user_authored_protected" &&
                (item().kind === "pack" || Boolean(item().relativePath?.startsWith("research-packs/")));
              return (
                <View testID={"redundancy-protected-" + item().name} style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
                  <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
                      <UiIcon name={item().diskSizeWarning ? "alert-triangle" : "check-circle"} size={12} color={item().diskSizeWarning ? palette().warn : palette().primary} />
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{item().name}</Text>
                      <If when={item().sizeBytes > 0}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                          {formatRedundancyBytes(item().sizeBytes)}
                        </Text>
                      </If>
                    </View>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{normalizeStorageUnitText(props.isZh ? item().reason.zh : item().reason.en)}</Text>
                    <If when={item().classification === "user_authored_protected"}>
                      <Text testID={"redundancy-protected-hint-" + item().name} style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().primary }}>
                        {isMixedOrUserDir()
                          ? (props.isZh
                            ? "含用户自建或未确权内容 · 禁止整包归档，仅允许勾选上方经核验的冗余叶条目"
                            : "Mixed/user-authored directory · Whole-pack archive disabled; select verified leaf items only")
                          : (props.isZh
                            ? "用户自建资产 · 永久受保护，禁止整包勾选归档"
                            : "User-authored asset · Permanently protected from archival")}
                      </Text>
                    </If>
                  </View>
                  <MetaTag tone={item().diskSizeWarning ? "warn" : "primary"}>{classificationLabel(item().classification, props.isZh)}</MetaTag>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}

export function RedundancyArchiveHistoryList(props: {
  readonly archives: readonly RedundancyArchiveManifestDto[];
  readonly busyAction: string | null;
  readonly isZh: boolean;
  readonly onRestore: (archive: RedundancyArchiveManifestDto) => void;
}) {
  return (
    <View style={{ gap: SPACE.sm }}>
      <If when={props.archives.length === 0}>
        <View testID="redundancy-archives-empty" style={{ padding: SPACE.lg, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, alignItems: "center", gap: SPACE.xs }}>
          <UiIcon name="archive" size={16} color={palette().inkMuted} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {props.isZh ? "暂无历史归档记录" : "No redundancy archives yet"}
          </Text>
        </View>
      </If>
      <Each of={props.archives} key={(a) => a.archiveId}>
        {(arch) => (
          <View testID={"redundancy-archive-" + arch().archiveId} style={{ padding: SPACE.md, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, gap: SPACE.sm }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${formatArchiveTimestamp(arch().createdAt)} · ${arch().entryCount} ${props.isZh ? "项" : "items"} · ${formatRedundancyBytes(arch().totalBytes)}`}
                </Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkSubtle }}>
                  {arch().archiveId}
                </Text>
              </View>
              <If when={arch().remainingCount > 0}>
                <V2Button
                  testID={"redundancy-restore-" + arch().archiveId}
                  variant="secondary"
                  size="xs"
                  disabled={Boolean(props.busyAction)}
                  busy={props.busyAction === `restore:${arch().archiveId}`}
                  onPress={() => props.onRestore(arch())}
                >
                  {props.isZh ? "原位还原" : "Restore in place"}
                </V2Button>
              </If>
              <If when={arch().remainingCount === 0}>
                <MetaTag tone="primary">{props.isZh ? "已全部还原" : "Restored"}</MetaTag>
              </If>
            </View>
            <Each of={arch().entries} key={(e) => e.id}>
              {(entry) => (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingTop: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border }}>
                  <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {extractArchiveEntryName(entry())}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {middleTruncateSkillPath(entry().originalPath)}
                    </Text>
                  </View>
                  <MetaTag tone={entry().restoredAt ? "primary" : "default"}>
                    {entry().restoredAt ? (props.isZh ? "已还原" : "Restored") : (props.isZh ? "已归档" : "Archived")}
                  </MetaTag>
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}
