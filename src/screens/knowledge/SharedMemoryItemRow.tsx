import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { MemoryItem, MemoryProposalType } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, MetaTag, V2Button } from "../../primitives";
import { textStats } from "../../text";
import { palette, TYPOGRAPHY } from "../../theme";

export interface SharedMemoryItemRowProps {
  readonly item: MemoryItem;
  readonly locked?: boolean;
  readonly editing: boolean;
  readonly confirmingDelete: boolean;
  readonly busy: boolean;
  readonly editTitle: string;
  readonly editContent: string;
  readonly onEditTitleChange: (value: string) => void;
  readonly onEditContentChange: (value: string) => void;
  readonly onStartEdit: () => void;
  readonly onCancelEdit: () => void;
  readonly onSaveEdit: () => void;
  readonly onRequestDelete: () => void;
  readonly onConfirmDelete: () => void;
  readonly onCancelDelete: () => void;
  readonly onSelectHostFilter?: (host: string) => void;
}

export function memoryItemKey(item: Pick<MemoryItem, "scope" | "projectCwd" | "id">): string {
  return `${item.scope}:${item.projectCwd ?? ""}:${item.id}`;
}

export function mergeMemoryItems(groups: readonly (readonly MemoryItem[])[]): MemoryItem[] {
  const seen = new Set<string>();
  const out: MemoryItem[] = [];
  for (const list of groups) {
    for (const item of list) {
      const key = memoryItemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

export function collectAvailableHosts(items: readonly MemoryItem[]): readonly [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const host = item.host?.trim();
    if (!host) continue;
    counts.set(host, (counts.get(host) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function filterScopedMemoryItems(
  items: readonly MemoryItem[],
  hostFilter: string,
  searchQuery: string,
): MemoryItem[] {
  const q = searchQuery.trim().toLowerCase();
  return items.filter((m) => {
    if (hostFilter !== "all" && (m.host?.trim() ?? "") !== hostFilter) return false;
    if (!q) return true;
    return (
      m.title.toLowerCase().includes(q) ||
      m.content.toLowerCase().includes(q) ||
      (m.host?.toLowerCase().includes(q) ?? false)
    );
  });
}

export function memoryTypeLabel(type: MemoryProposalType | undefined, zh: boolean): string | null {
  switch (type) {
    case "user":
      return zh ? "用户偏好" : "User";
    case "feedback":
      return zh ? "协作反馈" : "Feedback";
    case "project":
      return zh ? "项目事实" : "Project";
    case "reference":
      return zh ? "环境参考" : "Reference";
    default:
      return null;
  }
}

/**
 * Single hairline-separated entry row inside SharedMemoryPane.
 * Displays optional category badge, reference `host` tag (clickable to filter),
 * user-edit protection badge, inline edit form, and two-step delete confirmation.
 */
export function SharedMemoryItemRow(props: SharedMemoryItemRowProps) {
  const isZh = () => language() === "zh";
  const stats = () =>
    textStats(props.editing ? props.editContent : props.item.content, "keep");
  const typeLabel = () => memoryTypeLabel(props.item.type, isZh());
  const hostValue = () => props.item.host?.trim() || "";
  const isLocked = () => props.locked ?? Boolean((props.item as { locked?: boolean }).locked);

  return (
    <View
      testID={`memory-item-${props.item.id}`}
      style={{
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        gap: 6,
      }}
    >
      <If when={props.editing}>
        <View style={{ gap: 8 }}>
          <Input
            testID={`memory-item-edit-title-${props.item.id}`}
            value={props.editTitle}
            onChange={(e) => props.onEditTitleChange(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={{ ...fieldStyle({ density: "compact", tone: "surface" }), fontWeight: "600" }}
          />
          <Input
            testID={`memory-item-edit-content-${props.item.id}`}
            multiline={true}
            value={props.editContent}
            onChange={(e) => props.onEditContentChange(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 72, lineHeight: 20 }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text
              testID={`memory-item-stats-${props.item.id}`}
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: palette().inkSubtle,
              }}
            >
              {isZh()
                ? `${stats().lines} 行 · ${stats().chars} 字`
                : `${stats().lines} lines · ${stats().chars} chars`}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <V2Button
                testID={`memory-item-edit-cancel-${props.item.id}`}
                variant="ghost"
                size="xs"
                onPress={props.onCancelEdit}
              >
                {isZh() ? "取消" : "Cancel"}
              </V2Button>
              <V2Button
                testID={`memory-item-edit-save-${props.item.id}`}
                variant="secondary"
                size="xs"
                disabled={props.busy}
                busy={props.busy}
                onPress={props.onSaveEdit}
              >
                {isZh() ? "保存" : "Save"}
              </V2Button>
            </View>
          </View>
        </View>
      </If>

      <If when={!props.editing}>
        <View style={{ gap: 6 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: "600",
                  color: palette().ink,
                  flexShrink: 1,
                }}
              >
                {props.item.title}
              </Text>
              <If when={Boolean(typeLabel())}>
                <MetaTag
                  testID={`memory-item-type-${props.item.id}`}
                  tone={props.item.type === "reference" ? "accent" : "default"}
                >
                  {typeLabel() ?? ""}
                </MetaTag>
              </If>
              <If when={Boolean(hostValue())}>
                <MetaTag
                  testID={`memory-item-host-${props.item.id}`}
                  tone="accent"
                  onPress={
                    props.onSelectHostFilter
                      ? () => props.onSelectHostFilter?.(hostValue())
                      : undefined
                  }
                >
                  {`@${hostValue()}`}
                </MetaTag>
              </If>
              <If when={isLocked()}>
                <MetaTag testID={`memory-item-locked-${props.item.id}`} tone="warn">
                  {isZh() ? "已加锁" : "Locked"}
                </MetaTag>
              </If>
              <If when={Boolean(props.item.editedByUser)}>
                <MetaTag testID={`memory-item-protected-${props.item.id}`} tone="warn">
                  {isZh() ? "手改保护" : "User-edited"}
                </MetaTag>
              </If>
              <Text
                testID={`memory-item-stats-${props.item.id}`}
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  color: palette().inkSubtle,
                }}
              >
                {isZh()
                  ? `${stats().lines} 行 · ${stats().chars} 字`
                  : `${stats().lines} lines · ${stats().chars} chars`}
              </Text>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <If when={!props.confirmingDelete}>
                <V2Button
                  testID={`memory-item-edit-${props.item.id}`}
                  variant="ghost"
                  size="xs"
                  onPress={props.onStartEdit}
                >
                  {isZh() ? "编辑" : "Edit"}
                </V2Button>
                <V2Button
                  testID={`memory-item-delete-${props.item.id}`}
                  variant="ghost"
                  size="xs"
                  disabled={props.busy}
                  onPress={props.onRequestDelete}
                >
                  {isZh() ? "删除" : "Delete"}
                </V2Button>
              </If>
              <If when={props.confirmingDelete}>
                <V2Button
                  testID={`memory-item-delete-confirm-${props.item.id}`}
                  variant="destructive"
                  size="xs"
                  disabled={props.busy}
                  busy={props.busy}
                  onPress={props.onConfirmDelete}
                >
                  {isZh() ? "确认删除" : "Confirm"}
                </V2Button>
                <V2Button
                  testID={`memory-item-delete-cancel-${props.item.id}`}
                  variant="ghost"
                  size="xs"
                  disabled={props.busy}
                  onPress={props.onCancelDelete}
                >
                  {isZh() ? "取消" : "Cancel"}
                </V2Button>
              </If>
            </View>
          </View>

          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              lineHeight: 20,
              color: palette().inkMuted,
            }}
          >
            {props.item.content}
          </Text>
        </View>
      </If>
    </View>
  );
}
