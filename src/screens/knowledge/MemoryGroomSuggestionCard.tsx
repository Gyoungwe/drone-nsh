import { computed, linkedSignal, Text, View } from "nsh";
import { DiffView } from "nsh/base";
import type { MemoryGroomAction, MemoryGroomSuggestion } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, Segmented, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { computeLineDiff } from "./DiffPreviewCard";
import { looksLikeUnifiedDiff, parseUnifiedDiffRows } from "./kb-diff-markdown-model";
import { KbMarkdownDiffView } from "./KbMarkdownDiffView";
import { memoryTypeLabel } from "./SharedMemoryItemRow";
import { kt } from "./strings";

export interface GroomItemError {
  readonly conflict: boolean;
  readonly text: string;
}

export interface MemoryGroomSuggestionCardProps {
  readonly suggestion: MemoryGroomSuggestion;
  readonly applying: boolean;
  readonly anyApplying: boolean;
  readonly error?: GroomItemError;
  readonly onApply: () => void;
  readonly onDismiss: () => void;
  readonly onRefreshPreview: () => void;
}

function actionLabel(action: MemoryGroomAction, zh: boolean): string {
  switch (action) {
    case "merge":
      return zh ? "合并" : "Merge";
    case "supersede":
      return zh ? "取代" : "Supersede";
    case "compress":
      return zh ? "压缩" : "Compress";
  }
}

function actionTone(action: MemoryGroomAction): "accent" | "warn" | "default" {
  if (action === "merge") return "accent";
  if (action === "supersede") return "warn";
  return "default";
}

/**
 * Single suggestion card inside MemoryGroomModal:
 * Displays action badge, reason, affected entries, before/after line diff,
 * user-edit protection guard, concurrent conflict banner, and Apply / Dismiss controls.
 */
export function MemoryGroomSuggestionCard(props: MemoryGroomSuggestionCardProps) {
  const isZh = () => language() === "zh";
  const diffMode = linkedSignal<"rendered" | "raw">(() => {
    void props.suggestion.id;
    return "rendered";
  });
  const item = () => props.suggestion;
  const diff = computed(() => {
    const before = item().before ?? "";
    const after = item().after ?? "";
    return before.trim().length === 0 && looksLikeUnifiedDiff(after)
      ? parseUnifiedDiffRows(after)
      : computeLineDiff(before, after);
  });
  const typeText = () => memoryTypeLabel(item().type, isZh());
  const affectedText = () =>
    (item().affectedFiles.length > 0 ? item().affectedFiles : item().affectedIds).join(", ");

  return (
    <View
      testID={`groom-item-${item().id}`}
      style={{
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <MetaTag testID={`groom-action-${item().id}`} tone={actionTone(item().action)}>
          {actionLabel(item().action, isZh())}
        </MetaTag>
        <Text
          style={{
            flex: 1,
            minWidth: 120,
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: "600",
            color: palette().ink,
          }}
        >
          {item().title}
        </Text>
        <If when={Boolean(typeText())}>
          <MetaTag tone="default">{typeText() ?? ""}</MetaTag>
        </If>
        <If when={Boolean(item().host?.trim())}>
          <MetaTag tone="accent">{`@${item().host?.trim() ?? ""}`}</MetaTag>
        </If>
        <If when={item().userProtected}>
          <MetaTag testID={`groom-protected-${item().id}`} tone="warn">
            {isZh() ? "用户手改保护" : "User-edited protected"}
          </MetaTag>
        </If>
      </View>

      <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>
        {item().reason}
      </Text>

      <If when={Boolean(affectedText())}>
        <Text
          testID={`groom-affected-${item().id}`}
          style={{
            fontSize: 11,
            fontFamily: "monospace",
            color: palette().inkSubtle,
          }}
        >
          {`${isZh() ? "受影响条目" : "Affected"} · ${affectedText()}`}
        </Text>
      </If>

      {/* Before / After Diff Preview */}
      <View
        testID={`groom-diff-${item().id}`}
        style={{
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().canvas,
          padding: SPACE.sm,
          gap: SPACE.sm,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end" }}>
          <Segmented<"rendered" | "raw">
            testID={`groom-diff-mode-${item().id}`}
            size="sm"
            label={kt("kb.diffTitle")}
            value={diffMode()}
            onChange={(next) => diffMode.set(next)}
            options={[
              { value: "rendered", label: kt("kb.diffModeRendered"), testID: `groom-diff-rendered-${item().id}` },
              { value: "raw", label: kt("kb.diffModeRaw"), testID: `groom-diff-raw-${item().id}` },
            ]}
          />
        </View>
        <If when={diffMode() === "rendered"}>
          <KbMarkdownDiffView
            testID={`groom-diff-md-${item().id}`}
            before={item().before ?? ""}
            after={item().after ?? ""}
            embedded={true}
            onSwitchToRaw={() => diffMode.set("raw")}
          />
        </If>
        <If when={diffMode() === "raw" && !diff().truncated}>
          <View style={{ gap: SPACE.xxs }}>
            <Each of={diff().rows} key={(r) => r.id}>
              {(row) => {
                const p = () => palette();
                const bg = () =>
                  row().kind === "add"
                    ? p().okSurface
                    : row().kind === "del"
                      ? p().destructiveSurface
                      : "transparent";
                const prefix = () =>
                  row().kind === "add" ? "+" : row().kind === "del" ? "-" : " ";
                const prefixColor = () =>
                  row().kind === "add"
                    ? p().ok
                    : row().kind === "del"
                      ? p().destructive
                      : p().inkSubtle;
                return (
                  <View
                    style={{
                      flexDirection: "row",
                      paddingHorizontal: SPACE.sm,
                      paddingVertical: SPACE.xxs,
                      backgroundColor: bg(),
                      gap: SPACE.smOptical,
                    }}
                  >
                    <Text style={{ width: 10, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: prefixColor() }}>
                      {prefix()}
                    </Text>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        fontFamily: "monospace",
                        color: row().kind === "context" ? p().inkMuted : p().ink,
                      }}
                    >
                      {row().text}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
        <If when={diffMode() === "raw" && Boolean(diff().truncated)}>
          <DiffView
            testID={`groom-diff-native-${item().id}`}
            oldValue={item().before ?? ""}
            newValue={item().after ?? ""}
            language="markdown"
            layout="split"
            inline="word"
            lineNumbers={true}
            softWrap={true}
            style={{ height: 220, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border }}
          />
        </If>
      </View>

      <If when={item().userProtected}>
        <InlineBanner
          testID={`groom-protected-note-${item().id}`}
          tone="warn"
          title={isZh() ? "受用户手改保护，已禁止覆写" : "Protected from overwrite"}
        >
          {isZh()
            ? "该建议涉及您手动编辑过的条目，系统已锁定保护，仅可忽略或前往列表手动调整。"
            : "Contains manually edited entries. Dismiss or edit manually in the memory list."}
        </InlineBanner>
      </If>

      <If when={Boolean(props.error)}>
        <InlineBanner
          testID={`groom-error-${item().id}`}
          tone={props.error?.conflict ? "warn" : "err"}
          title={
            props.error?.conflict
              ? isZh() ? "并发修改冲突" : "Concurrent Modification Conflict"
              : isZh() ? "采纳失败" : "Apply Failed"
          }
          actions={
            props.error?.conflict ? (
              <V2Button
                testID={`groom-conflict-refresh-${item().id}`}
                variant="secondary"
                size="xs"
                disabled={props.anyApplying}
                onPress={props.onRefreshPreview}
              >
                {isZh() ? "重新预览" : "Refresh"}
              </V2Button>
            ) : undefined
          }
        >
          {props.error?.text ?? ""}
        </InlineBanner>
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
        <V2Button
          testID={`groom-dismiss-${item().id}`}
          variant="ghost"
          size="xs"
          disabled={props.applying}
          onPress={props.onDismiss}
        >
          {isZh() ? "忽略" : "Dismiss"}
        </V2Button>
        <V2Button
          testID={`groom-apply-${item().id}`}
          variant="primary"
          size="xs"
          disabled={item().userProtected || props.anyApplying}
          busy={props.applying}
          onPress={props.onApply}
        >
          {isZh() ? "采纳此项" : "Apply"}
        </V2Button>
      </View>
    </View>
  );
}
