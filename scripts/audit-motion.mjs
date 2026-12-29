#!/usr/bin/env node
/**
 * Zero-dependency static motion & material guardrail auditor for drone-nsh (Item #509).
 *
 * Usage:
 *   node scripts/audit-motion.mjs --base <sha>          # audit added/modified/untracked files since <sha>
 *   node scripts/audit-motion.mjs --all                 # audit all production src/ files (+ App.tsx, DroneApp.tsx)
 *   node scripts/audit-motion.mjs --root <dir> --base <sha>
 *   node scripts/audit-motion.mjs --json                # machine-readable JSON output
 *   node scripts/audit-motion.mjs --warn                # report violations without non-zero exit
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, "..");

export const MAX_CHANGED_FILE_LINES = 400;

export const WEBVIEW_COLOR_ALLOWLIST = new Set([
  "src/screens/literature/LazyArtifactWebView.tsx",
  "src/screens/literature/reader-continuous-pdf.ts",
]);

export const FORBIDDEN_LAYOUT_CONTAINERS = [
  "WorkbenchShell",
  "ResizablePanelGroup",
  "DockArea",
  "List",
  "Scroll",
  "DataTable",
  "Tree",
];

const FORBIDDEN_LAYOUT_CONTAINER_RE = new RegExp(
  `(${FORBIDDEN_LAYOUT_CONTAINERS.join("|")})`,
  "i",
);

const RAW_NSH_MOTION_IMPORTS = new Set([
  "Animated",
  "createMotion",
  "createAnimatedValue",
  "LayoutAnimation",
]);

const MOTION_INDICATOR_IMPORTS = new Set([
  "Animated",
  "createMotion",
  "createAnimatedValue",
  "createSpringMotion",
  "springTo",
  "motionTransition",
  "RevealCard",
  "IconSwap",
  "SlidingIndicator",
  "RollingNumber",
  "BreathingPulse",
  "HorizonStreamBar",
  "ToastStack",
  "Toast",
  "Sheet",
]);

const MOVING_OVERLAY_FILES = new Set([
  "src/primitives/ToastHost.tsx",
  "src/primitives/EditorialModal.tsx",
  "src/screens/knowledge/KnowledgeGraphView.tsx",
  "src/screens/knowledge/KnowledgeGraphOverlays.tsx",
  "src/screens/knowledge/GraphFocusCard.tsx",
  "src/screens/settings/UsageBentoRow1.tsx",
]);

const OVERLAY_FILE_RE = /(?:Popover|Modal|Sheet|Dialog)[^/]*\.tsx$/;

export function isOverlayMotionFile(rel) {
  const posix = toPosix(rel);
  return (
    MOVING_OVERLAY_FILES.has(posix) ||
    OVERLAY_FILE_RE.test(posix) ||
    posix === "src/motion/popup.ts" ||
    posix === "src/primitives/Overlays.tsx"
  );
}

const KNOWN_DURATION_TOKENS = {
  instant: 0,
  micro: 120,
  short: 160,
  standard: 200,
  spatial: 240,
  loop: 1600,
};

function resolveDurationExpr(raw) {
  const trimmed = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const strTier = trimmed.match(/^["'`]([A-Za-z_][\w]*)["'`]$/);
  if (strTier && Object.prototype.hasOwnProperty.call(KNOWN_DURATION_TOKENS, strTier[1])) {
    return KNOWN_DURATION_TOKENS[strTier[1]];
  }
  const tok = trimmed.match(/^DURATION\.([A-Za-z_][\w]*)$/);
  if (tok && Object.prototype.hasOwnProperty.call(KNOWN_DURATION_TOKENS, tok[1])) {
    return KNOWN_DURATION_TOKENS[tok[1]];
  }
  return null;
}

function findJsxOpenTag(codeOnly, startIdx) {
  let i = startIdx;
  if (codeOnly[i] === "<") {
    let angleDepth = 0;
    while (i < codeOnly.length) {
      const c = codeOnly[i];
      if (c === "<") angleDepth++;
      else if (c === ">") {
        angleDepth--;
        if (angleDepth === 0) { i++; break; }
      }
      i++;
    }
  }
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

function extractBalancedBraces(src, openBraceIdx) {
  let depth = 0;
  for (let i = openBraceIdx; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(openBraceIdx, i + 1);
    }
  }
  return src.slice(openBraceIdx);
}

function extractBalancedParens(src, openParenIdx) {
  let depth = 0;
  for (let i = openParenIdx; i < src.length; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")") {
      depth--;
      if (depth === 0) return src.slice(openParenIdx, i + 1);
    }
  }
  return src.slice(openParenIdx);
}

/**
 * Split top-level comma-separated arguments inside a balanced `(...)` slice
 * (expects `codeOnly` so strings/comments cannot distort delimiter depth).
 */
function splitTopLevelArgs(parenBlock) {
  if (!parenBlock.startsWith("(") || !parenBlock.endsWith(")")) return [];
  const inner = parenBlock.slice(1, -1);
  const args = [];
  let start = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "(") paren++;
    else if (ch === ")") { if (paren > 0) paren--; }
    else if (ch === "{") brace++;
    else if (ch === "}") { if (brace > 0) brace--; }
    else if (ch === "[") bracket++;
    else if (ch === "]") { if (bracket > 0) bracket--; }
    else if (ch === "," && paren === 0 && brace === 0 && bracket === 0) {
      args.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  const tail = inner.slice(start);
  if (tail.trim().length > 0) args.push(tail);
  return args;
}

/**
 * Find the value expression of a top-level property `propName` inside a balanced `{ ... }`
 * object literal (ignoring nested `{ ... }` / `[ ... ]` / `( ... )` sub-expressions).
 */
function extractTopLevelObjectPropValue(objBlock, propName) {
  if (!objBlock.startsWith("{") || !objBlock.endsWith("}")) return null;
  const inner = objBlock.slice(1, -1);
  let i = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let atEntryStart = true;

  while (i < inner.length) {
    const ch = inner[i];
    if (paren === 0 && brace === 0 && bracket === 0) {
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === ",") {
        atEntryStart = true;
        i++;
        continue;
      }
      if (atEntryStart) {
        if (inner.slice(i, i + 3) === "...") {
          atEntryStart = false;
          i += 3;
          continue;
        }
        const keyMatch = inner.slice(i).match(/^([A-Za-z_$][\w$]*)\s*:/);
        if (keyMatch) {
          const key = keyMatch[1];
          const valStart = i + keyMatch[0].length;
          let j = valStart;
          let vp = 0;
          let vb = 0;
          let vk = 0;
          while (j < inner.length) {
            const c = inner[j];
            if (c === "(") vp++;
            else if (c === ")") { if (vp > 0) vp--; }
            else if (c === "{") vb++;
            else if (c === "}") { if (vb > 0) vb--; }
            else if (c === "[") vk++;
            else if (c === "]") { if (vk > 0) vk--; }
            else if (c === "," && vp === 0 && vb === 0 && vk === 0) break;
            j++;
          }
          if (key === propName) {
            return inner.slice(valStart, j).trim();
          }
          i = j;
          atEntryStart = false;
          continue;
        }
        atEntryStart = false;
      }
    }
    if (ch === "(") paren++;
    else if (ch === ")") { if (paren > 0) paren--; }
    else if (ch === "{") brace++;
    else if (ch === "}") { if (brace > 0) brace--; }
    else if (ch === "[") bracket++;
    else if (ch === "]") { if (bracket > 0) bracket--; }
    i++;
  }
  return null;
}

/**
 * Scan top-level JSX attributes on an opening tag (`<Comp a={1} b c="x">`).
 * Returns `{ name, valueStart, valueEnd, offset }` where `valueStart === -1` for boolean shorthand.
 */
function scanJsxTagAttributes(openTag) {
  const attrs = [];
  let i = 1; // skip '<'
  while (i < openTag.length && /[A-Za-z0-9_$.]/.test(openTag[i])) i++;
  // Skip optional TypeScript generic args: `<Comp<T>>`
  if (openTag[i] === "<") {
    let angle = 0;
    while (i < openTag.length) {
      if (openTag[i] === "<") angle++;
      else if (openTag[i] === ">") {
        angle--;
        if (angle === 0) { i++; break; }
      }
      i++;
    }
  }
  while (i < openTag.length) {
    while (i < openTag.length && /\s/.test(openTag[i])) i++;
    if (i >= openTag.length || openTag[i] === ">" || openTag[i] === "/") break;
    if (openTag[i] === "{") {
      // Spread attribute `{...props}`
      const block = extractBalancedBraces(openTag, i);
      i += block.length;
      continue;
    }
    if (!/[A-Za-z_$]/.test(openTag[i])) {
      i++;
      continue;
    }
    const nameStart = i;
    while (i < openTag.length && /[A-Za-z0-9_$-]/.test(openTag[i])) i++;
    const name = openTag.slice(nameStart, i);
    while (i < openTag.length && /\s/.test(openTag[i])) i++;
    if (openTag[i] !== "=") {
      attrs.push({ name, valueStart: -1, valueEnd: -1, offset: nameStart });
      continue;
    }
    i++; // skip '='
    while (i < openTag.length && /\s/.test(openTag[i])) i++;
    if (openTag[i] === "{") {
      const block = extractBalancedBraces(openTag, i);
      attrs.push({ name, valueStart: i, valueEnd: i + block.length, offset: nameStart });
      i += block.length;
    } else if (openTag[i] === '"' || openTag[i] === "'") {
      const q = openTag[i];
      const start = i++;
      while (i < openTag.length && openTag[i] !== q) i++;
      if (i < openTag.length) i++;
      attrs.push({ name, valueStart: start, valueEnd: i, offset: nameStart });
    }
  }
  return attrs;
}

const MAX_CANVAS_LOOP_FPS = 30;
const LIVE_EYES_GUARD_RE =
  /\b(?:active|isActive|visible|isVisible|liveEyes|liveEyeActive|liveActive|shown|open|focused|motionAllowed)\b/i;

const GLASS_SURFACE_ROLES = new Set(["floating", "pill", "chrome"]);
const MOTION_GLASS_ROLES = new Set(["floating", "pill"]);

const BANNED_MOTION_PRESETS = new Set([
  "bounceIn",
  "popIn",
  "jello",
  "rubberBand",
  "tada",
  "wiggle",
  "swing",
  "heartbeat",
  "flash",
  "bob",
  "float",
  "sway",
]);

function toPosix(p) {
  return p.split(path.sep).join("/");
}

export function countLines(content) {
  if (!content) return 0;
  const lines = content.split("\n");
  return lines.at(-1) === "" ? lines.length - 1 : lines.length;
}

export function isTestFile(rel) {
  return /\.test\.tsx?$/.test(rel) || rel.startsWith("tests/");
}

export function isAuditableSourceFile(rel) {
  const posix = toPosix(rel);
  if (isTestFile(posix)) return false;
  if (posix === "src/client/protocol.generated.ts") return false;
  if (posix === "App.tsx" || posix === "DroneApp.tsx") return true;
  return posix.startsWith("src/") && /\.(ts|tsx)$/.test(posix);
}

/**
 * Lightweight TS/TSX lexical masker that preserves exact line numbers & column offsets.
 *
 * Returns:
 * - `noComments`: comments replaced with spaces (preserves strings/templates/regexes & newlines)
 * - `codeOnly`: comments AND string/template literal text & regexes replaced with spaces
 *   (preserves `${...}` code expressions inside template literals!)
 * - `stringTokens`: list of `{ value, start, end, line }` for string/template quasis
 */
export function lexSource(source) {
  const n = source.length;
  const noComments = new Array(n);
  const codeOnly = new Array(n);
  const stringTokens = [];

  let i = 0;
  let line = 1;
  let prevSignificant = "";
  const templateBraceDepths = [];

  const setChar = (idx, ch, maskComment, maskString) => {
    const isNl = ch === "\n";
    noComments[idx] = maskComment && !isNl ? " " : ch;
    codeOnly[idx] = (maskComment || maskString) && !isNl ? " " : ch;
  };

  const canStartRegex = () => {
    if (!prevSignificant) return true;
    return /^[(\[{,;:=\!?&|^~+\-*%<>]$/.test(prevSignificant) ||
      prevSignificant === "return" ||
      prevSignificant === "case" ||
      prevSignificant === "typeof" ||
      prevSignificant === "void" ||
      prevSignificant === "in" ||
      prevSignificant === "of" ||
      prevSignificant === "=>";
  };

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : "";

    // Line comment
    if (ch === "/" && next === "/") {
      while (i < n && source[i] !== "\n") {
        setChar(i, source[i], true, true);
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      setChar(i, ch, true, true);
      setChar(i + 1, next, true, true);
      i += 2;
      while (i < n) {
        if (source[i] === "\n") line++;
        if (source[i] === "*" && source[i + 1] === "/") {
          setChar(i, source[i], true, true);
          setChar(i + 1, source[i + 1], true, true);
          i += 2;
          break;
        }
        setChar(i, source[i], true, true);
        i++;
      }
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      const startLine = line;
      setChar(i, ch, false, false);
      i++;
      let val = "";
      while (i < n) {
        const c = source[i];
        if (c === "\n") line++;
        if (c === "\\" && i + 1 < n) {
          setChar(i, c, false, true);
          setChar(i + 1, source[i + 1], false, true);
          val += c + source[i + 1];
          if (source[i + 1] === "\n") line++;
          i += 2;
          continue;
        }
        if (c === quote) {
          setChar(i, c, false, false);
          i++;
          break;
        }
        setChar(i, c, false, true);
        val += c;
        i++;
      }
      stringTokens.push({ value: val, start, end: i, line: startLine });
      prevSignificant = quote;
      continue;
    }

    // Template literal start or continuation after `${...}`
    if (ch === "`") {
      const start = i;
      const startLine = line;
      setChar(i, ch, false, false);
      i++;
      let val = "";
      while (i < n) {
        const c = source[i];
        if (c === "\n") line++;
        if (c === "\\" && i + 1 < n) {
          setChar(i, c, false, true);
          setChar(i + 1, source[i + 1], false, true);
          val += c + source[i + 1];
          if (source[i + 1] === "\n") line++;
          i += 2;
          continue;
        }
        if (c === "$" && source[i + 1] === "{") {
          stringTokens.push({ value: val, start, end: i, line: startLine });
          setChar(i, c, false, false);
          setChar(i + 1, "{", false, false);
          i += 2;
          templateBraceDepths.push(0);
          prevSignificant = "{";
          break;
        }
        if (c === "`") {
          stringTokens.push({ value: val, start, end: i + 1, line: startLine });
          setChar(i, c, false, false);
          i++;
          prevSignificant = "`";
          break;
        }
        setChar(i, c, false, true);
        val += c;
        i++;
      }
      continue;
    }

    // Track braces inside template `${...}`
    if (templateBraceDepths.length > 0) {
      if (ch === "{") {
        templateBraceDepths[templateBraceDepths.length - 1]++;
      } else if (ch === "}") {
        if (templateBraceDepths[templateBraceDepths.length - 1] === 0) {
          templateBraceDepths.pop();
          setChar(i, ch, false, false);
          i++;
          // Resume template literal tail
          const start = i;
          const startLine = line;
          let val = "";
          while (i < n) {
            const c = source[i];
            if (c === "\n") line++;
            if (c === "\\" && i + 1 < n) {
              setChar(i, c, false, true);
              setChar(i + 1, source[i + 1], false, true);
              val += c + source[i + 1];
              if (source[i + 1] === "\n") line++;
              i += 2;
              continue;
            }
            if (c === "$" && source[i + 1] === "{") {
              stringTokens.push({ value: val, start, end: i, line: startLine });
              setChar(i, c, false, false);
              setChar(i + 1, "{", false, false);
              i += 2;
              templateBraceDepths.push(0);
              prevSignificant = "{";
              break;
            }
            if (c === "`") {
              stringTokens.push({ value: val, start, end: i + 1, line: startLine });
              setChar(i, c, false, false);
              i++;
              prevSignificant = "`";
              break;
            }
            setChar(i, c, false, true);
            val += c;
            i++;
          }
          continue;
        }
        templateBraceDepths[templateBraceDepths.length - 1]--;
      }
    }

    // Regex literal
    if (ch === "/" && next !== "/" && next !== "*" && canStartRegex()) {
      // Avoid confusing JSX closing tags `</View>`
      if (prevSignificant !== "<") {
        setChar(i, ch, false, false);
        i++;
        let inClass = false;
        while (i < n && source[i] !== "\n") {
          const c = source[i];
          if (c === "\\" && i + 1 < n) {
            setChar(i, c, false, true);
            setChar(i + 1, source[i + 1], false, true);
            i += 2;
            continue;
          }
          if (c === "[") inClass = true;
          else if (c === "]") inClass = false;
          else if (c === "/" && !inClass) {
            setChar(i, c, false, false);
            i++;
            while (i < n && /[a-z]/i.test(source[i])) {
              setChar(i, source[i], false, true);
              i++;
            }
            break;
          }
          setChar(i, c, false, true);
          i++;
        }
        prevSignificant = "/";
        continue;
      }
    }

    // Normal code character
    if (ch === "\n") line++;
    setChar(i, ch, false, false);

    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(source[j])) {
        setChar(j, source[j], false, false);
        j++;
      }
      prevSignificant = source.slice(i, j);
      i = j;
      continue;
    }

    if (ch === "=" && next === ">") {
      setChar(i + 1, next, false, false);
      prevSignificant = "=>";
      i += 2;
      continue;
    }

    if (!/\s/.test(ch)) {
      prevSignificant = ch;
    }
    i++;
  }

  return {
    noComments: noComments.join(""),
    codeOnly: codeOnly.join(""),
    stringTokens,
  };
}

function indexToLine(source, index) {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source[i] === "\n") line++;
  }
  return line;
}

function findPragmaNear(rawLines, lineNum, pragma) {
  const start = Math.max(0, lineNum - 3); // up to 2 lines above + same line
  const end = Math.min(rawLines.length - 1, lineNum - 1);
  for (let i = start; i <= end; i++) {
    if (rawLines[i].includes(pragma)) return rawLines[i];
  }
  return null;
}

function hasPragmaNear(rawLines, lineNum, pragma) {
  return findPragmaNear(rawLines, lineNum, pragma) !== null;
}

function checkLocalLayoutPragma(rawLines, lineNum) {
  const pragmaLine = findPragmaNear(rawLines, lineNum, "motion-audit: local-layout");
  if (!pragmaLine) {
    return { ok: false, reason: "requires `// motion-audit: local-layout` pragma within 2 lines above" };
  }
  const boundMatch = pragmaLine.match(/<=\s*(\d+)/);
  if (boundMatch && Number(boundMatch[1]) > 12) {
    return {
      ok: false,
      reason: `local-layout child bound <=${boundMatch[1]} exceeds maximum allowed 12`,
    };
  }
  return { ok: true };
}

/**
 * Parse ES import statements from comment-stripped source to track direct & aliased bindings.
 */
function parseImports(noComments) {
  const named = []; // { imported, local, source, index }
  const namespaces = []; // { local, source, index }

  // Named imports: import { a, b as c, type d } from "pkg"
  const namedRe = /\bimport\s+(?!type\b)(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  let m;
  while ((m = namedRe.exec(noComments)) !== null) {
    const specifiers = m[1];
    const fromSource = m[2];
    for (const part of specifiers.split(",")) {
      const cleaned = part.trim();
      if (!cleaned || /^type\s+/.test(cleaned)) continue;
      const asMatch = cleaned.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        named.push({ imported: asMatch[1], local: asMatch[2], source: fromSource, index: m.index });
      } else if (/^[A-Za-z_$][\w$]*$/.test(cleaned)) {
        named.push({ imported: cleaned, local: cleaned, source: fromSource, index: m.index });
      }
    }
  }

  // Namespace imports: import * as ns from "pkg"
  const nsRe = /\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*["']([^"']+)["']/g;
  while ((m = nsRe.exec(noComments)) !== null) {
    namespaces.push({ local: m[1], source: m[2], index: m.index });
  }

  return { named, namespaces };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Audit a single file's source text and return an array of structured violations.
 */
export function auditSource(relPath, content, options = {}) {
  const rel = toPosix(relPath);
  const violations = [];
  const rawLines = content.split("\n");
  const { noComments, codeOnly, stringTokens } = lexSource(content);
  const imports = parseImports(noComments);

  const isThemeFile = rel.startsWith("src/theme/");
  const isMotionFile = rel.startsWith("src/motion/");
  const isColorAllowlisted = isThemeFile || WEBVIEW_COLOR_ALLOWLIST.has(rel);

  const add = (rule, line, message) => {
    violations.push({ file: rel, line, rule, message });
  };

  // ---------------------------------------------------------------------------
  // Rule 1: Line count limit (<= 400 for changed/new production files)
  // ---------------------------------------------------------------------------
  if (options.checkLineLimit) {
    const lineCount = countLines(content);
    const limit = options.maxLines ?? MAX_CHANGED_FILE_LINES;
    if (lineCount > limit) {
      add(
        "max-file-lines",
        lineCount,
        `File has ${lineCount} lines (limit ${limit} for added/modified files in Item #509)`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 2: Zero ignoreReduceMotion anywhere
  // ---------------------------------------------------------------------------
  for (const m of codeOnly.matchAll(/\bignoreReduceMotion\b/g)) {
    add(
      "no-ignore-reduce-motion",
      indexToLine(content, m.index),
      "Forbidden `ignoreReduceMotion` usage; all animations must respect reduceMotion()",
    );
  }

  // ---------------------------------------------------------------------------
  // Rule 3: Zero LayoutAnimation / LayoutAnimation.configureNext (direct + aliased)
  // ---------------------------------------------------------------------------
  const layoutAliases = new Set(["LayoutAnimation"]);
  for (const imp of imports.named) {
    if (imp.imported === "LayoutAnimation") {
      layoutAliases.add(imp.local);
      add(
        "no-global-layout-animation",
        indexToLine(content, imp.index),
        `Forbidden import of LayoutAnimation${imp.local !== imp.imported ? ` as ${imp.local}` : ""} (causes global layout jank #2066)`,
      );
    }
  }
  for (const alias of layoutAliases) {
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\s*\\.\\s*configureNext\\b`, "g");
    for (const m of codeOnly.matchAll(re)) {
      add(
        "no-global-layout-animation",
        indexToLine(content, m.index),
        `Forbidden global ${alias}.configureNext() call`,
      );
    }
  }
  for (const ns of imports.namespaces) {
    if (ns.source === "nsh") {
      const re = new RegExp(`\\b${escapeRegExp(ns.local)}\\s*\\.\\s*LayoutAnimation\\b`, "g");
      for (const m of codeOnly.matchAll(re)) {
        add(
          "no-global-layout-animation",
          indexToLine(content, m.index),
          `Forbidden namespace access ${ns.local}.LayoutAnimation`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 4: Raw nsh motion primitives outside src/motion/** (direct + aliased)
  // ---------------------------------------------------------------------------
  if (!isMotionFile) {
    for (const imp of imports.named) {
      if (imp.source === "nsh" && RAW_NSH_MOTION_IMPORTS.has(imp.imported)) {
        if (imp.imported === "LayoutAnimation") continue; // already reported above
        add(
          "no-raw-nsh-motion-import",
          indexToLine(content, imp.index),
          `Raw nsh motion import \`${imp.imported}\` outside src/motion/**; route through src/motion`,
        );
      }
    }
    for (const ns of imports.namespaces) {
      if (ns.source === "nsh") {
        for (const sym of ["Animated", "createMotion", "createAnimatedValue"]) {
          const re = new RegExp(`\\b${escapeRegExp(ns.local)}\\s*\\.\\s*${sym}\\b`, "g");
          for (const m of codeOnly.matchAll(re)) {
            add(
              "no-raw-nsh-motion-import",
              indexToLine(content, m.index),
              `Raw nsh motion access \`${ns.local}.${sym}\` outside src/motion/**; route through src/motion`,
            );
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 5: Restricted animateLayout / animateLocalLayout
  // ---------------------------------------------------------------------------
  const animateLocalAliases = new Set(["animateLocalLayout"]);
  for (const imp of imports.named) {
    if (imp.imported === "animateLocalLayout") {
      animateLocalAliases.add(imp.local);
    }
  }

  const fileBaseName = path.basename(rel, path.extname(rel));
  const isForbiddenContainerFile = FORBIDDEN_LAYOUT_CONTAINER_RE.test(fileBaseName);

  // 5a. Raw .animateLayout( calls
  for (const m of codeOnly.matchAll(/([A-Za-z_$][\w$.]*)?\s*\.\s*animateLayout\s*\(/g)) {
    const lineNum = indexToLine(content, m.index);
    const receiver = m[1] || "";

    // Inside src/motion/**, allow the audited wrapper implementation itself
    if (isMotionFile && /\bfunction\s+animateLocalLayout\b/.test(codeOnly)) {
      continue;
    }

    if (isForbiddenContainerFile || FORBIDDEN_LAYOUT_CONTAINER_RE.test(receiver)) {
      add(
        "restricted-animate-layout",
        lineNum,
        `Forbidden .animateLayout() on/inside container \`${receiver || fileBaseName}\` (prohibited container list)`,
      );
      continue;
    }

    const pragmaCheck = checkLocalLayoutPragma(rawLines, lineNum);
    if (!pragmaCheck.ok) {
      add(
        "restricted-animate-layout",
        lineNum,
        `Unapproved .animateLayout() call; ${pragmaCheck.reason}`,
      );
    }
  }

  // 5b. animateLocalLayout(...) calls (direct + aliased)
  for (const alias of animateLocalAliases) {
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\s*\\(([^)\\n]{0,120})`, "g");
    for (const m of codeOnly.matchAll(re)) {
      const prefix = codeOnly.slice(Math.max(0, m.index - 24), m.index);
      if (/\bfunction\s+$/.test(prefix)) continue; // skip declaration
      const lineNum = indexToLine(content, m.index);
      const argsPreview = m[1] || "";

      if (isForbiddenContainerFile || FORBIDDEN_LAYOUT_CONTAINER_RE.test(argsPreview)) {
        add(
          "restricted-animate-layout",
          lineNum,
          `Forbidden ${alias}() targeting prohibited container (${argsPreview.trim() || fileBaseName})`,
        );
        continue;
      }

      const pragmaCheck = checkLocalLayoutPragma(rawLines, lineNum);
      if (!pragmaCheck.ok) {
        add(
          "restricted-animate-layout",
          lineNum,
          `Unapproved ${alias}() call; ${pragmaCheck.reason}`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 6: Forbidden transitionProperty ("all" | "filter" | "backdrop-filter")
  // ---------------------------------------------------------------------------
  const tpObjRe = /\btransitionProperty\s*:\s*["'`]([^"'`]*)["'`]/g;
  for (const m of noComments.matchAll(tpObjRe)) {
    const val = m[1];
    if (/\b(all|filter|backdrop-filter)\b/i.test(val)) {
      add(
        "no-forbidden-transition-property",
        indexToLine(content, m.index),
        `Forbidden transitionProperty value "${val}" (never transition "all" or "filter")`,
      );
    }
  }

  const tpArrRe = /\btransitionProperty\s*:\s*\[([^\]]*)\]/g;
  for (const m of noComments.matchAll(tpArrRe)) {
    if (/["'`][^"'`]*\b(all|filter|backdrop-filter)\b[^"'`]*["'`]/i.test(m[1])) {
      add(
        "no-forbidden-transition-property",
        indexToLine(content, m.index),
        `Forbidden transitionProperty array containing "all" or "filter"`,
      );
    }
  }

  const motionTransAliases = new Set(["motionTransition"]);
  for (const imp of imports.named) {
    if (imp.imported === "motionTransition") motionTransAliases.add(imp.local);
  }
  for (const alias of motionTransAliases) {
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\s*\\(([^)\\n]{0,160})`, "g");
    for (const m of noComments.matchAll(re)) {
      const args = m[1];
      if (/["'`][^"'`]*\b(all|filter|backdrop-filter)\b[^"'`]*["'`]/i.test(args)) {
        add(
          "no-forbidden-transition-property",
          indexToLine(content, m.index),
          `Forbidden ${alias}() argument containing "all" or "filter"`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 7: Glass & Blur penetration in motion / animated surfaces
  // ---------------------------------------------------------------------------
  const hasMotionPrimitives =
    isMotionFile ||
    MOVING_OVERLAY_FILES.has(rel) ||
    imports.named.some((imp) => MOTION_INDICATOR_IMPORTS.has(imp.imported)) ||
    /\b(transitionProperty|transitionDuration|transitionTimingFunction)\s*:/.test(codeOnly);

  if (!isThemeFile) {
    // 7a. Direct filter: "...blur(..." outside src/theme/**
    for (const m of noComments.matchAll(/\bfilter\s*:\s*["'`]([^"'`]*blur\s*\([^"'`]*)["'`]/gi)) {
      add(
        "no-motion-blur-glass",
        indexToLine(content, m.index),
        `Forbidden blur filter "${m[1]}" outside src/theme/**`,
      );
    }

    // 7b. Direct backdropFilter / glassEffect outside src/theme/**
    for (const m of codeOnly.matchAll(/\b(backdropFilter|glassEffect)\s*:/g)) {
      const lineNum = indexToLine(content, m.index);
      if (hasMotionPrimitives || !hasPragmaNear(rawLines, lineNum, "motion-audit: static-glass")) {
        add(
          "no-motion-blur-glass",
          lineNum,
          `Forbidden direct \`${m[1]}\` outside src/theme/**${hasMotionPrimitives ? " in animated/overlay component" : " (use theme surface helper or annotate static-glass)"}`,
        );
      }
    }

    // 7c. Direct & indirect surfaceProps("floating" | "pill" | "chrome") usage
    const surfacePropsAliases = new Set(["surfaceProps"]);
    const themeNamespaces = new Set();
    for (const imp of imports.named) {
      if (imp.imported === "surfaceProps") {
        surfacePropsAliases.add(imp.local);
      }
    }
    for (const ns of imports.namespaces) {
      if (/(?:^|\/)theme(?:\/|$)/.test(ns.source)) {
        themeNamespaces.add(ns.local);
      }
    }

    // Collect simple string constants (e.g. `const ROLE = "floating"`) for indirect surfaceProps(ROLE) calls
    const stringConsts = new Map();
    for (const m of noComments.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*["'`]([A-Za-z0-9_-]+)["'`]/g)) {
      stringConsts.set(m[1], m[2]);
    }

    // Collect call regexes for surfaceProps (direct, aliased, namespace)
    const spPatterns = [
      ...[...surfacePropsAliases].map((a) => `\\b${escapeRegExp(a)}`),
      ...[...themeNamespaces].map((ns) => `\\b${escapeRegExp(ns)}\\s*\\.\\s*surfaceProps`),
    ];
    const spCallRe = new RegExp(
      `(?:${spPatterns.join("|")})\\s*\\(\\s*(?:["'\`]([A-Za-z0-9_-]+)["'\`]|([A-Za-z_$][\\w$]*))`,
      "g",
    );

    // Track local variables/functions that capture glass surfaceProps("floating"|"pill")
    const glassHolders = new Map(); // varName -> { role, line }
    const spCalls = [];
    for (const m of noComments.matchAll(spCallRe)) {
      const role = m[1] || stringConsts.get(m[2]);
      if (!role) continue;
      const lineNum = indexToLine(content, m.index);
      spCalls.push({ role, line: lineNum, index: m.index });

      if (MOTION_GLASS_ROLES.has(role)) {
        // Check if assigned to a const/let/var or returned by a helper function
        const before = noComments.slice(Math.max(0, m.index - 80), m.index);
        const varAssign = before.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:\{[^}]*\.\.\.\s*)?$/);
        if (varAssign) {
          glassHolders.set(varAssign[1], { role, line: lineNum });
        }
        const fnReturn = before.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)[^{]*\{\s*return\s*(?:\{[^}]*\.\.\.\s*)?$/);
        if (fnReturn) {
          glassHolders.set(fnReturn[1], { role, line: lineNum });
        }
      }
    }

    for (const call of spCalls) {
      if (!GLASS_SURFACE_ROLES.has(call.role)) continue; // floatingSolid, pillTrack, stage, panel, card => SAFE
      const isStaticGlassPragma = hasPragmaNear(rawLines, call.line, "motion-audit: static-glass");

      if (hasMotionPrimitives) {
        if (MOTION_GLASS_ROLES.has(call.role) && !isStaticGlassPragma) {
          add(
            "no-motion-blur-glass",
            call.line,
            `Animated/overlay component uses glass surfaceProps("${call.role}"); switch to "floatingSolid" or "pillTrack" (0 dynamic blur)`,
          );
        } else if (call.role === "chrome" && MOVING_OVERLAY_FILES.has(rel) && !isStaticGlassPragma) {
          add(
            "no-motion-blur-glass",
            call.line,
            `Moving overlay uses glass surfaceProps("chrome"); switch to solid surface or annotate static-glass`,
          );
        }
      }
    }

    // Check indirect penetration: a variable holding glass surfaceProps passed into motion/animated JSX
    if (glassHolders.size > 0 && hasMotionPrimitives) {
      for (const [holder, info] of glassHolders) {
        // Already flagged at the surfaceProps() call site unless the call site had static-glass pragma
        // If call site had static-glass pragma but is spread into a motion component, still catch it!
        const spreadRe = new RegExp(`\\.\\.\\.${escapeRegExp(holder)}\\b|style=\\{\\s*${escapeRegExp(holder)}\\b`, "g");
        for (const m of codeOnly.matchAll(spreadRe)) {
          const useLine = indexToLine(content, m.index);
          const alreadyReportedAtDecl = violations.some(
            (v) => v.rule === "no-motion-blur-glass" && v.line === info.line,
          );
          if (!alreadyReportedAtDecl && !hasPragmaNear(rawLines, useLine, "motion-audit: static-glass")) {
            add(
              "no-motion-blur-glass",
              useLine,
              `Indirect glass penetration: \`${holder}\` (from surfaceProps("${info.role}") at L${info.line}) applied in animated/overlay component`,
            );
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 8: Hardcoded hex / rgb / hsl colors outside src/theme/** (+ WebView allowlist)
  // ---------------------------------------------------------------------------
  if (!isColorAllowlisted) {
    for (const tok of stringTokens) {
      const val = tok.value.trim();
      // Exact hex color string literal: "#fff", "#ffff", "#1e293b", "#1e293bcc"
      const exactHex = val.match(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
      if (exactHex) {
        add(
          "no-hardcoded-color",
          tok.line,
          `Hardcoded hex color \`${exactHex[0]}\` outside src/theme/**; use theme tokens`,
        );
        continue;
      }
      // Embedded 6/8-digit hex or CSS-context 3/4-digit hex (avoids false positives like "Item #509")
      const embeddedHex =
        val.match(/(?:^|[^A-Za-z0-9_&])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F\w])/) ||
        val.match(/(?:color|background|border|fill|stroke|solid|gradient\s*\([^)]*)\s*[:=(,]?\s*(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}))(?![0-9a-fA-F\w])/i);
      if (embeddedHex) {
        const matched = (embeddedHex[1] || embeddedHex[0]).replace(/^[^#]*/, "");
        add(
          "no-hardcoded-color",
          tok.line,
          `Hardcoded hex color \`${matched}\` outside src/theme/**; use theme tokens`,
        );
        continue;
      }
      // rgb() / rgba() / hsl() / hsla()
      const fnMatch = val.match(/\b(rgba?|hsla?)\s*\([^)]*\)/i);
      if (fnMatch) {
        add(
          "no-hardcoded-color",
          tok.line,
          `Hardcoded CSS color \`${fnMatch[0]}\` outside src/theme/**; use theme tokens`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 9: Banned flashy/bouncy motion presets
  // ---------------------------------------------------------------------------
  for (const m of noComments.matchAll(
    /\b(?:preset|motion|animation|enter|exit|name)\s*:\s*["'`]([A-Za-z]+)["'`]/g,
  )) {
    if (BANNED_MOTION_PRESETS.has(m[1])) {
      add(
        "no-bouncy-motion-preset",
        indexToLine(content, m.index),
        `Forbidden flashy/bouncy motion preset "${m[1]}"`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 10: src/motion/** internal invariants (no JS frame loops, reduceMotion gating)
  // ---------------------------------------------------------------------------
  if (isMotionFile) {
    for (const m of codeOnly.matchAll(/\b(setInterval|requestAnimationFrame)\b/g)) {
      add(
        "no-js-frame-loop",
        indexToLine(content, m.index),
        `Forbidden \`${m[1]}\` inside src/motion/** (causes QuickJS GC hitch #5393)`,
      );
    }

    const usesManualAnimated =
      /\bAnimated\s*\./.test(codeOnly) ||
      /\bcreateAnimatedValue\s*\(/.test(codeOnly) ||
      /\.\s*(spring|timing)\s*\(/.test(codeOnly);

    if (usesManualAnimated) {
      const hasReduceGate = /\b(reduceMotion|motionAllowed|prefersReducedMotion)\b/.test(codeOnly);
      if (!hasReduceGate) {
        add(
          "motion-reduce-gating",
          1,
          "File in src/motion/** uses Animated/spring/timing without referencing reduceMotion() or motionAllowed()",
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 11: T39 Overlay Motion Hygiene (scale >= 0.95, symmetric enter/exit, exit <= enter)
  // Auto-scans all *Popover*.tsx, *Modal*.tsx, *Sheet*.tsx, *Dialog*.tsx + transition files.
  // ---------------------------------------------------------------------------
  const isOverlayFile = isOverlayMotionFile(rel);
  const hasEnterExitSyntax =
    /\b(?:popup(?:Starting|Ending)|(?:starting|ending))(?:Style|Class)\b/.test(codeOnly) ||
    /\b(?:exitDuration|enterDuration)\b/.test(codeOnly) ||
    /\b(?:motionTransition|transitionDuration)\b/.test(codeOnly);

  if (isOverlayFile || hasEnterExitSyntax) {
    // 11a. T39-1: Enter starting scale must be >= 0.95
    // Check numeric `scale: <n>` or `scale: [<n>...]` inside overlay files or inline startingStyle
    if (isOverlayFile) {
      for (const m of noComments.matchAll(/\bscale\s*:\s*(\[)?\s*(0?\.\d+|0)(?![.\d])/g)) {
        const val = Number(m[2]);
        if (val >= 0 && val < 0.95) {
          const lineNum = indexToLine(content, m.index);
          const before = noComments.slice(Math.max(0, m.index - 180), m.index);
          const isPressOrZoom =
            /\b(?:activeStyle|pressedStyle|minScale|maxScale|zoom|collapsedScaleStep)\b/.test(before);
          if (!isPressOrZoom) {
            add(
              "t39-min-enter-scale",
              lineNum,
              `T39: Overlay enter scale ${val} is below minimum 0.95 (use >= 0.95 to avoid jarring pop-in)`,
            );
          }
        }
      }
    } else {
      for (const sm of noComments.matchAll(/\b(?:popupStartingStyle|startingStyle)\s*=\s*\{/g)) {
        const block = extractBalancedBraces(noComments, sm.index + sm[0].length - 1);
        for (const m of block.matchAll(/\bscale\s*:\s*(\[)?\s*(0?\.\d+|0)(?![.\d])/g)) {
          const val = Number(m[2]);
          if (val >= 0 && val < 0.95) {
            add(
              "t39-min-enter-scale",
              indexToLine(content, sm.index + (m.index ?? 0)),
              `T39: Overlay enter scale ${val} is below minimum 0.95 (use >= 0.95 to avoid jarring pop-in)`,
            );
          }
        }
      }
    }

    // Check Tailwind `scale-NN` / `scale-[0.NN]` in startingClass / popupStartingClass
    for (const m of noComments.matchAll(/\b(?:popupStartingClass|startingClass)\s*=\s*(?:\{([^}]*)\}|["'`]([^"'`]*)["'`])/g)) {
      const expr = m[1] ?? m[2] ?? "";
      for (const sm of expr.matchAll(/\bscale-(?:\[(0?\.\d+|0)\]|(\d{1,3}))\b/g)) {
        const val = sm[1] !== undefined ? Number(sm[1]) : Number(sm[2]) / 100;
        if (val >= 0 && val < 0.95) {
          add(
            "t39-min-enter-scale",
            indexToLine(content, m.index),
            `T39: Starting class scale ${val} is below minimum 0.95`,
          );
        }
      }
    }

    // 11b. T39-2: Symmetric enter/exit — any startingStyle/startingClass must have matching ending*
    const START_END_PAIRS = [
      ["startingStyle", "endingStyle"],
      ["popupStartingStyle", "popupEndingStyle"],
      ["startingClass", "endingClass"],
      ["popupStartingClass", "popupEndingClass"],
    ];
    for (const m of codeOnly.matchAll(/<[A-Z][A-Za-z0-9_$.]*(?=[\s/><])/g)) {
      const openEnd = findJsxOpenTag(codeOnly, m.index + m[0].length);
      const openTag = codeOnly.slice(m.index, openEnd);
      for (const [startProp, endProp] of START_END_PAIRS) {
        const startRe = new RegExp(`\\b${startProp}\\s*=`);
        const endRe = new RegExp(`\\b${endProp}\\s*=`);
        const sm = openTag.match(startRe);
        if (sm && !endRe.test(openTag)) {
          add(
            "t39-symmetric-enter-exit",
            indexToLine(content, m.index + (sm.index ?? 0)),
            `T39: Found \`${startProp}\` without symmetric \`${endProp}\` on the same element`,
          );
        }
      }
    }

    // 11c. T39-3: Exit duration must be <= enter duration
    // Case A: Object literals with `duration` and `exitDuration` (or `enterDuration` and `exitDuration`)
    for (const m of noComments.matchAll(/\{[^{}]*\bexitDuration\s*:\s*([A-Za-z0-9_.]+)[^{}]*\}/g)) {
      const block = m[0];
      const exitMs = resolveDurationExpr(m[1]);
      if (exitMs === null) continue;
      const enterMatch = block.match(/\b(?:enterDuration|duration)\s*:\s*([A-Za-z0-9_.]+)/);
      if (!enterMatch) continue;
      const enterMs = resolveDurationExpr(enterMatch[1]);
      if (enterMs !== null && exitMs > enterMs) {
        add(
          "t39-exit-faster-than-enter",
          indexToLine(content, m.index),
          `T39: Exit duration (${exitMs}ms) exceeds enter duration (${enterMs}ms); exit must be <= enter`,
        );
      }
    }

    // Case B: Ternary `transitionDuration: <exitCond> ? <aVal> : <bVal>`
    for (const m of noComments.matchAll(
      /\btransitionDuration\s*:\s*([^?\n]{1,80})\?\s*([A-Za-z0-9_.]+)\s*:\s*([A-Za-z0-9_.]+)/g,
    )) {
      const cond = m[1];
      if (!/\b(?:exit|ending|closing|leaving)\b|={2,3}\s*["']ending["']|!==?\s*["']ending["']/i.test(cond)) continue;
      const negated = /^\s*!|!==?/.test(cond);
      const aMs = resolveDurationExpr(m[2]);
      const bMs = resolveDurationExpr(m[3]);
      const exitMs = negated ? bMs : aMs;
      const enterMs = negated ? aMs : bMs;
      if (exitMs !== null && enterMs !== null && exitMs > enterMs) {
        add(
          "t39-exit-faster-than-enter",
          indexToLine(content, m.index),
          `T39: Exit transitionDuration (${exitMs}ms) exceeds enter duration (${enterMs}ms); exit must be <= enter`,
        );
      }
    }

    // Case C: `motionTransition(..., <exitCond> ? "<aTier>" : "<bTier>")`
    for (const m of noComments.matchAll(
      /\bmotionTransition\s*\([^,)]+,\s*([^?\n]{1,80})\?\s*(["'`][A-Za-z_][\w]*["'`])\s*:\s*(["'`][A-Za-z_][\w]*["'`])\s*\)/g,
    )) {
      const cond = m[1];
      if (!/\b(?:exit|ending|closing|leaving)\b|={2,3}\s*["']ending["']|!==?\s*["']ending["']/i.test(cond)) continue;
      const negated = /^\s*!|!==?/.test(cond);
      const aMs = resolveDurationExpr(m[2]);
      const bMs = resolveDurationExpr(m[3]);
      const exitMs = negated ? bMs : aMs;
      const enterMs = negated ? aMs : bMs;
      if (exitMs !== null && enterMs !== null && exitMs > enterMs) {
        add(
          "t39-exit-faster-than-enter",
          indexToLine(content, m.index),
          `T39: Exit motionTransition (${exitMs}ms) exceeds enter duration (${enterMs}ms); exit must be <= enter`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 12: Performance gate `canvas-loop-framerate-cap` (Item #709 P1-3)
  // Any file containing `<Canvas` and `Animated.loop` must explicitly declare a
  // static numeric `frameRate <= 30` on every looped animation config.
  // ---------------------------------------------------------------------------
  if (/<Canvas(?=[\s/>])/.test(codeOnly)) {
    const animatedRefs = new Set(["Animated"]);
    for (const imp of imports.named) {
      if (imp.source === "nsh" && imp.imported === "Animated") {
        animatedRefs.add(imp.local);
      }
    }
    for (const ns of imports.namespaces) {
      if (ns.source === "nsh") {
        animatedRefs.add(`${ns.local}\\s*\\.\\s*Animated`);
      }
    }

    const numConsts = new Map();
    for (const cm of noComments.matchAll(
      /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(\d+(?:\.\d+)?)\b/g,
    )) {
      const val = Number(cm[2]);
      if (numConsts.has(cm[1]) && numConsts.get(cm[1]) !== val) {
        numConsts.set(cm[1], Number.NaN);
      } else {
        numConsts.set(cm[1], val);
      }
    }

    const resolveStaticFps = (rawExpr) => {
      const expr = rawExpr.trim();
      if (/^\d+(?:\.\d+)?$/.test(expr)) return Number(expr);
      if (/^[A-Za-z_$][\w$]*$/.test(expr) && numConsts.has(expr)) {
        const val = numConsts.get(expr);
        return Number.isFinite(val) ? val : null;
      }
      return null;
    };

    const animPrefix = `(?:${[...animatedRefs].map((r) => (r.includes("\\s*") ? r : `\\b${escapeRegExp(r)}`)).join("|")})`;
    const loopRe = new RegExp(`${animPrefix}\\s*\\.\\s*loop\\s*\\(`, "g");
    const stepRe = new RegExp(`${animPrefix}\\s*\\.\\s*(?:timing|spring|decay|keyframes)\\s*\\(`, "g");

    const auditAnimStepCall = (sourceSlice, baseOffset, match) => {
      const openParen = match.index + match[0].length - 1;
      const callArgs = extractBalancedParens(sourceSlice, openParen);
      const args = splitTopLevelArgs(callArgs);
      const configArg = (args[1] ?? "").trim();
      const lineNum = indexToLine(content, baseOffset + match.index);
      if (!configArg.startsWith("{")) {
        add(
          "canvas-loop-framerate-cap",
          lineNum,
          `<Canvas> Animated.loop animation is missing a config object with explicit \`frameRate <= ${MAX_CANVAS_LOOP_FPS}\``,
        );
        return false;
      }
      const cfg = extractBalancedBraces(configArg, 0);
      const rawFrameRate = extractTopLevelObjectPropValue(cfg, "frameRate");
      if (rawFrameRate === null) {
        add(
          "canvas-loop-framerate-cap",
          lineNum,
          `<Canvas> Animated.loop animation must explicitly declare numeric \`frameRate <= ${MAX_CANVAS_LOOP_FPS}\``,
        );
        return false;
      }
      const fps = resolveStaticFps(rawFrameRate);
      if (fps === null) {
        add(
          "canvas-loop-framerate-cap",
          lineNum,
          `<Canvas> Animated.loop \`frameRate: ${rawFrameRate}\` must be a static numeric literal or local const <= ${MAX_CANVAS_LOOP_FPS}`,
        );
        return false;
      }
      if (fps <= 0 || fps > MAX_CANVAS_LOOP_FPS) {
        add(
          "canvas-loop-framerate-cap",
          lineNum,
          `<Canvas> Animated.loop \`frameRate: ${fps}\` exceeds maximum ${MAX_CANVAS_LOOP_FPS}Hz cap`,
        );
        return false;
      }
      return true;
    };

    for (const lm of codeOnly.matchAll(loopRe)) {
      const openParen = lm.index + lm[0].length - 1;
      const loopBody = extractBalancedParens(codeOnly, openParen);
      const inlineSteps = [...loopBody.matchAll(stepRe)];
      if (inlineSteps.length > 0) {
        for (const sm of inlineSteps) {
          auditAnimStepCall(loopBody, openParen, sm);
        }
      } else {
        // Indirect reference e.g. `const anim = Animated.timing(...); Animated.loop(anim)`
        const fileSteps = [...codeOnly.matchAll(stepRe)];
        if (fileSteps.length === 0) {
          add(
            "canvas-loop-framerate-cap",
            indexToLine(content, lm.index),
            `<Canvas> Animated.loop must explicitly declare numeric \`frameRate <= ${MAX_CANVAS_LOOP_FPS}\``,
          );
        } else {
          for (const sm of fileSteps) {
            auditAnimStepCall(codeOnly, 0, sm);
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Rule 13: Performance gate `keepalive-unguarded-live-eyes` (Item #709 P1-3)
  // Forbid hardcoded `liveEyes={true}`, boolean shorthand `liveEyes`, or
  // unguarded `liveEyes={expr}` (missing active/visibility gate) in `src/screens/**`
  // and `src/app/**`.
  // ---------------------------------------------------------------------------
  if (rel.startsWith("src/screens/") || rel.startsWith("src/app/")) {
    const trueConsts = new Set();
    for (const bm of noComments.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*true\b/g)) {
      trueConsts.add(bm[1]);
    }

    for (const m of codeOnly.matchAll(/<[A-Z][A-Za-z0-9_$.]*(?=[\s/><])/g)) {
      const openEnd = findJsxOpenTag(codeOnly, m.index + m[0].length);
      const openTagMasked = codeOnly.slice(m.index, openEnd);
      const openTagRaw = noComments.slice(m.index, openEnd);
      for (const attr of scanJsxTagAttributes(openTagMasked)) {
        if (attr.name !== "liveEyes") continue;
        const lineNum = indexToLine(content, m.index + attr.offset);
        if (attr.valueStart === -1) {
          add(
            "keepalive-unguarded-live-eyes",
            lineNum,
            "Forbidden boolean shorthand `liveEyes` in screen component; gate with an `active`/visibility expression",
          );
          continue;
        }
        const rawVal = openTagRaw.slice(attr.valueStart, attr.valueEnd).trim();
        const maskedVal = openTagMasked.slice(attr.valueStart, attr.valueEnd).trim();
        if (!rawVal.startsWith("{") || !rawVal.endsWith("}")) continue;
        const expr = rawVal.slice(1, -1).trim();
        const exprMasked = maskedVal.slice(1, -1).trim();
        if (exprMasked === "false") continue;
        if (
          exprMasked === "true" ||
          trueConsts.has(exprMasked) ||
          /^!+\s*false$/.test(exprMasked) ||
          /\|\|\s*(?:true|!+\s*false)\b/.test(exprMasked)
        ) {
          add(
            "keepalive-unguarded-live-eyes",
            lineNum,
            "Forbidden hardcoded `liveEyes={true}` in screen component; gate with an `active`/visibility expression to prevent hidden KeepAliveSlot <Canvas> leaks",
          );
          continue;
        }
        if (!LIVE_EYES_GUARD_RE.test(exprMasked)) {
          add(
            "keepalive-unguarded-live-eyes",
            lineNum,
            `Unguarded \`liveEyes={${expr}}\` in screen component; include an \`active\`/visibility guard`,
          );
        }
      }
    }
  }

  return violations;
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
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

function getChangedFilesFromGit(root, baseRef) {
  const files = new Set();

  // Committed + staged + unstaged diff vs baseRef
  const diffOut = execFileSync(
    "git",
    ["diff", "--name-only", "--diff-filter=ACMR", baseRef],
    { cwd: root, encoding: "utf8" },
  );
  for (const line of diffOut.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) files.add(toPosix(trimmed));
  }

  // Untracked files
  const untrackedOut = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8" },
  );
  for (const line of untrackedOut.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) files.add(toPosix(trimmed));
  }

  return [...files].sort();
}

export function auditRepository({
  root = DEFAULT_ROOT,
  base = null,
  all = false,
  maxLines = MAX_CHANGED_FILE_LINES,
} = {}) {
  const absRoot = path.resolve(root);
  let targetRelFiles = [];
  let changedSet = new Set();

  if (base) {
    const changed = getChangedFilesFromGit(absRoot, base);
    changedSet = new Set(changed);
    if (!all) {
      targetRelFiles = changed.filter(isAuditableSourceFile);
    }
  }

  if (all || !base) {
    const srcFiles = walkFiles(path.join(absRoot, "src")).map((f) =>
      toPosix(path.relative(absRoot, f)),
    );
    for (const rootEntry of ["App.tsx", "DroneApp.tsx"]) {
      if (fs.existsSync(path.join(absRoot, rootEntry))) {
        srcFiles.push(rootEntry);
      }
    }
    targetRelFiles = [...new Set(srcFiles)].filter(isAuditableSourceFile).sort();
  }

  const violations = [];
  for (const rel of targetRelFiles) {
    const absPath = path.join(absRoot, rel);
    if (!fs.existsSync(absPath)) continue;
    const content = fs.readFileSync(absPath, "utf8");
    const checkLineLimit = base ? changedSet.has(rel) : false;
    const fileViolations = auditSource(rel, content, { checkLineLimit, maxLines });
    violations.push(...fileViolations);
  }

  return {
    root: absRoot,
    base,
    mode: all ? "all" : base ? "diff" : "all",
    filesScanned: targetRelFiles.length,
    files: targetRelFiles,
    violations,
  };
}

function parseCliArgs(argv) {
  const opts = {
    root: DEFAULT_ROOT,
    base: null,
    all: false,
    json: false,
    warn: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base" && i + 1 < argv.length) {
      opts.base = argv[++i];
    } else if (arg.startsWith("--base=")) {
      opts.base = arg.slice("--base=".length);
    } else if (arg === "--root" && i + 1 < argv.length) {
      opts.root = argv[++i];
    } else if (arg.startsWith("--root=")) {
      opts.root = arg.slice("--root=".length);
    } else if (arg === "--all") {
      opts.all = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--warn") {
      opts.warn = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/audit-motion.mjs [--base <sha>] [--root <dir>] [--all] [--json] [--warn]",
      );
      process.exit(0);
    }
  }
  return opts;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const report = auditRepository(opts);

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.violations.length > 0) {
    console.error(
      `Motion audit found ${report.violations.length} violation(s) across ${report.filesScanned} file(s):`,
    );
    for (const v of report.violations) {
      console.error(`  - [${v.rule}] ${v.file}:${v.line} — ${v.message}`);
    }
  } else {
    console.log(
      `Motion audit passed: ${report.filesScanned} file(s) verified (${report.mode}${report.base ? ` vs ${report.base}` : ""}), 0 violations.`,
    );
  }

  if (report.violations.length > 0 && !opts.warn) {
    process.exit(1);
  }
}
