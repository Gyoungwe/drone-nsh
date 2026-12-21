import { effect, signal, Text, View } from "nsh";
import type {
  KnowledgeProposal,
  KnowledgeProposalPreview,
  ResolveKnowledgeProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { KnowledgeProposalDiff } from "./KnowledgeProposalDiff";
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

/**
 * Quire warm-paper Wiki/Knowledge proposal row for the right rail inbox:
 * Borderless hairline row, single primary CTA (accept), ghost secondary actions,
 * and right-aligned tabular-nums status/time metadata.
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
    return [p.sourceProjectName, p.sourceSessionTitle].filter((s): s is string => Boolean(s && s.trim())).join(" · ");
  };
  const activeDiffText = () => previewData()?.diffPreview ?? prop().diffPreview ?? "";
  const activeReviewSummary = () => previewData()?.modelReviewSummary ?? prop().modelReviewSummary;
  const statusInfo = () => {
    const st = prop().status;
    if (st === "applied") return { label: zh() ? "已采纳" : "Accepted", color: palette().ok };
    if (st === "rejected") return { label: zh() ? "已忽略" : "Dismissed", color: palette().inkSubtle };
    return { label: zh() ? "待审" : "Pending", color: palette().accent };
  };
  const compactTime = () => {
    const ts = Date.parse(prop().createdAt ?? "");
    if (!Number.isFinite(ts)) return "";
    const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
    if (diffMin < 1) return zh() ? "刚刚" : "now";
    if (diffMin < 60) return `${diffMin}m`;
    const diffH = Math.floor(diffMin / 60);
    return diffH < 24 ? `${diffH}h` : `${Math.floor(diffH / 24)}d`;
  };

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
        actionError(err, "无法加载该知识提案的完整变更预览，请重试。", "Could not load proposal diff preview. Please try again."),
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
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        gap: 7,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 6 }}>
        <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, lineHeight: 19 }}>
          {prop().title}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <MetaTag testID={`wiki-proposal-kind-${prop().id}`} tone={prop().kind === "create" ? "accent" : "default"}>
            {prop().kind === "create" ? shellStr("inspector.kbWikiKindCreate") : shellStr("inspector.kbWikiKindUpdate")}
          </MetaTag>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: statusInfo().color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {compactTime() ? `${statusInfo().label} · ${compactTime()}` : statusInfo().label}
          </Text>
        </View>
      </View>

      <Text
        testID={`wiki-proposal-path-${prop().id}`}
        style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}
      >
        {prop().targetPath}
      </Text>

      <View
        style={{
          paddingLeft: 8,
          borderLeftWidth: 2,
          borderLeftColor: prop().kind === "create" ? palette().ok : palette().accent,
        }}
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
          {prop().summary}
        </Text>
      </View>

      <If when={sourceLine().length > 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkSubtle }}>
          {`${shellStr("inspector.kbProposalSource")} · ${sourceLine()}`}
        </Text>
      </If>

      <If when={Boolean(activeReviewSummary())}>
        <View
          testID={`wiki-proposal-review-${prop().id}`}
          style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: RADIUS.control, backgroundColor: palette().paperTint }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkMuted }}>
            {`${shellStr("inspector.kbWikiModelReview")} · ${activeReviewSummary() ?? ""}`}
          </Text>
        </View>
      </If>

      <If when={previewOpen()}>
        <KnowledgeProposalDiff
          proposalId={prop().id}
          diffText={activeDiffText()}
          loading={loadingPreview()}
          error={previewError()}
          warnings={previewData()?.warnings ?? []}
        />
      </If>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
        <V2Button
          testID={`wiki-proposal-accept-${prop().id}`}
          variant="primary"
          size="xs"
          disabled={isBusy()}
          busy={resolvingDecision() === "accept"}
          onPress={() => void handleResolve("accept")}
        >
          {resolvingDecision() === "accept" ? shellStr("inspector.kbWikiAccepting") : shellStr("inspector.kbWikiAccept")}
        </V2Button>
        <V2Button
          testID={`wiki-proposal-preview-${prop().id}`}
          variant="ghost"
          size="xs"
          disabled={loadingPreview()}
          onPress={() => void handleTogglePreview()}
        >
          {previewOpen() ? shellStr("inspector.kbWikiHidePreview") : shellStr("inspector.kbWikiPreview")}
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
