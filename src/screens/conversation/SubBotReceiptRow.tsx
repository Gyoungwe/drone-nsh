import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { matchesProjectScope, normalizeScopePath } from "../../app/job-project-scope";
import type { ScientificVerdict, SubBotReceiptArtifact, SubagentHandoffSnapshot } from "../../client";
import { language } from "../../i18n";
import { ActionChip, MetaTag, StatusChip, V2Button, type StatusTone } from "../../primitives";
import { formatClock, formatDurationCompact } from "../../text";
import { assistantInsect, type InsectId, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { BotAvatar } from "../home/BotSelect";
import { safePreviewLinkUrl } from "../ops/doc-preview";
import { handoffStatusTone } from "./handoff";
import { MarkdownBody } from "./MarkdownBody";
import {
  resolveReceiptBody,
  resolveReceiptDisplayName,
  resolveReceiptSummary,
} from "./receipt-reducer";
import { ct } from "./strings";
import { receiptLabel } from "./turn";

export interface SubBotReceiptRowProps {
  readonly messageId: string;
  readonly handoff: SubagentHandoffSnapshot;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly cwd?: string;
  readonly projectRoot?: string;
  readonly onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
  readonly onOpenLink?: (url: string) => void;
  readonly onOpenAttachment?: (attachment: { path: string; name: string }) => void;
}

function statusDotColor(handoff: SubagentHandoffSnapshot): string {
  const receipt = handoff.receipt;
  if (receipt) {
    if (receipt.outcome === "failed" || receipt.outcome === "cancelled") {
      return palette().destructive;
    }
    if (
      receipt.outcome === "blocked" ||
      receipt.isUnreported ||
      (receipt.verdict && receipt.verdict !== "pass")
    ) {
      return palette().warn;
    }
    return palette().ok;
  }
  if (handoff.status === "failed") return palette().destructive;
  if (handoff.status === "blocked") return palette().warn;
  return palette().ok;
}

const ARTIFACT_CTRL_RE = /[\u0000-\u001f\u007f\p{Cf}]/u;
const ARTIFACT_URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ARTIFACT_WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;

/** Validate and resolve a receipt artifact path strictly within `cwd` (or enclosing `projectRoot`). */
export function resolveSafeReceiptArtifactPath(rawPath: string, cwd?: string, projectRoot?: string): string | null {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (!trimmed || ARTIFACT_CTRL_RE.test(trimmed)) return null;
  if (ARTIFACT_URI_SCHEME_RE.test(trimmed) && !ARTIFACT_WIN_DRIVE_RE.test(trimmed)) return null;
  const normCwd = normalizeScopePath(cwd);
  const normRoot = normalizeScopePath(projectRoot);
  const allowedRoot = normRoot && (!normCwd || matchesProjectScope(normCwd, normRoot)) ? normRoot : "";
  const isRooted = trimmed.startsWith("/") || ARTIFACT_WIN_DRIVE_RE.test(trimmed) || trimmed.startsWith("\\\\");
  const cleanRel = isRooted ? trimmed : trimmed.replace(/^(?:\.[\\/])+/, "");
  if (normCwd || allowedRoot) {
    const base = normCwd || allowedRoot;
    const candidate = isRooted ? cleanRel : `${base.replace(/\/+$/, "")}/${cleanRel.replace(/^\/+/, "")}`;
    const resolved = normalizeScopePath(candidate);
    if (!resolved) return null;
    if (normCwd && matchesProjectScope(resolved, normCwd)) return resolved;
    return allowedRoot && matchesProjectScope(resolved, allowedRoot) ? resolved : null;
  }
  if (isRooted || cleanRel.startsWith("~")) return null;
  const segments = cleanRel.replace(/\\/g, "/").split("/");
  if (segments.some((s) => s === "..")) return null;
  return segments.filter((s) => s && s !== ".").join("/") || null;
}

function artifactBaseName(rawPath: string): string {
  const parts = rawPath.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? rawPath;
}

function avatarInsect(botId?: string): InsectId {
  return botId ? assistantInsect(botId) : "dragonfly";
}

function scientificVerdictBadge(v: ScientificVerdict | undefined, zh: boolean): { tone: StatusTone; label: string } | null {
  if (v === "signal_detected") return { tone: "ok", label: zh ? "统计信号" : "Signal detected" };
  if (v === "no_signal_detected") return { tone: "idle", label: zh ? "无显著信号" : "No significant signal" };
  if (v === "not_tested") return { tone: "warn", label: zh ? "未做零检验" : "Not null-tested" };
  return null;
}

/**
 * Orca-inspired ultra-minimal single-line collapsible sub-bot receipt strip:
 * - Collapsed: borderless 1-line row — small avatar + status badge dot + bold real `botDisplayName`
 *   + muted 1-line truncated summary + fixed trailing `›` chevron.
 * - Expanded in-place: full sanitized body rendered via `MarkdownBody` (with wide-table scroll/copy),
 *   verification status, clickable workspace artifact links, and "Open sub-session" button.
 * - Degrades gracefully for legacy host snapshots without `handoff.receipt`.
 */
export function SubBotReceiptRow(props: SubBotReceiptRowProps) {
  const zh = () => language() === "zh";
  const h = () => props.handoff;
  const receipt = () => h().receipt;
  const displayName = () => resolveReceiptDisplayName(h(), zh());
  const summaryText = () => resolveReceiptSummary(h(), zh());
  const bodyMarkdown = () => resolveReceiptBody(h(), zh());
  const artifacts = (): readonly SubBotReceiptArtifact[] => receipt()?.artifacts ?? [];
  const metaSummary = () => receiptLabel(h());
  const deliveryClock = () => {
    const ts = receipt()?.createdAt ?? h().startedAt;
    return ts ? formatClock(ts) : "";
  };
  const contextLine = () => {
    const sub = receipt()?.subject?.trim();
    const task = h().task?.trim();
    const summary = summaryText().trim();
    if (sub && sub !== summary) return sub;
    if (task && task !== summary) return task;
    return "";
  };
  const verificationLabel = () => {
    const r = receipt();
    if (!r) return "";
    return r.verification === "signed"
      ? ct("conv.receiptVerified")
      : ct("conv.receiptUnverified");
  };
  const outcomeTone = () => {
    const r = receipt();
    if (!r) return handoffStatusTone(h().status, h().verdict);
    if (r.outcome === "failed" || r.outcome === "cancelled") return "err";
    if (r.outcome === "blocked" || r.isUnreported || (r.verdict && r.verdict !== "pass")) {
      return "warn";
    }
    return "ok";
  };

  return (
    <View
      testID={`subbot-receipt-${props.messageId}`}
      style={{ width: "100%", minWidth: 0 }}
    >
      {/* Minimal borderless 1-line collapsible strip */}
      <Button
        testID={`msg-subagent-card-${props.messageId}`}
        accessibilityLabel={`${displayName()} ${summaryText()}`}
        onPress={props.onToggle}
        style={{
          width: "100%",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingVertical: 6,
          paddingLeft: 2,
          paddingRight: 10,
          borderRadius: RADIUS.control,
        }}
        hoverStyle={{ backgroundColor: palette().surfaceSubtle }}
        activeStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 0 }}>
            <BotAvatar id={avatarInsect(receipt()?.botId ?? h().botId)} />
            <View
              testID={`subbot-receipt-dot-${props.messageId}`}
              style={{
                width: 7,
                height: 7,
                borderRadius: RADIUS.pill,
                marginLeft: -5,
                marginTop: 12,
                borderWidth: 1.5,
                borderColor: palette().canvas,
                backgroundColor: statusDotColor(h()),
              }}
            />
          </View>
          <Text
            testID={`subbot-receipt-name-${props.messageId}`}
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().ink,
              flexShrink: 0,
            }}
          >
            {displayName()}
          </Text>
          <Text
            testID={`subbot-receipt-summary-${props.messageId}`}
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: TYPOGRAPHY.fontSize.sm,
              color: palette().inkMuted,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {summaryText()}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <If when={Boolean(scientificVerdictBadge(receipt()?.scientificVerdict, zh())) && !props.expanded}>
            <StatusChip tone={scientificVerdictBadge(receipt()?.scientificVerdict, zh())!.tone} testID={`subbot-receipt-verdict-${props.messageId}`}>{scientificVerdictBadge(receipt()?.scientificVerdict, zh())!.label}</StatusChip>
          </If>
          <If when={Boolean(metaSummary()) && !props.expanded}>
            <Text
              testID={`receipt-${props.messageId}`}
              style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1 }}
            >
              {metaSummary()}
            </Text>
          </If>
          <Text
            testID={`subbot-receipt-chevron-${props.messageId}`}
            style={{ fontSize: TYPOGRAPHY.fontSize.lg, color: palette().inkSubtle }}
          >
            {props.expanded ? "⌄" : "›"}
          </Text>
        </View>
      </Button>

      {/* In-place expanded receipt detail */}
      <If when={props.expanded}>
        <View
          testID={`subbot-receipt-detail-${props.messageId}`}
          style={{
            marginLeft: 12,
            marginTop: 4,
            marginBottom: 4,
            paddingLeft: 12,
            paddingRight: 8,
            paddingVertical: 6,
            borderLeftWidth: 2,
            borderLeftColor: palette().border,
            gap: 8,
            minWidth: 0,
          }}
        >
          {/* Verification, status, delivery clock */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <If when={Boolean(metaSummary())}>
                <StatusChip tone={outcomeTone()} testID={`subbot-receipt-status-${props.messageId}`}>{metaSummary()}</StatusChip>
              </If>
              <If when={Boolean(scientificVerdictBadge(receipt()?.scientificVerdict, zh()))}>
                <StatusChip tone={scientificVerdictBadge(receipt()?.scientificVerdict, zh())!.tone} testID={`subbot-receipt-verdict-${props.messageId}`}>{scientificVerdictBadge(receipt()?.scientificVerdict, zh())!.label}</StatusChip>
              </If>
              <If when={Boolean(verificationLabel())}>
                <MetaTag testID={`subbot-receipt-verify-${props.messageId}`}>
                  {verificationLabel()}
                </MetaTag>
              </If>
              <If when={Boolean(receipt()?.isUnreported)}>
                <MetaTag tone="warn" testID={`subbot-receipt-unreported-${props.messageId}`}>
                  {ct("conv.receiptUnreported")}
                </MetaTag>
              </If>
            </View>
            <If when={Boolean(deliveryClock())}>
              <Text
                testID={`subbot-receipt-clock-${props.messageId}`}
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {deliveryClock()}
              </Text>
            </If>
          </View>

          <If when={Boolean(contextLine())}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {contextLine()}
            </Text>
          </If>

          {/* Full sanitized Markdown body (supports wide tables via MarkdownBody) */}
          <If when={Boolean(bodyMarkdown())}>
            <View testID={`subbot-receipt-body-${props.messageId}`} style={{ minWidth: 0 }}>
              <MarkdownBody
                markdown={bodyMarkdown()}
                selectable={true}
                onLinkPress={(e) => {
                  const safeUrl = safePreviewLinkUrl(e.url);
                  if (safeUrl) props.onOpenLink?.(safeUrl);
                }}
              />
            </View>
          </If>

          {/* Clickable authorized workspace artifact links */}
          <If when={artifacts().length > 0}>
            <View
              testID={`subbot-receipt-artifacts-${props.messageId}`}
              style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}
            >
              <Each of={artifacts()} key={(art) => `${art.path}::${art.summary ?? ""}`}>
                {(art, idx) => {
                  const safePath = () => resolveSafeReceiptArtifactPath(art().path, props.cwd, props.projectRoot);
                  return (
                    <If
                      when={Boolean(safePath())}
                      else={
                        <MetaTag testID={`subbot-receipt-artifact-blocked-${props.messageId}-${idx()}`} tone="warn">
                          {artifactBaseName(art().path)}
                        </MetaTag>
                      }
                    >
                      <ActionChip
                        testID={`subbot-receipt-artifact-${props.messageId}-${idx()}`}
                        label={art().summary ? `${artifactBaseName(art().path)} · ${art().summary}` : art().path}
                        onPress={() => {
                          const resolved = safePath();
                          if (!resolved) return;
                          props.onOpenAttachment?.({
                            path: resolved,
                            name: artifactBaseName(art().path),
                          });
                        }}
                      />
                    </If>
                  );
                }}
              </Each>
            </View>
          </If>

          {/* Footer: Open coplanar sub-session */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              paddingTop: 2,
            }}
          >
            <If when={Boolean(props.onOpenSubagent)}>
              <V2Button
                variant="secondary"
                size="xs"
                testID={`subbot-receipt-open-child-${props.messageId}`}
                onPress={() => props.onOpenSubagent?.(h())}
              >
                {ct("conv.receiptOpenChild")}
              </V2Button>
            </If>
            <If when={Boolean(h().stepCount || formatDurationCompact(h().durationMs))}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontFamily: "monospace",
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {[
                  h().stepCount > 0 ? ct("conv.subagentSteps", { count: h().stepCount }) : null,
                  formatDurationCompact(h().durationMs),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}
