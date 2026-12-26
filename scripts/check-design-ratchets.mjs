/**
 * Design-system static ratchets for `drone-nsh` (`DESIGN.md` Pillar B enforcement).
 *
 * Ratchets (zero-regression on legacy files, strictly 0 in new/unlisted files):
 * 1. `forbiddenSpacingFiles`: non-4px off-grid literals (1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19)
 *    in `padding*`, `gap`/`rowGap`/`columnGap`, and `margin*` across production `src/` files.
 * 2. `inputMissingFocusFiles`: `<Input ...>` tags outside `src/primitives/` missing
 *    `focusVisibleStyle` or `focusStyle`.
 * 3. `rawBreakpointFiles`: raw `windowSize().width < <num>` / `>= <num>` comparisons in
 *    `src/screens/` (excluding `src/theme/breakpoints.ts`).
 */

export const FORBIDDEN_SPACING_VALUES = new Set([
  1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19,
]);

const SPACING_PROP_RE =
  /\b(?:padding(?:Top|Right|Bottom|Left|Horizontal|Vertical)?|(?:row|column)?[Gg]ap|margin(?:Top|Right|Bottom|Left|Horizontal|Vertical)?)\s*:\s*(\d+(?:\.\d+)?)\b/g;

const RAW_BREAKPOINT_RE =
  /\bwindowSize\s*\(\s*\)\s*\.width\s*(?:<=?|>=?)\s*\d+\b|\b\d+\s*(?:<=?|>=?)\s*windowSize\s*\(\s*\)\s*\.width\b/g;

const INPUT_FOCUS_PROP_RE = /\b(?:focusVisibleStyle|focusStyle)\b/;

/** Extract every `<Input ...>` opening tag from comment/string-masked `codeOnly`. */
export function extractInputTags(codeOnly) {
  const tags = [];
  let idx = 0;
  while ((idx = codeOnly.indexOf("<Input", idx)) !== -1) {
    const after = codeOnly[idx + 6] ?? "";
    if (!/[\s/>]/.test(after)) {
      idx += 6;
      continue;
    }
    let i = idx + 6;
    let braceDepth = 0;
    while (i < codeOnly.length) {
      const c = codeOnly[i];
      if (c === "{") braceDepth++;
      else if (c === "}") {
        if (braceDepth > 0) braceDepth--;
      } else if (braceDepth === 0 && c === ">") {
        i++;
        break;
      }
      i++;
    }
    tags.push(codeOnly.slice(idx, i));
    idx = i;
  }
  return tags;
}

/**
 * Compute per-file counts for the 3 design-system ratchets using comment/string-masked `codeOnly`.
 */
export function analyzeDesignRatchets(rel, codeOnly) {
  let forbiddenSpacingCount = 0;
  for (const match of codeOnly.matchAll(SPACING_PROP_RE)) {
    const num = Number(match[1]);
    if (Number.isInteger(num) && FORBIDDEN_SPACING_VALUES.has(num)) {
      forbiddenSpacingCount++;
    }
  }

  let inputMissingFocusCount = 0;
  if (rel.endsWith(".tsx") && !rel.startsWith("src/primitives/")) {
    for (const tag of extractInputTags(codeOnly)) {
      if (!INPUT_FOCUS_PROP_RE.test(tag)) {
        inputMissingFocusCount++;
      }
    }
  }

  let rawBreakpointCount = 0;
  if (rel.startsWith("src/screens/") && rel !== "src/theme/breakpoints.ts") {
    rawBreakpointCount = (codeOnly.match(RAW_BREAKPOINT_RE) ?? []).length;
  }

  return {
    forbiddenSpacingCount,
    inputMissingFocusCount,
    rawBreakpointCount,
  };
}

/**
 * Compare current ratchet maps against `baseline` and return violation messages.
 */
export function evaluateDesignRatchets(current, baseline) {
  const violations = [];

  const allowedSpacing = baseline.forbiddenSpacingFiles ?? {};
  for (const [rel, count] of Object.entries(current.forbiddenSpacingFiles ?? {})) {
    const limit = allowedSpacing[rel];
    if (limit === undefined) {
      violations.push(
        `[spacing-ratchet] Forbidden non-4px spacing literal(s) (${count}) in ${rel}; use SPACE.* from src/theme/space.ts`,
      );
    } else if (count > limit) {
      violations.push(
        `[spacing-ratchet] Forbidden non-4px spacing in ${rel} grew from ${limit} -> ${count} (ratchet prohibits growth)`,
      );
    }
  }

  const allowedInputFocus = baseline.inputMissingFocusFiles ?? {};
  for (const [rel, count] of Object.entries(current.inputMissingFocusFiles ?? {})) {
    const limit = allowedInputFocus[rel];
    if (limit === undefined) {
      violations.push(
        `[focus-ratchet] <Input> missing focusVisibleStyle/focusStyle (${count}) in ${rel}; pass inputFocusStyle()`,
      );
    } else if (count > limit) {
      violations.push(
        `[focus-ratchet] <Input> missing focus ring in ${rel} grew from ${limit} -> ${count} (ratchet prohibits growth)`,
      );
    }
  }

  const allowedBreakpoints = baseline.rawBreakpointFiles ?? {};
  for (const [rel, count] of Object.entries(current.rawBreakpointFiles ?? {})) {
    const limit = allowedBreakpoints[rel];
    if (limit === undefined) {
      violations.push(
        `[breakpoint-ratchet] Raw windowSize().width threshold (${count}) in ${rel}; import from src/theme/breakpoints.ts`,
      );
    } else if (count > limit) {
      violations.push(
        `[breakpoint-ratchet] Raw windowSize().width threshold in ${rel} grew from ${limit} -> ${count} (ratchet prohibits growth)`,
      );
    }
  }

  return violations;
}
