import { Text, View } from "nsh";
import { language } from "../../i18n";
import { InlineBanner } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

interface ParsedDiffLine {
  readonly id: string;
  readonly kind: "add" | "del" | "hunk" | "meta" | "context";
  readonly text: string;
}

export function parseUnifiedDiff(diffText: string): {
  lines: readonly ParsedDiffLine[];
  added: number;
  removed: number;
} {
  const raw = diffText ? diffText.split("\n") : [];
  const lines: ParsedDiffLine[] = [];
  let added = 0;
  let removed = 0;
  let inHunk = false;
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i] ?? "";
    let kind: ParsedDiffLine["kind"] = "context";
    if (line.startsWith("@@")) {
      kind = "hunk";
      inHunk = true;
    } else if (!inHunk && (line.startsWith("+++ ") || line.startsWith("--- ") || line === "+++" || line === "---")) {
      kind = "meta";
    } else if (line.startsWith("+")) {
      kind = "add";
      added++;
    } else if (line.startsWith("-")) {
      kind = "del";
      removed++;
    }
    lines.push({ id: `dl-${i}`, kind, text: line });
  }
  return { lines, added, removed };
}

export interface KnowledgeProposalDiffProps {
  readonly proposalId: string;
  readonly diffText: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly warnings: readonly string[];
}

/** Borderless warm-paper unified diff preview for KnowledgeProposalCard. */
export function KnowledgeProposalDiff(props: KnowledgeProposalDiffProps) {
  const zh = () => language() === "zh";
  const parsed = () => parseUnifiedDiff(props.diffText);

  return (
    <View
      testID={`wiki-proposal-diff-${props.proposalId}`}
      style={{
        borderRadius: RADIUS.control,
        backgroundColor: palette().paperTint,
        padding: 8,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "变更 Diff 预览" : "Diff Preview"}
        </Text>
        <If when={!props.loading && props.diffText.length > 0}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text
              testID={`wiki-proposal-diff-added-${props.proposalId}`}
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().ok }}
            >
              {`+${parsed().added}`}
            </Text>
            <Text
              testID={`wiki-proposal-diff-removed-${props.proposalId}`}
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().destructive }}
            >
              {`-${parsed().removed}`}
            </Text>
          </View>
        </If>
      </View>

      <If when={props.loading}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
          {shellStr("inspector.kbWikiLoadingPreview")}
        </Text>
      </If>

      <If when={Boolean(props.error)}>
        <InlineBanner
          testID={`wiki-proposal-preview-error-${props.proposalId}`}
          tone="err"
          title={zh() ? "预览加载失败" : "Preview Failed"}
        >
          {props.error ?? ""}
        </InlineBanner>
      </If>

      <If when={props.warnings.length > 0}>
        <InlineBanner
          testID={`wiki-proposal-warnings-${props.proposalId}`}
          tone="warn"
          title={zh() ? "变更提示" : "Warnings"}
        >
          {props.warnings.join("；")}
        </InlineBanner>
      </If>

      <If when={!props.loading && parsed().lines.length > 0}>
        <View style={{ borderRadius: RADIUS.tag, backgroundColor: palette().canvas, paddingVertical: 4, gap: 1 }}>
          <Each of={parsed().lines} key={(line) => line.id}>
            {(line) => {
              const p = () => palette();
              const kind = () => line().kind;
              const bg = () =>
                kind() === "add" ? p().okSurface
                  : kind() === "del" ? p().destructiveSurface
                    : kind() === "hunk" ? p().surfaceSubtle
                      : "transparent";
              const fg = () =>
                kind() === "add" ? p().ok
                  : kind() === "del" ? p().destructive
                    : kind() === "hunk" || kind() === "meta" ? p().inkSubtle
                      : p().inkMuted;

              return (
                <View style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: bg() }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: fg() }}>
                    {line().text.length > 0 ? line().text : " "}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}
