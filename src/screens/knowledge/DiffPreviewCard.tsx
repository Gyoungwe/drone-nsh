import { computed, linkedSignal, Scroll, Text, View } from "nsh";
import { DiffView } from "nsh/base";
import { language } from "../../i18n";
import { MetaTag, Segmented, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  buildMarkdownDiffModel,
  looksLikeUnifiedDiff,
  parseUnifiedDiffRows,
} from "./kb-diff-markdown-model";
import { KbMarkdownDiffView } from "./KbMarkdownDiffView";
import { kt } from "./strings";

export const MAX_LINE_DIFF_LINES = 400;
export const MAX_LINE_DIFF_CELLS = 120_000;

export interface DiffLineRow {
  readonly id: string;
  readonly kind: "context" | "add" | "del";
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly text: string;
}

export interface ComputedDiff {
  readonly rows: readonly DiffLineRow[];
  readonly added: number;
  readonly removed: number;
  readonly truncated?: boolean;
}

/** LCS-based line diff with accurate old/new line numbers and O(mn) large-file guard. */
export function computeLineDiff(before: string, after: string): ComputedDiff {
  if (before === after) {
    return { rows: [], added: 0, removed: 0, truncated: false };
  }
  const a = before.length === 0 ? [] : before.split("\n");
  const b = after.length === 0 ? [] : after.split("\n");
  const m = a.length;
  const n = b.length;
  if (m > MAX_LINE_DIFF_LINES || n > MAX_LINE_DIFF_LINES || m * n > MAX_LINE_DIFF_CELLS) {
    let prefix = 0;
    const minLen = Math.min(m, n);
    while (prefix < minLen && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (suffix < minLen - prefix && a[m - 1 - suffix] === b[n - 1 - suffix]) suffix++;
    return {
      rows: [],
      added: Math.max(0, n - prefix - suffix),
      removed: Math.max(0, m - prefix - suffix),
      truncated: true,
    };
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows: DiffLineRow[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let seq = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      rows.push({ id: `c-${seq++}`, kind: "context", oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ id: `d-${seq++}`, kind: "del", oldLine: i + 1, newLine: null, text: a[i] });
      removed++;
      i++;
    } else {
      rows.push({ id: `a-${seq++}`, kind: "add", oldLine: null, newLine: j + 1, text: b[j] });
      added++;
      j++;
    }
  }
  while (i < m) {
    rows.push({ id: `d-${seq++}`, kind: "del", oldLine: i + 1, newLine: null, text: a[i++] });
    removed++;
  }
  while (j < n) {
    rows.push({ id: `a-${seq++}`, kind: "add", oldLine: null, newLine: j + 1, text: b[j++] });
    added++;
  }
  return { rows, added, removed, truncated: false };
}

export interface DiffPreviewCardProps {
  path: string;
  subtitle?: string;
  before: string;
  after: string;
  applying?: boolean;
  applyLabel?: string;
  resetLabel?: string;
  onApply: () => void;
  onReset: () => void;
  testID?: string;
}

type DiffRenderMode = "rendered" | "raw";

/** Semantic Diff preview card with default Rich Markdown Diff view and one-click Raw Diff toggle. */
export function DiffPreviewCard(props: DiffPreviewCardProps) {
  const mode = linkedSignal<DiffRenderMode>(() => {
    void props.path;
    return "rendered";
  });
  const isRawUnifiedInput = computed(
    () => props.before.trim().length === 0 && looksLikeUnifiedDiff(props.after),
  );
  const diff = computed<ComputedDiff>(() =>
    isRawUnifiedInput()
      ? parseUnifiedDiffRows(props.after)
      : computeLineDiff(props.before, props.after),
  );
  const mdModel = computed(() => buildMarkdownDiffModel(props.before, props.after));
  const hasChanges = computed(
    () => Boolean(diff().truncated) || diff().added > 0 || diff().removed > 0 || mdModel().hasChanges,
  );

  return (
    <View
      testID={props.testID ?? "diff-preview-card"}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 12,
        gap: 10,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingBottom: 8,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flexShrink: 0 }}>
            {kt("kb.diffTitle")}
          </Text>
          <If when={Boolean(props.subtitle)}>
            <Text testID="diff-header-subtitle" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {props.subtitle ?? ""}
            </Text>
          </If>
          <MetaTag truncate>{props.path}</MetaTag>
          <If when={Boolean(diff().truncated)}>
            <MetaTag testID="diff-truncated-badge" tone="warn">
              {language() === "zh" ? "大文档已折叠" : "Large diff"}
            </MetaTag>
          </If>
          <If when={!diff().truncated}>
            <Text
              testID="diff-added-count"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: palette().ok,
                flexShrink: 0,
              }}
            >
              {kt("kb.diffAdded", { count: diff().added })}
            </Text>
            <Text
              testID="diff-removed-count"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: palette().destructive,
                flexShrink: 0,
              }}
            >
              {kt("kb.diffRemoved", { count: diff().removed })}
            </Text>
          </If>
        </View>

        <Segmented<DiffRenderMode>
          testID="diff-mode-segmented"
          size="sm"
          label={kt("kb.diffTitle")}
          value={mode()}
          onChange={(next) => mode.set(next)}
          options={[
            { value: "rendered", label: kt("kb.diffModeRendered"), testID: "diff-mode-rendered" },
            { value: "raw", label: kt("kb.diffModeRaw"), testID: "diff-mode-raw" },
          ]}
        />
      </View>

      <If when={!hasChanges()}>
        <View style={{ paddingVertical: 28, alignItems: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {kt("kb.diffNoChanges")}
          </Text>
        </View>
      </If>

      <If when={hasChanges() && mode() === "rendered"}>
        <KbMarkdownDiffView
          before={props.before}
          after={props.after}
          model={mdModel()}
          onSwitchToRaw={() => mode.set("raw")}
        />
      </If>

      <If when={hasChanges() && mode() === "raw" && !diff().truncated}>
        <Scroll
          testID="diff-unified-scroll"
          style={{
            flex: 1,
            minHeight: 220,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
          }}
          contentStyle={{ paddingVertical: SPACE.smOptical }}
        >
          <Each of={diff().rows} key={(row) => row.id}>
            {(row) => {
              const p = () => palette();
              const bg = () =>
                row().kind === "add"
                  ? p().okSurface
                  : row().kind === "del"
                    ? p().destructiveSurface
                    : "transparent";
              const prefix = () => (row().kind === "add" ? "+" : row().kind === "del" ? "-" : " ");
              const prefixColor = () =>
                row().kind === "add" ? p().ok : row().kind === "del" ? p().destructive : p().inkSubtle;
              const numStyle = () => ({
                width: 26,
                fontSize: 11,
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: p().inkSubtle,
                textAlign: "right" as const,
              });

              return (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    paddingHorizontal: SPACE.mdOptical,
                    paddingVertical: SPACE.xs,
                    backgroundColor: bg(),
                    gap: SPACE.sm,
                  }}
                >
                  <Text style={numStyle()}>{row().oldLine !== null ? String(row().oldLine) : ""}</Text>
                  <Text style={numStyle()}>{row().newLine !== null ? String(row().newLine) : ""}</Text>
                  <Text style={{ width: 12, fontSize: 12, fontWeight: "600", color: prefixColor() }}>
                    {prefix()}
                  </Text>
                  <Text style={{ flex: 1, fontSize: 12, color: row().kind === "context" ? p().inkMuted : p().ink }}>
                    {row().text}
                  </Text>
                </View>
              );
            }}
          </Each>
        </Scroll>
      </If>

      <If when={hasChanges() && mode() === "raw" && Boolean(diff().truncated)}>
        <Text
          testID="diff-large-file-fallback"
          style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, paddingHorizontal: SPACE.xs }}
        >
          {language() === "zh"
            ? "文档较长，已自动切换至原生对比视图以保持流畅。"
            : "Large note detected. Switched to native diff view for smooth scrolling."}
        </Text>
        <DiffView
          testID="diff-native-view"
          oldValue={props.before}
          newValue={props.after}
          language="markdown"
          layout="split"
          inline="word"
          lineNumbers={true}
          softWrap={true}
          style={{ flex: 1, minHeight: 220, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border }}
        />
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
        <V2Button
          variant="ghost"
          size="sm"
          disabled={!hasChanges() || props.applying}
          testID="diff-reset-btn"
          onPress={props.onReset}
        >
          {props.resetLabel ?? kt("kb.btnReset")}
        </V2Button>
        <V2Button
          variant="primary"
          size="sm"
          disabled={!hasChanges() || props.applying}
          busy={props.applying}
          testID="diff-apply-btn"
          onPress={props.onApply}
        >
          {props.applying ? kt("kb.btnApplying") : (props.applyLabel ?? kt("kb.btnApply"))}
        </V2Button>
      </View>
    </View>
  );
}
