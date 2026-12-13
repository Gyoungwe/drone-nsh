import { effect, signal, Text, View } from "nsh";
import type {
  KnowledgeProposal,
  KnowledgeProposalPreview,
  ResolveKnowledgeProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { InlineBanner, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export interface KnowledgeProposalCardProps {
  proposal: KnowledgeProposal;
  defaultPreviewOpen?: boolean;
  onPreview?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  onResolve?: (
    id: string,
    decision: "accept" | "reject",
    options?: ResolveKnowledgeProposalOptions,
  ) => Promise<boolean> | void;
}

interface ParsedDiffLine {
  readonly id: string;
  readonly kind: "add" | "del" | "hunk" | "meta" | "context";
  readonly text: string;
}

function parseUnifiedDiff(diffText: string): {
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
    } else if (
      !inHunk &&
      (line.startsWith("+++ ") || line.startsWith("--- ") || line === "+++" || line === "---")
    ) {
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

/**
 * Minimalist Paper Light Wiki/Knowledge proposal card for the right rail inbox.
 * Renders pure `<Text>` diff lines (zero HTML/WebView injection risk) with explicit
 * `proposalHash` + `projectCwd` passthrough on accept/reject.
 */
export function KnowledgeProposalCard(props: KnowledgeProposalCardProps) {
  const zh = () => language() === "zh";
  const previewOpen = signal(false);
  const loadingPreview = signal(false);
  const previewData = signal<KnowledgeProposalPreview | null>(null);
  const previewError = signal<string | null>(null);
  const resolvingDecision = signal<"accept" | "reject" | null>(null);

  const prop = () => props.proposal;
  const isBusy = () => resolvingDecision() !== null;
  let previewSeq = 0;
  let lastProposalKey = "";

  effect(() => {
    const p = prop();
    const key = `${p.id}:${p.proposalHash}`;
    if (lastProposalKey && key !== lastProposalKey) {
      previewSeq += 1;
      previewData.set(null);
      previewError.set(null);
    }
    lastProposalKey = key;
  });

  const sourceLine = () => {
    const p = prop();
    const parts = [p.sourceProjectName, p.sourceSessionTitle].filter(
      (s): s is string => Boolean(s && s.trim()),
    );
    return parts.join(" · ");
  };

  const activeDiffText = () =>
    previewData()?.diffPreview ?? prop().diffPreview ?? "";

  const parsedDiff = () => parseUnifiedDiff(activeDiffText());

  const activeReviewSummary = () =>
    previewData()?.modelReviewSummary ?? prop().modelReviewSummary;

  const handleTogglePreview = async () => {
    if (previewOpen()) {
      previewSeq += 1;
      previewOpen.set(false);
      return;
    }
    previewOpen.set(true);
    previewError.set(null);
    if (!props.onPreview) return;

    const current = prop();
    const seq = ++previewSeq;
    loadingPreview.set(true);
    try {
      const res = await props.onPreview(current.id, current.sourceProjectCwd);
      if (seq !== previewSeq || prop().id !== current.id) return;
      previewData.set(res);
    } catch (err) {
      if (seq !== previewSeq || prop().id !== current.id) return;
      previewError.set(
        actionError(
          err,
          "无法加载该知识提案的完整变更预览，请重试。",
          "Could not load proposal diff preview. Please try again.",
        ),
      );
    } finally {
      if (seq === previewSeq) loadingPreview.set(false);
    }
  };

  const handleResolve = async (decision: "accept" | "reject") => {
    if (isBusy() || !props.onResolve) return;
    const current = prop();
    const cached = previewData();
    const hash = cached?.id === current.id ? cached.proposalHash : current.proposalHash;
    resolvingDecision.set(decision);
    try {
      const ok = await props.onResolve(current.id, decision, {
        proposalHash: hash,
        projectCwd: current.sourceProjectCwd,
      });
      if (ok === false) {
        previewSeq += 1;
        previewData.set(null);
      }
    } finally {
      resolvingDecision.set(null);
    }
  };

  let didAutoPreview = false;
  effect(() => {
    if (props.defaultPreviewOpen && !didAutoPreview) {
      didAutoPreview = true;
      void handleTogglePreview();
    }
  });

  return (
    <View
      testID={`wiki-proposal-${prop().id}`}
      style={{
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        gap: 7,
      }}
    >
      {/* Header: Title + Kind Badge */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <Text
          style={{
            flex: 1,
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: "600",
            color: palette().ink,
            lineHeight: 19,
          }}
        >
          {prop().title}
        </Text>
        <MetaTag
          testID={`wiki-proposal-kind-${prop().id}`}
          tone={prop().kind === "create" ? "accent" : "default"}
        >
          {prop().kind === "create"
            ? shellStr("inspector.kbWikiKindCreate")
            : shellStr("inspector.kbWikiKindUpdate")}
        </MetaTag>
      </View>

      {/* Target Path */}
      <Text
        testID={`wiki-proposal-path-${prop().id}`}
        style={{
          fontSize: 11,
          color: palette().inkSubtle,
          fontVariant: [...TYPOGRAPHY.tabularNums],
        }}
      >
        {prop().targetPath}
      </Text>

      {/* Chinese Summary (clean left hairline, zero nested card box) */}
      <View
        style={{
          paddingLeft: 8,
          borderLeftWidth: 2,
          borderLeftColor: prop().kind === "create" ? palette().ok : palette().primary,
        }}
      >
        <Text style={{ fontSize: 12, lineHeight: 18, color: palette().inkMuted }}>
          {prop().summary}
        </Text>
      </View>

      {/* Source Project / Session */}
      <If when={sourceLine().length > 0}>
        <Text
          style={{
            fontSize: 11,
            lineHeight: 16,
            color: palette().inkSubtle,
          }}
        >
          {`${shellStr("inspector.kbProposalSource")} · ${sourceLine()}`}
        </Text>
      </If>

      {/* Model Pre-Review Hint */}
      <If when={Boolean(activeReviewSummary())}>
        <View
          testID={`wiki-proposal-review-${prop().id}`}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
          }}
        >
          <Text style={{ fontSize: 11, lineHeight: 16, color: palette().inkMuted }}>
            {`${shellStr("inspector.kbWikiModelReview")} · ${activeReviewSummary() ?? ""}`}
          </Text>
        </View>
      </If>

      {/* Collapsible Diff Preview */}
      <If when={previewOpen()}>
        <View
          testID={`wiki-proposal-diff-${prop().id}`}
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 8,
            gap: 6,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink }}>
              {zh() ? "变更 Diff 预览" : "Diff Preview"}
            </Text>
            <If when={!loadingPreview() && activeDiffText().length > 0}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text
                  testID={`wiki-proposal-diff-added-${prop().id}`}
                  style={{
                    fontSize: 11,
                    fontWeight: "600",
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().ok,
                  }}
                >
                  {`+${parsedDiff().added}`}
                </Text>
                <Text
                  testID={`wiki-proposal-diff-removed-${prop().id}`}
                  style={{
                    fontSize: 11,
                    fontWeight: "600",
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().destructive,
                  }}
                >
                  {`-${parsedDiff().removed}`}
                </Text>
              </View>
            </If>
          </View>

          <If when={loadingPreview()}>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {shellStr("inspector.kbWikiLoadingPreview")}
            </Text>
          </If>

          <If when={Boolean(previewError())}>
            <InlineBanner
              testID={`wiki-proposal-preview-error-${prop().id}`}
              tone="err"
              title={zh() ? "预览加载失败" : "Preview Failed"}
            >
              {previewError() ?? ""}
            </InlineBanner>
          </If>

          <If when={(previewData()?.warnings?.length ?? 0) > 0}>
            <InlineBanner
              testID={`wiki-proposal-warnings-${prop().id}`}
              tone="warn"
              title={zh() ? "变更提示" : "Warnings"}
            >
              {(previewData()?.warnings ?? []).join("；")}
            </InlineBanner>
          </If>

          <If when={!loadingPreview() && parsedDiff().lines.length > 0}>
            <View
              style={{
                borderRadius: RADIUS.control,
                backgroundColor: palette().canvas,
                paddingVertical: 4,
                gap: 1,
              }}
            >
              <Each of={parsedDiff().lines} key={(line) => line.id}>
                {(line) => {
                  const p = () => palette();
                  const kind = () => line().kind;
                  const bg = () =>
                    kind() === "add"
                      ? p().okSurface
                      : kind() === "del"
                        ? p().destructiveSurface
                        : kind() === "hunk"
                          ? p().surfaceSubtle
                          : "transparent";
                  const fg = () =>
                    kind() === "add"
                      ? p().ok
                      : kind() === "del"
                        ? p().destructive
                        : kind() === "hunk" || kind() === "meta"
                          ? p().inkSubtle
                          : p().inkMuted;

                  return (
                    <View
                      style={{
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        backgroundColor: bg(),
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          lineHeight: 16,
                          color: fg(),
                        }}
                      >
                        {line().text.length > 0 ? line().text : " "}
                      </Text>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>
      </If>

      {/* Action Bar */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
        <V2Button
          testID={`wiki-proposal-preview-${prop().id}`}
          variant="secondary"
          size="xs"
          disabled={loadingPreview()}
          onPress={() => void handleTogglePreview()}
        >
          {previewOpen()
            ? shellStr("inspector.kbWikiHidePreview")
            : shellStr("inspector.kbWikiPreview")}
        </V2Button>
        <V2Button
          testID={`wiki-proposal-accept-${prop().id}`}
          variant="primary"
          size="xs"
          disabled={isBusy()}
          busy={resolvingDecision() === "accept"}
          onPress={() => void handleResolve("accept")}
        >
          {resolvingDecision() === "accept"
            ? shellStr("inspector.kbWikiAccepting")
            : shellStr("inspector.kbWikiAccept")}
        </V2Button>
        <V2Button
          testID={`wiki-proposal-reject-${prop().id}`}
          variant="ghost"
          size="xs"
          disabled={isBusy()}
          onPress={() => void handleResolve("reject")}
        >
          {shellStr("inspector.kbWikiReject")}
        </V2Button>
      </View>
    </View>
  );
}
