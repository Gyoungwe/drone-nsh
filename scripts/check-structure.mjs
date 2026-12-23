#!/usr/bin/env node
/**
 * Zero-dependency structural ratchet & UI guardrail checker for drone-nsh.
 *
 * Enforces:
 * 1. File line-count ratchet on production `src/` .ts/.tsx files (excluding `*.test.*` & `protocol.generated.ts`):
 *    - New / unlisted files MUST be <= MAX_NEW_FILE_LINES (400).
 *    - Existing files in `scripts/structure-baseline.json` may shrink, NEVER grow.
 * 2. Production `src/` cleanliness:
 *    - Zero `__*harness*__.tsx`, zero `__*.tsx`, zero `mock-*.ts` inside `src/`.
 *    - Zero imports from `tests/` inside production `src/` files.
 * 3. UI design-system zero-regression guards on production `src/` (excluding `*.test.*`):
 *    - `boxShadow` restricted to `src/theme/overlay.ts`
 *    - `<Dialog` in `src/screens/` === 0
 *    - `<WebView` outside `LazyArtifactWebView.tsx` === 0
 *    - `<Collapsible` in `src/screens/` === 0
 *    - Non-primitive `<Input` must use `fieldStyle` === 0 violations
 *    - Non-token numeric `borderRadius` literals outside `src/theme/` (except 0, 999, 9999) === 0
 *    - Non-primitive raw `<Button` count <= MAX_RAW_BUTTONS (107)
 *    - Half-pixel `fontSize` literals outside `src/theme/`: 0 in new/unlisted files, ratchet-only in baseline
 *    - Sub-11px (`< 11`) `fontSize` literals outside `src/theme/`: 0 in new/unlisted files, ratchet-only in baseline
 *    - Total hardcoded numeric `fontSize` literals outside `src/theme/` <= MAX_HARDCODED_FONT_SIZES (588)
 *
 * Usage:
 *   node scripts/check-structure.mjs            # verify against baseline
 *   node scripts/check-structure.mjs --update   # regenerate baseline for files > 400 lines & fontSize ratchets
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const BASELINE_PATH = path.join(__dirname, "structure-baseline.json");
const MAX_NEW_FILE_LINES = 400;
const MAX_RAW_BUTTONS = 107;
const MAX_HARDCODED_FONT_SIZES = 588;

const UPDATE_MODE = process.argv.includes("--update");

const BORDER_RADIUS_LITERAL_RE =
  /\bborder(?:TopLeft|TopRight|BottomLeft|BottomRight)?Radius\s*:\s*(\d+(?:\.\d+)?)\b/g;
const FONT_SIZE_LITERAL_RE = /\bfontSize\s*:\s*(\d+(?:\.\d+)?)\b/g;

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function countLines(content) {
  if (!content) return 0;
  const lines = content.split("\n");
  return lines.at(-1) === "" ? lines.length - 1 : lines.length;
}

function isTestFile(rel) {
  return /\.test\.tsx?$/.test(rel);
}

function sortRecord(record) {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}

const allSrcFiles = walkFiles(SRC_DIR).sort();
const violations = [];
const currentOverLimit = {};
const currentHalfPixelFontSizes = {};
const currentSub11FontSizes = {};
let rawButtonCount = 0;
let hardcodedFontSizeCount = 0;

for (const absPath of allSrcFiles) {
  const rel = toPosix(path.relative(ROOT, absPath));
  const base = path.basename(rel);

  // Guard 2a: No harnesses or mocks inside src/
  if (/^__.*\.tsx?$/.test(base) || /^mock-.*\.tsx?$/.test(base)) {
    violations.push(`[cleanliness] Forbidden mock/harness file in src/: ${rel}`);
    continue;
  }

  if (isTestFile(rel)) continue;

  const content = fs.readFileSync(absPath, "utf8");

  // Guard 2b: Production src/ must never import from tests/
  if (/(?:from|import\s*\()\s*["'](?:\.\.\/)+tests\//.test(content)) {
    violations.push(`[cleanliness] Production file imports from tests/: ${rel}`);
  }

  // Guard 1: Line-count ratchet (exclude generated protocol file)
  if (rel !== "src/client/protocol.generated.ts") {
    const lines = countLines(content);
    if (lines > MAX_NEW_FILE_LINES) {
      currentOverLimit[rel] = lines;
    }
  }

  // Guard 3a: Non-primitive raw <Button count & <Input fieldStyle guard
  if (!rel.startsWith("src/primitives/")) {
    rawButtonCount += (content.match(/<Button\b/g) ?? []).length;
    if (/<Input\b/.test(content) && !/\bfieldStyle\b/.test(content)) {
      violations.push(`[ui-guard] Raw <Input without fieldStyle in ${rel}`);
    }
  }

  // Guard 3b: UI design-system zero-regression checks
  if (rel !== "src/theme/overlay.ts" && /\bboxShadow\b/.test(content)) {
    violations.push(`[ui-guard] Forbidden boxShadow usage in ${rel}`);
  }
  if (rel.startsWith("src/screens/") && /<Dialog\b/.test(content)) {
    violations.push(`[ui-guard] Forbidden raw <Dialog in screens/: ${rel}`);
  }
  if (
    /<WebView\b/.test(content) &&
    rel !== "src/screens/literature/LazyArtifactWebView.tsx"
  ) {
    violations.push(`[ui-guard] Forbidden <WebView outside LazyArtifactWebView: ${rel}`);
  }
  if (rel.startsWith("src/screens/") && /<Collapsible\b/.test(content)) {
    violations.push(`[ui-guard] Forbidden raw <Collapsible in screens/: ${rel}`);
  }

  // Guard 3c: Non-token borderRadius & fontSize ratchets outside src/theme/
  if (!rel.startsWith("src/theme/")) {
    for (const match of content.matchAll(BORDER_RADIUS_LITERAL_RE)) {
      const literal = match[1];
      if (literal !== "0" && literal !== "999" && literal !== "9999") {
        violations.push(
          `[ui-guard] Forbidden numeric borderRadius (${literal}) in ${rel}; use RADIUS.* token`,
        );
      }
    }

    let halfCount = 0;
    let sub11Count = 0;
    for (const match of content.matchAll(FONT_SIZE_LITERAL_RE)) {
      const literal = match[1];
      hardcodedFontSizeCount++;
      if (literal.includes(".")) {
        halfCount++;
      }
      if (Number.parseFloat(literal) < 11) {
        sub11Count++;
      }
    }
    if (halfCount > 0) {
      currentHalfPixelFontSizes[rel] = halfCount;
    }
    if (sub11Count > 0) {
      currentSub11FontSizes[rel] = sub11Count;
    }
  }
}

if (UPDATE_MODE) {
  const sortedFiles = sortRecord(currentOverLimit);
  const payload = {
    maxNewFileLines: MAX_NEW_FILE_LINES,
    files: sortedFiles,
    halfPixelFontSizeFiles: sortRecord(currentHalfPixelFontSizes),
    sub11FontSizeFiles: sortRecord(currentSub11FontSizes),
  };
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(
    `Updated ${toPosix(path.relative(ROOT, BASELINE_PATH))} (${Object.keys(sortedFiles).length} files > ${MAX_NEW_FILE_LINES}L, ${Object.keys(currentHalfPixelFontSizes).length} half-px fontSize files, ${Object.keys(currentSub11FontSizes).length} <11px fontSize files).`,
  );
  process.exit(0);
}

if (!fs.existsSync(BASELINE_PATH)) {
  console.error(`Missing baseline file: ${toPosix(path.relative(ROOT, BASELINE_PATH))}`);
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
const allowedFiles = baseline.files ?? {};
const allowedHalfPixelFiles = baseline.halfPixelFontSizeFiles ?? {};
const allowedSub11Files = baseline.sub11FontSizeFiles ?? {};

for (const [rel, lines] of Object.entries(currentOverLimit)) {
  const limit = allowedFiles[rel];
  if (limit === undefined) {
    violations.push(
      `[line-ratchet] ${rel} has ${lines} lines (limit ${MAX_NEW_FILE_LINES} for new/unlisted files)`,
    );
  } else if (lines > limit) {
    violations.push(
      `[line-ratchet] ${rel} grew from ${limit} -> ${lines} lines (ratchet prohibits growth)`,
    );
  }
}

for (const [rel, count] of Object.entries(currentHalfPixelFontSizes)) {
  const limit = allowedHalfPixelFiles[rel];
  if (limit === undefined) {
    violations.push(
      `[font-ratchet] Forbidden half-pixel fontSize (${count}) in ${rel}; use TYPOGRAPHY.fontSize.*`,
    );
  } else if (count > limit) {
    violations.push(
      `[font-ratchet] Half-pixel fontSize in ${rel} grew from ${limit} -> ${count} (ratchet prohibits growth)`,
    );
  }
}

for (const [rel, count] of Object.entries(currentSub11FontSizes)) {
  const limit = allowedSub11Files[rel];
  if (limit === undefined) {
    violations.push(
      `[font-ratchet] Forbidden <11px fontSize (${count}) in ${rel}; use TYPOGRAPHY.fontSize.dense (11px) or larger`,
    );
  } else if (count > limit) {
    violations.push(
      `[font-ratchet] <11px fontSize in ${rel} grew from ${limit} -> ${count} (ratchet prohibits growth)`,
    );
  }
}

if (rawButtonCount > MAX_RAW_BUTTONS) {
  violations.push(
    `[ui-guard] Non-primitive raw <Button count grew from ${MAX_RAW_BUTTONS} -> ${rawButtonCount}`,
  );
}

if (hardcodedFontSizeCount > MAX_HARDCODED_FONT_SIZES) {
  violations.push(
    `[font-ratchet] Hardcoded numeric fontSize count grew from ${MAX_HARDCODED_FONT_SIZES} -> ${hardcodedFontSizeCount}`,
  );
}

if (violations.length > 0) {
  console.error(`Structure check failed with ${violations.length} violation(s):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(
  `Structure check passed: ${allSrcFiles.filter((f) => !isTestFile(toPosix(path.relative(ROOT, f)))).length} production files verified, 0 violations (raw <Button: ${rawButtonCount}/${MAX_RAW_BUTTONS}, hardcoded fontSize: ${hardcodedFontSizeCount}/${MAX_HARDCODED_FONT_SIZES}).`,
);
