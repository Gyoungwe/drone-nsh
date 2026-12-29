#!/usr/bin/env node
/**
 * Design-system & Anti-Slop static ratchets for `drone-nsh` (`DESIGN.md` Pillar B & §6).
 *
 * Ratchets (zero-regression on legacy files, strictly 0 in new/unlisted files):
 * 1. `forbiddenSpacingFiles`: non-4px off-grid literals (1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19).
 * 2. `inputMissingFocusFiles`: `<Input>` outside `src/primitives/` missing focus ring styles.
 * 3. `rawBreakpointFiles`: raw `windowSize().width` numeric thresholds in `src/screens/`.
 * 4. `noAllCapsHeadingFiles`: ALL-CAPS English headings & `letterSpacing >= 0.4`.
 * 5. `noEmDashCopyFiles`: em-dash (`—`) inside user-facing sentence copy.
 * 6. `countBadgeMax`: repo-wide `<CountBadge` total count (strictly non-increasing).
 * 7. `boxInBoxFiles`: nested bordered boxes inside `<CardFrame>`.
 *
 * Usage:
 *   node scripts/check-design-ratchets.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lexSource } from "./audit-motion.mjs";
import {
  ALLOWED_UPPERCASE_ACRONYMS,
  countBoxInBox,
  countCountBadge,
  countNoAllCapsHeading,
  countNoEmDashCopy,
  findJsxOpenTagEnd,
  isAllCapsHeadingText,
} from "./anti-slop-ratchets.mjs";

export {
  ALLOWED_UPPERCASE_ACRONYMS,
  countBoxInBox,
  countCountBadge,
  countNoAllCapsHeading,
  countNoEmDashCopy,
  isAllCapsHeadingText,
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const BASELINE_PATH = path.join(__dirname, "structure-baseline.json");

export const FORBIDDEN_SPACING_VALUES = new Set([
  1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19,
]);

const SPACING_PROP_RE =
  /\b(?:padding(?:Top|Right|Bottom|Left|Horizontal|Vertical)?|(?:row|column)?[Gg]ap|margin(?:Top|Right|Bottom|Left|Horizontal|Vertical)?)\s*:\s*(\d+(?:\.\d+)?)\b/g;

const RAW_BREAKPOINT_RE =
  /\bwindowSize\s*\(\s*\)\s*\.width\s*(?:<=?|>=?)\s*\d+\b|\b\d+\s*(?:<=?|>=?)\s*windowSize\s*\(\s*\)\s*\.width\b/g;

const INPUT_FOCUS_PROP_RE = /\b(?:focusVisibleStyle|focusStyle)\b/;

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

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
    const end = findJsxOpenTagEnd(codeOnly, idx + 6);
    tags.push(codeOnly.slice(idx, end));
    idx = end;
  }
  return tags;
}

/** Compute per-file counts for all 7 design-system & anti-slop ratchets. */
export function analyzeDesignRatchets(rel, codeOnly, noComments = codeOnly, stringTokens = []) {
  if (rel === "src/client/protocol.generated.ts") {
    return {
      forbiddenSpacingCount: 0,
      inputMissingFocusCount: 0,
      rawBreakpointCount: 0,
      noAllCapsHeadingCount: 0,
      noEmDashCopyCount: 0,
      countBadgeCount: 0,
      boxInBoxCount: 0,
    };
  }

  let forbiddenSpacingCount = 0;
  for (const match of codeOnly.matchAll(SPACING_PROP_RE)) {
    const num = Number(match[1]);
    if (Number.isInteger(num) && FORBIDDEN_SPACING_VALUES.has(num)) forbiddenSpacingCount++;
  }

  let inputMissingFocusCount = 0;
  if (rel.endsWith(".tsx") && !rel.startsWith("src/primitives/")) {
    for (const tag of extractInputTags(codeOnly)) {
      if (!INPUT_FOCUS_PROP_RE.test(tag)) inputMissingFocusCount++;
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
    noAllCapsHeadingCount: countNoAllCapsHeading(rel, codeOnly, noComments, stringTokens),
    noEmDashCopyCount: countNoEmDashCopy(rel, codeOnly, noComments, stringTokens),
    countBadgeCount: countCountBadge(codeOnly),
    boxInBoxCount: countBoxInBox(rel, codeOnly),
  };
}

function checkFileMapRatchet(violations, currentMap, allowedMap, tag, newMessage, growthLabel) {
  for (const [rel, count] of Object.entries(currentMap ?? {})) {
    const limit = (allowedMap ?? {})[rel];
    if (limit === undefined) {
      violations.push(`[${tag}] ${newMessage(rel, count)}`);
    } else if (count > limit) {
      violations.push(
        `[${tag}] ${growthLabel} in ${rel} grew from ${limit} -> ${count} (ratchet prohibits growth)`,
      );
    }
  }
}

/** Compare current ratchet maps/totals against `baseline` and return violation messages. */
export function evaluateDesignRatchets(current, baseline) {
  const violations = [];

  checkFileMapRatchet(
    violations,
    current.forbiddenSpacingFiles,
    baseline.forbiddenSpacingFiles,
    "spacing-ratchet",
    (rel, count) => `Forbidden non-4px spacing literal(s) (${count}) in ${rel}; use SPACE.* from src/theme/space.ts`,
    "Forbidden non-4px spacing",
  );
  checkFileMapRatchet(
    violations,
    current.inputMissingFocusFiles,
    baseline.inputMissingFocusFiles,
    "focus-ratchet",
    (rel, count) => `<Input> missing focusVisibleStyle/focusStyle (${count}) in ${rel}; pass inputFocusStyle()`,
    "<Input> missing focus ring",
  );
  checkFileMapRatchet(
    violations,
    current.rawBreakpointFiles,
    baseline.rawBreakpointFiles,
    "breakpoint-ratchet",
    (rel, count) => `Raw windowSize().width threshold (${count}) in ${rel}; import from src/theme/breakpoints.ts`,
    "Raw windowSize().width threshold",
  );
  checkFileMapRatchet(
    violations,
    current.noAllCapsHeadingFiles,
    baseline.noAllCapsHeadingFiles,
    "no-all-caps-heading",
    (rel, count) => `Forbidden ALL-CAPS heading or letterSpacing >= 0.4 (${count}) in ${rel}; use sentence case (DESIGN.md §6.4)`,
    "ALL-CAPS heading / letterSpacing >= 0.4",
  );
  checkFileMapRatchet(
    violations,
    current.noEmDashCopyFiles,
    baseline.noEmDashCopyFiles,
    "no-em-dash-copy",
    (rel, count) => `Forbidden em-dash (—) copy (${count}) in ${rel}; rewrite without AI-template em-dashes (DESIGN.md §6.4)`,
    "Em-dash (—) copy",
  );
  checkFileMapRatchet(
    violations,
    current.boxInBoxFiles,
    baseline.boxInBoxFiles,
    "box-in-box-lint",
    (rel, count) => `Nested bordered box inside <CardFrame> (${count}) in ${rel}; use <TrayCard> or 1px hairlines (DESIGN.md §6.2)`,
    "Nested bordered box inside <CardFrame>",
  );

  if (
    typeof current.countBadgeTotal === "number" &&
    typeof baseline.countBadgeMax === "number" &&
    current.countBadgeTotal > baseline.countBadgeMax
  ) {
    violations.push(
      `[count-badge-ratchet] Repo-wide <CountBadge> count grew from ${baseline.countBadgeMax} -> ${current.countBadgeTotal}; use <InlineCount> for static counts (DESIGN.md §6.4)`,
    );
  }

  return violations;
}

function runCli() {
  if (!fs.existsSync(BASELINE_PATH)) {
    console.error(`Missing baseline file: ${toPosix(path.relative(ROOT, BASELINE_PATH))}`);
    process.exit(1);
  }

  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
  const current = {
    forbiddenSpacingFiles: {},
    inputMissingFocusFiles: {},
    rawBreakpointFiles: {},
    noAllCapsHeadingFiles: {},
    noEmDashCopyFiles: {},
    boxInBoxFiles: {},
    countBadgeTotal: 0,
  };
  let checkedCount = 0;

  for (const absPath of walkFiles(SRC_DIR).sort()) {
    const rel = toPosix(path.relative(ROOT, absPath));
    const base = path.basename(rel);
    if (/\.test\.tsx?$/.test(rel) || /^__.*\.tsx?$/.test(base) || /^mock-.*\.tsx?$/.test(base)) continue;
    if (rel === "src/client/protocol.generated.ts") continue;

    checkedCount++;
    const { noComments, codeOnly, stringTokens } = lexSource(fs.readFileSync(absPath, "utf8"));
    const res = analyzeDesignRatchets(rel, codeOnly, noComments, stringTokens);

    if (res.forbiddenSpacingCount > 0) current.forbiddenSpacingFiles[rel] = res.forbiddenSpacingCount;
    if (res.inputMissingFocusCount > 0) current.inputMissingFocusFiles[rel] = res.inputMissingFocusCount;
    if (res.rawBreakpointCount > 0) current.rawBreakpointFiles[rel] = res.rawBreakpointCount;
    if (res.noAllCapsHeadingCount > 0) current.noAllCapsHeadingFiles[rel] = res.noAllCapsHeadingCount;
    if (res.noEmDashCopyCount > 0) current.noEmDashCopyFiles[rel] = res.noEmDashCopyCount;
    if (res.boxInBoxCount > 0) current.boxInBoxFiles[rel] = res.boxInBoxCount;
    current.countBadgeTotal += res.countBadgeCount;
  }

  const violations = evaluateDesignRatchets(current, baseline);
  if (violations.length > 0) {
    console.error(`Design ratchets check failed with ${violations.length} violation(s):`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }

  console.log(
    `Design ratchets passed: ${checkedCount} production files verified, 0 violations (spacing: ${Object.keys(current.forbiddenSpacingFiles).length}, all-caps: ${Object.keys(current.noAllCapsHeadingFiles).length}, em-dash: ${Object.keys(current.noEmDashCopyFiles).length}, CountBadge: ${current.countBadgeTotal}/${baseline.countBadgeMax ?? 0}, box-in-box: ${Object.keys(current.boxInBoxFiles).length}).`,
  );
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  runCli();
}
