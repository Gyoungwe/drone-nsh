#!/usr/bin/env node
/**
 * Zero-dependency structural ratchet & UI guardrail checker for drone-nsh.
 *
 * Enforces:
 * 1. File line-count ratchet on production `src/` .ts/.tsx files (excluding `*.test.*` & `protocol.generated.ts`):
 *    - New / unlisted files MUST be <= MAX_NEW_FILE_LINES (450).
 *    - Existing files in `scripts/structure-baseline.json` may shrink, NEVER grow.
 * 2. Production `src/` cleanliness:
 *    - Zero `__*harness*__.tsx`, zero `__*.tsx`, zero `mock-*.ts` inside `src/`.
 *    - Zero imports from `tests/` inside production `src/` files.
 * 3. UI design-system zero-regression guards on production `src/` (excluding `*.test.*`):
 *    - `boxShadow` restricted to src/theme/overlay.ts
 *    - `<Dialog` in `src/screens/` === 0
 *    - `<WebView` outside `LazyArtifactWebView.tsx` === 0
 *    - `<Collapsible` in `src/screens/` === 0
 *
 * Usage:
 *   node scripts/check-structure.mjs            # verify against baseline
 *   node scripts/check-structure.mjs --update   # regenerate baseline for files > 450 lines
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const BASELINE_PATH = path.join(__dirname, "structure-baseline.json");
const MAX_NEW_FILE_LINES = 450;

const UPDATE_MODE = process.argv.includes("--update");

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

const allSrcFiles = walkFiles(SRC_DIR).sort();
const violations = [];
const currentOverLimit = {};
const MAX_RAW_BUTTONS = 117;
let rawButtonCount = 0;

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

  rawButtonCount += (content.match(/<Button\b/g) ?? []).length;

  // Guard 3: UI design-system zero-regression checks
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
}

if (UPDATE_MODE) {
  const sorted = Object.fromEntries(
    Object.entries(currentOverLimit).sort(([a], [b]) => a.localeCompare(b)),
  );
  const payload = {
    maxNewFileLines: MAX_NEW_FILE_LINES,
    files: sorted,
  };
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(
    `Updated ${toPosix(path.relative(ROOT, BASELINE_PATH))} (${Object.keys(sorted).length} files > ${MAX_NEW_FILE_LINES}L).`,
  );
  process.exit(0);
}

if (!fs.existsSync(BASELINE_PATH)) {
  console.error(`Missing baseline file: ${toPosix(path.relative(ROOT, BASELINE_PATH))}`);
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
const allowedFiles = baseline.files ?? {};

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

if (rawButtonCount > MAX_RAW_BUTTONS) {
  violations.push(`[ui-guard] Raw <Button count grew from ${MAX_RAW_BUTTONS} -> ${rawButtonCount}`);
}

if (violations.length > 0) {
  console.error(`Structure check failed with ${violations.length} violation(s):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(
  `Structure check passed: ${allSrcFiles.filter((f) => !isTestFile(toPosix(path.relative(ROOT, f)))).length} production files verified, 0 violations.`,
);
