import type { ProcessTraceStep } from "../../client";
import type { ComputerUseAction } from "../../client/protocol.generated";

export type ComputerUseBannerAction = ComputerUseAction;

export interface ComputerUseBannerParseResult {
  readonly action: ComputerUseBannerAction | null;
  readonly cleanedText: string;
}

const ALLOWED_ACTIONS: ReadonlySet<ComputerUseBannerAction> = new Set([
  "accessibility",
  "screen-recording",
  "install",
]);

/**
 * Strictly matches ONLY the fixed allowlist of backend computer-use guidance tags.
 * Arbitrary URLs, schemes, or non-allowlisted actions are never parsed or executed.
 */
const VALID_MARKER_RE =
  /\[drone:computer-use-action=open-settings:(accessibility|screen-recording|install)\]/g;

const RAW_ERROR_CODE_PREFIX_RE =
  /^(?:ax_not_granted|sc_not_granted|COMPUTER_USE_BINARY_MISSING)\s*[:：-]?\s*/i;

export function normalizeComputerUseAction(value: unknown): ComputerUseBannerAction | null {
  if (typeof value !== "string") return null;
  return ALLOWED_ACTIONS.has(value as ComputerUseBannerAction)
    ? (value as ComputerUseBannerAction)
    : null;
}

/**
 * Parses an allowlisted computer-use guidance marker from text and strips all valid
 * markers from the returned `cleanedText` so raw internal tags never appear in chat UI.
 */
export function parseComputerUseBanner(text: string): ComputerUseBannerParseResult {
  if (!text) return { action: null, cleanedText: "" };
  let firstAction: ComputerUseBannerAction | null = null;
  const stripped = text.replace(VALID_MARKER_RE, (_full, rawAction: string) => {
    const normalized = normalizeComputerUseAction(rawAction);
    if (firstAction === null && normalized !== null) {
      firstAction = normalized;
    }
    return "";
  });
  if (firstAction === null) {
    return { action: null, cleanedText: text };
  }
  const cleanedText = stripped
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { action: firstAction, cleanedText };
}

/** Strips allowlisted computer-use guidance markers and optional internal error code prefixes. */
export function stripComputerUseBannerMarkers(text: string, hasStructuredAction = false): string {
  const parsed = parseComputerUseBanner(text);
  const cleaned = parsed.cleanedText;
  if (hasStructuredAction || parsed.action !== null) {
    return cleaned.replace(RAW_ERROR_CODE_PREFIX_RE, "").trim();
  }
  return cleaned;
}

/**
 * Extracts a deduplicated allowlisted computer-use guidance action for a message.
 * Priority:
 * 1. Trusted structured `step.computerUseAction` from live `tool_stage` or history replay.
 * 2. Explicit allowlisted marker in error tool step detail or message content.
 * Never infers permissions from successful snapshots or arbitrary prose.
 */
export function extractComputerUseBannerAction(
  content: string,
  steps?: readonly ProcessTraceStep[],
): ComputerUseBannerAction | null {
  if (steps && steps.length > 0) {
    for (const step of steps) {
      const structured = normalizeComputerUseAction(step.computerUseAction);
      if (structured) return structured;
    }
    for (const step of steps) {
      if (step.status === "error" && step.detail) {
        const fromDetail = parseComputerUseBanner(step.detail).action;
        if (fromDetail) return fromDetail;
      }
    }
  }
  return parseComputerUseBanner(content).action;
}
