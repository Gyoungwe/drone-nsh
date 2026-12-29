import { Text, View } from "nsh";
import type { ContextRecallSummary, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  scrubSensitiveDiagnosticText,
  stripControlAndAnsiText,
} from "../settings/local-embed-model";

export interface ResolvedRecallDegradation {
  readonly degradedToLexical: boolean;
  readonly reason?: string;
}

const MAX_RECALL_REASON_LEN = 160;

const KNOWN_RECALL_CODES = new Set<string>([
  "not-installed",
  "model-not-installed",
  "not installed",
  "downloading",
  "installing",
  "unloaded",
  "service-unavailable",
  "install-unavailable",
  "update-unavailable",
  "disposed",
  "circuit-open",
  "breaker-open",
  "timeout",
  "embed-timeout",
  "timed-out",
]);

function decodeSanitizedReason(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = stripControlAndAnsiText(raw.length > 4096 ? raw.slice(0, 4096) : raw);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();
  if (KNOWN_RECALL_CODES.has(lower)) return lower;
  if (lower.includes("sha256") || lower.includes("checksum") || lower.includes("integrity")) {
    return "sha256-mismatch";
  }
  return scrubSensitiveDiagnosticText(raw, MAX_RECALL_REASON_LEN) ?? undefined;
}

export function sanitizeRecallUnavailableReason(
  raw: unknown,
  zh = language() === "zh",
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = stripControlAndAnsiText(raw.length > 4096 ? raw.slice(0, 4096) : raw);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();

  if (lower === "not-installed" || lower === "model-not-installed" || lower === "not installed") {
    return zh
      ? "尚未下载本地语义检索模型，可在「设置 → 本地模型」一键启用。"
      : "Local semantic search model is not downloaded yet. Enable it in Settings → Local Models.";
  }
  if (lower === "downloading" || lower === "installing") {
    return zh
      ? "本地语义检索模型正在下载中，当前暂用关键词检索。"
      : "Local semantic search model is downloading; using keyword search for now.";
  }
  if (lower === "unloaded") {
    return zh
      ? "本地语义检索模型当前未常驻内存，本次已回退为关键词检索。"
      : "Local semantic search model was unloaded; fell back to keyword search for this turn.";
  }
  if (lower.includes("sha256") || lower.includes("checksum") || lower.includes("integrity")) {
    return zh
      ? "本地语义检索模型校验未通过，请前往「设置 → 本地模型」重新下载。"
      : "Local semantic search model verification failed. Re-download it in Settings → Local Models.";
  }
  if (
    lower === "service-unavailable" ||
    lower === "install-unavailable" ||
    lower === "update-unavailable" ||
    lower === "disposed" ||
    lower === "circuit-open" ||
    lower === "breaker-open"
  ) {
    return zh
      ? "本地语义检索暂不可用，本次已自动切换为关键词检索。"
      : "Local semantic search is temporarily unavailable; using keyword search.";
  }
  if (lower === "timeout" || lower === "embed-timeout" || lower === "timed-out") {
    return zh
      ? "本地语义检索本次响应超时，已自动切换为关键词检索。"
      : "Local semantic search timed out; using keyword search for this turn.";
  }

  return scrubSensitiveDiagnosticText(raw, MAX_RECALL_REASON_LEN) ?? undefined;
}

/**
 * Decodes a `drone-context-recall` payload (aligned with Drone's `packages/shared/src/context-recall.ts`),
 * preserving backward compatibility with legacy payloads that omit PM-474 fields.
 */
export function decodeContextRecallSummary(raw: unknown): ContextRecallSummary | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const d = raw as Record<string, unknown>;
  const rawRerank =
    d.recallRerank && typeof d.recallRerank === "object"
      ? (d.recallRerank as Record<string, unknown>)
      : undefined;

  const topDegraded = typeof d.degradedToLexical === "boolean" ? d.degradedToLexical : undefined;
  const rerankDegraded =
    rawRerank && typeof rawRerank.degradedToLexical === "boolean"
      ? rawRerank.degradedToLexical
      : undefined;
  const topReason = decodeSanitizedReason(d.embeddingUnavailableReason);
  const rerankReason = rawRerank ? decodeSanitizedReason(rawRerank.embeddingUnavailableReason) : undefined;

  return {
    ...(typeof d.durableCount === "number" ? { durableCount: d.durableCount } : {}),
    ...(typeof d.observationCount === "number" ? { observationCount: d.observationCount } : {}),
    ...(typeof d.knowledgeCount === "number" ? { knowledgeCount: d.knowledgeCount } : {}),
    ...(topDegraded !== undefined ? { degradedToLexical: topDegraded } : {}),
    ...(topReason ? { embeddingUnavailableReason: topReason } : {}),
    ...(rawRerank
      ? {
          recallRerank: {
            ...(rerankDegraded !== undefined ? { degradedToLexical: rerankDegraded } : {}),
            ...(rerankReason ? { embeddingUnavailableReason: rerankReason } : {}),
          },
        }
      : {}),
  };
}

export function resolveRecallDegradation(
  steps: readonly ProcessTraceStep[],
  contextRecall?: ContextRecallSummary | null,
  zh = language() === "zh",
): ResolvedRecallDegradation {
  const stepDegraded = steps.find(
    (s) => (s.kind === "memory" || s.kind === "knowledge") && s.degradedToLexical === true,
  );
  const degradedToLexical = Boolean(
    contextRecall?.degradedToLexical === true ||
      contextRecall?.recallRerank?.degradedToLexical === true ||
      stepDegraded,
  );
  if (!degradedToLexical) return { degradedToLexical: false };

  const reason =
    sanitizeRecallUnavailableReason(contextRecall?.embeddingUnavailableReason, zh) ??
    sanitizeRecallUnavailableReason(contextRecall?.recallRerank?.embeddingUnavailableReason, zh) ??
    sanitizeRecallUnavailableReason(stepDegraded?.embeddingUnavailableReason, zh);
  return { degradedToLexical: true, ...(reason ? { reason } : {}) };
}

export function RecallDegradationBadge(props: { readonly messageId: string }) {
  const label = () => (language() === "zh" ? "关键词检索" : "Keyword search");
  return (
    <View
      testID={`recall-degraded-badge-${props.messageId}`}
      style={{
        paddingHorizontal: SPACE.sm,
        paddingVertical: SPACE.xxs,
        borderRadius: RADIUS.pill,
        backgroundColor: palette().surfaceSubtle,
        borderWidth: 1,
        borderColor: palette().border,
        flexShrink: 0,
      }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: "500",
          color: palette().inkMuted,
          numberOfLines: 1,
        }}
      >
        {label()}
      </Text>
    </View>
  );
}

export function RecallDegradationNotice(props: {
  readonly messageId: string;
  readonly reason?: string;
}) {
  const text = () => {
    const zh = language() === "zh";
    if (props.reason) {
      return zh
        ? `当前使用关键词检索：${props.reason}`
        : `Using keyword search: ${props.reason}`;
    }
    return zh
      ? "当前使用关键词检索，可前往「设置 → 本地模型」一键启用本地语义检索。"
      : "Using keyword search. Enable local semantic search in Settings → Local Models.";
  };

  return (
    <View
      testID={`recall-degraded-notice-${props.messageId}`}
      style={{
        paddingHorizontal: SPACE.sm,
        paddingVertical: SPACE.smOptical,
        borderRadius: RADIUS.control,
        backgroundColor: palette().surfaceSubtle,
      }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.xs,
          color: palette().inkMuted,
          lineHeight: 16,
        }}
      >
        {text()}
      </Text>
    </View>
  );
}
