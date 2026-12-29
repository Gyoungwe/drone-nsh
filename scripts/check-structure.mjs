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
 *    - Non-primitive raw `<Button` count <= MAX_RAW_BUTTONS (37)
 *    - Icon-only `<V2Button>` / `<PressableRow>` / `<Button>` must provide non-empty `accessibilityLabel` (`[a11y-guard]`)
 *    - Half-pixel `fontSize` literals outside `src/theme/`: 0 in new/unlisted files, ratchet-only in baseline
 *    - Sub-11px (`< 11`) `fontSize` literals outside `src/theme/`: 0 in new/unlisted files, ratchet-only in baseline
 *    - Total hardcoded numeric `fontSize` literals outside `src/theme/` <= MAX_HARDCODED_FONT_SIZES (453)
 *
 * Usage:
 *   node scripts/check-structure.mjs            # verify against baseline
 *   node scripts/check-structure.mjs --update   # regenerate baseline for files > 400 lines & fontSize ratchets
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lexSource } from "./audit-motion.mjs";
import { analyzeDesignRatchets, evaluateDesignRatchets } from "./check-design-ratchets.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const BASELINE_PATH = path.join(__dirname, "structure-baseline.json");
const MAX_NEW_FILE_LINES = 400;
const MAX_RAW_BUTTONS = 37;
const MAX_HARDCODED_FONT_SIZES = 453;

const BORDER_RADIUS_LITERAL_RE =
  /\bborder(?:TopLeft|TopRight|BottomLeft|BottomRight)?Radius\s*:\s*(\d+(?:\.\d+)?)\b/g;
const FONT_SIZE_LITERAL_RE = /\bfontSize\s*:\s*(\d+(?:\.\d+)?)\b/g;

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

/**
 * Collect identifiers in `codeOnly` that alias or wrap `fieldStyle` (e.g.
 * `import { fieldStyle as fs }`, `const control = () => fieldStyle(...)`, `function myField() { return fieldStyle(...); }`).
 */
function collectFieldStyleSymbols(noComments, codeOnly) {
  const symbols = new Set(["fieldStyle"]);
  for (const m of noComments.matchAll(/\bfieldStyle\s+as\s+([A-Za-z_$][\w$]*)\b/g)) {
    symbols.add(m[1]);
  }
  const hasFieldStyleSym = (snippet) => {
    const re = new RegExp(`\\b(?:${[...symbols].map(escapeRegExp).join("|")})\\b`);
    return re.test(snippet);
  };
  // Scan top-level/local `const|let|var <id> = ...` and `function <id>(...) { ... }` bindings.
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of codeOnly.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=/g)) {
      const name = m[1];
      if (symbols.has(name)) continue;
      let i = m.index + m[0].length;
      let brace = 0;
      let paren = 0;
      let bracket = 0;
      while (i < codeOnly.length) {
        const c = codeOnly[i];
        if (c === "{") brace++;
        else if (c === "}") {
          if (brace > 0) brace--;
          else break;
        } else if (c === "(") paren++;
        else if (c === ")") {
          if (paren > 0) paren--;
        } else if (c === "[") bracket++;
        else if (c === "]") {
          if (bracket > 0) bracket--;
        } else if (c === ";" && brace === 0 && paren === 0 && bracket === 0) {
          break;
        }
        i++;
      }
      if (hasFieldStyleSym(codeOnly.slice(m.index + m[0].length, i))) {
        symbols.add(name);
        changed = true;
      }
    }
    for (const m of codeOnly.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
      const name = m[1];
      if (symbols.has(name)) continue;
      const bodyStart = codeOnly.indexOf("{", m.index + m[0].length);
      if (bodyStart < 0) continue;
      let i = bodyStart + 1;
      let depth = 1;
      while (i < codeOnly.length && depth > 0) {
        if (codeOnly[i] === "{") depth++;
        else if (codeOnly[i] === "}") depth--;
        i++;
      }
      if (hasFieldStyleSym(codeOnly.slice(bodyStart, i))) {
        symbols.add(name);
        changed = true;
      }
    }
  }
  return symbols;
}

/** Extract every `<Input ...>` JSX opening tag from comment/string-masked `codeOnly`. */
function extractInputOpeningTags(codeOnly) {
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

/** Find the end index (exclusive) of a JSX opening tag starting at `<TagName` in `codeOnly`. */
function findJsxOpenTagEnd(codeOnly, startAfterTag) {
  let i = startAfterTag;
  let braceDepth = 0;
  while (i < codeOnly.length) {
    const c = codeOnly[i];
    if (c === "{") braceDepth++;
    else if (c === "}") {
      if (braceDepth > 0) braceDepth--;
    } else if (braceDepth === 0 && c === ">") {
      return i + 1;
    }
    i++;
  }
  return i;
}

/**
 * Parse top-level JSX attributes from a `<TagName ...>` opening tag (using `codeOnly` for
 * brace/structure tracking and `rawOpenTag` from `noComments` for literal values).
 */
function parseTopLevelJsxProps(openTag, rawOpenTag, tagName) {
  const props = new Map();
  const bodyEnd = openTag.endsWith("/>") ? openTag.length - 2 : openTag.length - 1;
  let i = 1 + tagName.length;
  while (i < bodyEnd) {
    while (i < bodyEnd && /\s/.test(openTag[i])) i++;
    if (i >= bodyEnd) break;
    if (openTag[i] === "{") {
      let depth = 1;
      i++;
      while (i < bodyEnd && depth > 0) {
        if (openTag[i] === "{") depth++;
        else if (openTag[i] === "}") depth--;
        i++;
      }
      continue;
    }
    if (!/[A-Za-z_$]/.test(openTag[i])) {
      i++;
      continue;
    }
    const nameStart = i;
    while (i < bodyEnd && /[A-Za-z0-9_$-]/.test(openTag[i])) i++;
    const name = openTag.slice(nameStart, i);
    while (i < bodyEnd && /\s/.test(openTag[i])) i++;
    if (openTag[i] !== "=") {
      props.set(name, { kind: "boolean", raw: "true" });
      continue;
    }
    i++; // skip '='
    while (i < bodyEnd && /\s/.test(openTag[i])) i++;
    if (i >= bodyEnd) break;
    if (openTag[i] === '"' || openTag[i] === "'") {
      const quote = openTag[i];
      const valStart = i;
      i++;
      while (i < bodyEnd && openTag[i] !== quote) i++;
      if (i < bodyEnd) i++;
      props.set(name, { kind: "string", raw: rawOpenTag.slice(valStart + 1, i - 1) });
    } else if (openTag[i] === "{") {
      const valStart = i;
      let depth = 1;
      i++;
      while (i < bodyEnd && depth > 0) {
        if (openTag[i] === "{") depth++;
        else if (openTag[i] === "}") depth--;
        i++;
      }
      props.set(name, { kind: "expr", raw: rawOpenTag.slice(valStart + 1, i - 1).trim() });
    }
  }
  return props;
}

function hasNonEmptyAccessibilityLabel(props) {
  const attr = props.get("accessibilityLabel");
  if (!attr) return false;
  if (attr.kind === "string") return attr.raw.trim().length > 0;
  if (attr.kind === "expr") {
    const v = attr.raw;
    if (!v || v === "undefined" || v === "null" || v === "false") return false;
    if (/^(?:""|''|``)$/.test(v)) return false;
    if (/^["'`]\s*["'`]$/.test(v)) return false;
    return true;
  }
  return false;
}

function isTruthyIconOnlyProp(props) {
  const attr = props.get("iconOnly");
  if (!attr) return false;
  if (attr.kind === "boolean") return true;
  if (attr.kind === "expr") {
    return !/^(?:false|undefined|null|0)$/.test(attr.raw);
  }
  return true;
}

/** Extract every `<TagName ...>...</TagName>` (or self-closing) from comment/string-masked `codeOnly`. */
function extractButtonElements(codeOnly, noComments, tagName) {
  const results = [];
  const prefix = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  let idx = 0;
  while ((idx = codeOnly.indexOf(prefix, idx)) !== -1) {
    const after = codeOnly[idx + prefix.length] ?? "";
    if (!/[\s/>]/.test(after)) {
      idx += prefix.length;
      continue;
    }
    const openEnd = findJsxOpenTagEnd(codeOnly, idx + prefix.length);
    const openTag = codeOnly.slice(idx, openEnd);
    const rawOpenTag = noComments.slice(idx, openEnd);
    const selfClosing = openTag.endsWith("/>");
    let body = "";
    let rawBody = "";
    if (!selfClosing) {
      let depth = 1;
      let cursor = openEnd;
      let matchedClose = -1;
      while (cursor < codeOnly.length && depth > 0) {
        const nextOpen = codeOnly.indexOf(prefix, cursor);
        const nextClose = codeOnly.indexOf(closeTag, cursor);
        if (nextClose === -1) break;
        if (nextOpen !== -1 && nextOpen < nextClose) {
          const nextAfter = codeOnly[nextOpen + prefix.length] ?? "";
          if (/[\s/>]/.test(nextAfter)) {
            const nestedEnd = findJsxOpenTagEnd(codeOnly, nextOpen + prefix.length);
            if (!codeOnly.slice(nextOpen, nestedEnd).endsWith("/>")) depth++;
            cursor = nestedEnd;
          } else {
            cursor = nextOpen + prefix.length;
          }
        } else {
          depth--;
          if (depth === 0) {
            matchedClose = nextClose;
            break;
          }
          cursor = nextClose + closeTag.length;
        }
      }
      if (matchedClose !== -1) {
        body = codeOnly.slice(openEnd, matchedClose);
        rawBody = noComments.slice(openEnd, matchedClose);
      }
    }
    results.push({ openTag, rawOpenTag, selfClosing, body, rawBody });
    idx = openEnd;
  }
  return results;
}

export function analyzeSourceFile(rel, content) {
  const violations = [];
  const { noComments, codeOnly, stringTokens } = lexSource(content);

  // Guard 2b: Production src/ must never import from tests/
  if (/(?:from|import\s*\()\s*["'](?:\.\.\/)+tests\//.test(noComments)) {
    violations.push(`[cleanliness] Production file imports from tests/: ${rel}`);
  }

  // Guard 1: Line-count ratchet (exclude generated protocol file)
  const lines = rel !== "src/client/protocol.generated.ts" ? countLines(content) : 0;

  // Guard 3a: Non-primitive raw <Button count & per-<Input> fieldStyle guard
  let rawButtonCount = 0;
  if (!rel.startsWith("src/primitives/")) {
    rawButtonCount = (codeOnly.match(/<Button\b/g) ?? []).length;
    const inputTags = extractInputOpeningTags(codeOnly);
    if (inputTags.length > 0) {
      const fieldStyleSymbols = collectFieldStyleSymbols(noComments, codeOnly);
      const fieldStyleRe = new RegExp(
        `\\b(?:${[...fieldStyleSymbols].map(escapeRegExp).join("|")})\\b`,
      );
      for (const tag of inputTags) {
        if (!fieldStyleRe.test(tag)) {
          violations.push(`[ui-guard] Raw <Input without fieldStyle in ${rel}`);
          break;
        }
      }
    }
  }

  // Guard 3b: UI design-system zero-regression checks
  if (!rel.startsWith("src/primitives/")) {
    for (const tagName of ["V2Button", "PressableRow", "Button"]) {
      for (const el of extractButtonElements(codeOnly, noComments, tagName)) {
        const props = parseTopLevelJsxProps(el.openTag, el.rawOpenTag, tagName);
        if (hasNonEmptyAccessibilityLabel(props)) continue;
        const isIconOnlyProp = isTruthyIconOnlyProp(props);
        const hasIconPropOnly = props.has("icon") && (el.selfClosing || el.rawBody.trim().length === 0);
        const hasIconChild = /<(?:UiIcon|Icon|Svg)\b/.test(el.body);
        const hasTextChild = /<Text\b/.test(el.body);
        if (isIconOnlyProp || hasIconPropOnly || (hasIconChild && !hasTextChild)) {
          violations.push(
            `[a11y-guard] Icon-only <${tagName}> missing accessibilityLabel in ${rel}`,
          );
          break;
        }
      }
    }
  }
  if (rel !== "src/theme/overlay.ts" && /\bboxShadow\b/.test(codeOnly)) {
    violations.push(`[ui-guard] Forbidden boxShadow usage in ${rel}`);
  }
  if (rel.startsWith("src/screens/") && /<Dialog\b/.test(codeOnly)) {
    violations.push(`[ui-guard] Forbidden raw <Dialog in screens/: ${rel}`);
  }
  if (
    /<WebView\b/.test(codeOnly) &&
    rel !== "src/screens/literature/LazyArtifactWebView.tsx"
  ) {
    violations.push(`[ui-guard] Forbidden <WebView outside LazyArtifactWebView: ${rel}`);
  }
  if (rel.startsWith("src/screens/") && /<Collapsible\b/.test(codeOnly)) {
    violations.push(`[ui-guard] Forbidden raw <Collapsible in screens/: ${rel}`);
  }

  // Guard 3c: Non-token borderRadius & fontSize ratchets outside src/theme/
  let hardcodedFontSizeCount = 0;
  let halfCount = 0;
  let sub11Count = 0;
  if (!rel.startsWith("src/theme/")) {
    for (const match of codeOnly.matchAll(BORDER_RADIUS_LITERAL_RE)) {
      const literal = match[1];
      if (literal !== "0" && literal !== "999" && literal !== "9999") {
        violations.push(
          `[ui-guard] Forbidden numeric borderRadius (${literal}) in ${rel}; use RADIUS.* token`,
        );
      }
    }

    for (const match of codeOnly.matchAll(FONT_SIZE_LITERAL_RE)) {
      const literal = match[1];
      hardcodedFontSizeCount++;
      if (literal.includes(".")) {
        halfCount++;
      }
      if (Number.parseFloat(literal) < 11) {
        sub11Count++;
      }
    }
  }

  const designRatchets = analyzeDesignRatchets(rel, codeOnly, noComments, stringTokens);

  return {
    violations,
    lines,
    rawButtonCount,
    hardcodedFontSizeCount,
    halfCount,
    sub11Count,
    ...designRatchets,
  };
}

function runCli() {
  const UPDATE_MODE = process.argv.includes("--update");
  const allSrcFiles = walkFiles(SRC_DIR).sort();
  const violations = [];
  const currentOverLimit = {};
  const currentHalfPixelFontSizes = {};
  const currentSub11FontSizes = {};
  const currentForbiddenSpacing = {};
  const currentInputMissingFocus = {};
  const currentRawBreakpoints = {};
  const currentNoAllCapsHeading = {};
  const currentNoEmDashCopy = {};
  const currentBoxInBox = {};
  let rawButtonCount = 0;
  let hardcodedFontSizeCount = 0;
  let countBadgeTotal = 0;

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
    const res = analyzeSourceFile(rel, content);
    violations.push(...res.violations);
    rawButtonCount += res.rawButtonCount;
    hardcodedFontSizeCount += res.hardcodedFontSizeCount;

    if (res.lines > MAX_NEW_FILE_LINES) {
      currentOverLimit[rel] = res.lines;
    }
    if (res.halfCount > 0) {
      currentHalfPixelFontSizes[rel] = res.halfCount;
    }
    if (res.sub11Count > 0) {
      currentSub11FontSizes[rel] = res.sub11Count;
    }
    if (res.forbiddenSpacingCount > 0) {
      currentForbiddenSpacing[rel] = res.forbiddenSpacingCount;
    }
    if (res.inputMissingFocusCount > 0) {
      currentInputMissingFocus[rel] = res.inputMissingFocusCount;
    }
    if (res.rawBreakpointCount > 0) {
      currentRawBreakpoints[rel] = res.rawBreakpointCount;
    }
    if (res.noAllCapsHeadingCount > 0) {
      currentNoAllCapsHeading[rel] = res.noAllCapsHeadingCount;
    }
    if (res.noEmDashCopyCount > 0) {
      currentNoEmDashCopy[rel] = res.noEmDashCopyCount;
    }
    if (res.boxInBoxCount > 0) {
      currentBoxInBox[rel] = res.boxInBoxCount;
    }
    countBadgeTotal += res.countBadgeCount;
  }

  if (UPDATE_MODE) {
    const sortedFiles = sortRecord(currentOverLimit);
    const payload = {
      maxNewFileLines: MAX_NEW_FILE_LINES,
      files: sortedFiles,
      halfPixelFontSizeFiles: sortRecord(currentHalfPixelFontSizes),
      sub11FontSizeFiles: sortRecord(currentSub11FontSizes),
      forbiddenSpacingFiles: sortRecord(currentForbiddenSpacing),
      inputMissingFocusFiles: sortRecord(currentInputMissingFocus),
      rawBreakpointFiles: sortRecord(currentRawBreakpoints),
      noAllCapsHeadingFiles: sortRecord(currentNoAllCapsHeading),
      noEmDashCopyFiles: sortRecord(currentNoEmDashCopy),
      countBadgeMax: countBadgeTotal,
      boxInBoxFiles: sortRecord(currentBoxInBox),
    };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
    console.log(
      `Updated ${toPosix(path.relative(ROOT, BASELINE_PATH))} (${Object.keys(sortedFiles).length} files > ${MAX_NEW_FILE_LINES}L, ${Object.keys(currentHalfPixelFontSizes).length} half-px fontSize files, ${Object.keys(currentSub11FontSizes).length} <11px fontSize files, ${Object.keys(currentForbiddenSpacing).length} spacing files, ${Object.keys(currentInputMissingFocus).length} input-focus files, ${Object.keys(currentRawBreakpoints).length} raw-breakpoint files, ${Object.keys(currentNoAllCapsHeading).length} all-caps files, ${Object.keys(currentNoEmDashCopy).length} em-dash files, ${countBadgeTotal} CountBadges, ${Object.keys(currentBoxInBox).length} box-in-box files).`,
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

  violations.push(
    ...evaluateDesignRatchets(
      {
        forbiddenSpacingFiles: currentForbiddenSpacing,
        inputMissingFocusFiles: currentInputMissingFocus,
        rawBreakpointFiles: currentRawBreakpoints,
        noAllCapsHeadingFiles: currentNoAllCapsHeading,
        noEmDashCopyFiles: currentNoEmDashCopy,
        countBadgeTotal,
        boxInBoxFiles: currentBoxInBox,
      },
      baseline,
    ),
  );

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
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  runCli();
}
