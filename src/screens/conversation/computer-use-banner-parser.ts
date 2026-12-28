import type { ProcessTraceStep } from "../../client";

export type ComputerUseBannerAction = "accessibility" | "screen-recording" | "install";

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

/**
 * Parses an allowlisted computer-use guidance marker from text and strips all valid
 * markers from the returned `cleanedText` so raw internal tags never appear in chat UI.
 */
export function parseComputerUseBanner(text: string): ComputerUseBannerParseResult {
  if (!text) return { action: null, cleanedText: "" };
  let firstAction: ComputerUseBannerAction | null = null;
  const stripped = text.replace(VALID_MARKER_RE, (_full, rawAction: string) => {
    if (firstAction === null && ALLOWED_ACTIONS.has(rawAction as ComputerUseBannerAction)) {
      firstAction = rawAction as ComputerUseBannerAction;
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

/** Strips allowlisted computer-use guidance markers without changing non-matching text. */
export function stripComputerUseBannerMarkers(text: string): string {
  return parseComputerUseBanner(text).cleanedText;
}

/** Extracts the first allowlisted computer-use guidance action from message text and tool steps. */
export function extractComputerUseBannerAction(
  content: string,
  steps?: readonly ProcessTraceStep[],
): ComputerUseBannerAction | null {
  const fromContent = parseComputerUseBanner(content).action;
  if (fromContent) return fromContent;
  if (!steps || steps.length === 0) return null;
  for (const step of steps) {
    if (step.detail) {
      const fromDetail = parseComputerUseBanner(step.detail).action;
      if (fromDetail) return fromDetail;
    }
    if (step.label) {
      const fromLabel = parseComputerUseBanner(step.label).action;
      if (fromLabel) return fromLabel;
    }
  }
  return null;
}
