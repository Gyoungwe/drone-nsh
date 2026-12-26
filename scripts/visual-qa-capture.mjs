#!/usr/bin/env node
/**
 * Thin background Visual QA capture & AX-tree text-redundancy orchestrator for drone-nsh.
 *
 * Captures native 2x Retina screenshots via macOS `screencapture -l <wid> -o -x`
 * without stealing focus, drives viewport resizing + AX tree inspection via `orca computer`,
 * and emits a Contact-Sheet-compatible `manifest.json`.
 *
 * Usage:
 *   node scripts/visual-qa-capture.mjs --app Drone --run-dir /tmp/drone-ui-qa \
 *     --viewports desktop,laptop,tablet,mobile [--dry-run]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VIEWPORT_PRESETS = Object.freeze({
  desktop: { id: "desktop", width: 1440, height: 900, sizeClass: "large" },
  laptop: { id: "laptop", width: 1080, height: 760, sizeClass: "expanded" },
  tablet: { id: "tablet", width: 768, height: 1024, sizeClass: "medium" },
  mobile: { id: "mobile", width: 390, height: 844, sizeClass: "compact" },
});

export const DEFAULT_VIEWPORT_KEYS = Object.freeze(["desktop", "laptop", "tablet", "mobile"]);
export const DEFAULT_SETTLE_MS = 250;
const FILENAME_RE = /\b[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|json|md|pdf|png|jpe?g|svg|csv|tsv|xlsx?|py|rs|html?|css)\b/gi;
const NUMERIC_WID_RE = /^\d+$/;

export function classifySizeClass(width) {
  if (!Number.isFinite(width) || width < 600) return "compact";
  if (width < 840) return "medium";
  if (width < 1200) return "expanded";
  if (width < 1600) return "large";
  return "extraLarge";
}

export function resolveViewports(spec) {
  const raw = (spec || DEFAULT_VIEWPORT_KEYS.join(",")).split(",").map((s) => s.trim()).filter(Boolean);
  if (raw.length === 0) throw new Error("At least one viewport must be specified.");
  return raw.map((token) => {
    const key = token.toLowerCase();
    if (VIEWPORT_PRESETS[key]) return { ...VIEWPORT_PRESETS[key] };
    const dim = /^(\d+)x(\d+)$/i.exec(token);
    if (!dim) throw new Error(`Unknown viewport "${token}". Use desktop, laptop, tablet, mobile, or WxH (e.g. 1440x900).`);
    const width = Number.parseInt(dim[1], 10);
    const height = Number.parseInt(dim[2], 10);
    if (width < 200 || height < 200) throw new Error(`Viewport "${token}" is below minimum 200x200 dimensions.`);
    return { id: `${width}x${height}`, width, height, sizeClass: classifySizeClass(width) };
  });
}

export function parseArgs(argv) {
  const opts = {
    app: "Drone",
    runDir: `/tmp/drone-ui-qa-${new Date().toISOString().replace(/[:.]/g, "-")}`,
    viewportsSpec: DEFAULT_VIEWPORT_KEYS.join(","),
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--app" && argv[i + 1]) opts.app = argv[++i];
    else if (arg === "--run-dir" && argv[i + 1]) opts.runDir = argv[++i];
    else if (arg === "--viewports" && argv[i + 1]) opts.viewportsSpec = argv[++i];
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  opts.viewports = resolveViewports(opts.viewportsSpec);
  return opts;
}

/**
 * Audit extracted AX tree text labels for:
 * - Duplicate long paragraphs (trimmed length >= 40 repeated >= 2x)
 * - Filenames repeated >= 3x on the same screen
 */
export function auditTextRedundancy(texts) {
  const paragraphCounts = new Map();
  const filenameCounts = new Map();

  for (const raw of texts) {
    if (typeof raw !== "string") continue;
    const normalized = raw.replace(/\s+/g, " ").trim();
    if (normalized.length >= 40) {
      paragraphCounts.set(normalized, (paragraphCounts.get(normalized) ?? 0) + 1);
    }
    for (const match of normalized.matchAll(FILENAME_RE)) {
      const name = match[0];
      filenameCounts.set(name, (filenameCounts.get(name) ?? 0) + 1);
    }
  }

  const duplicateLongParagraphs = [...paragraphCounts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([text, count]) => ({ text, count }));

  const repeatedFilenames = [...filenameCounts.entries()]
    .filter(([, count]) => count >= 3)
    .map(([filename, count]) => ({ filename, count }));

  return {
    passed: duplicateLongParagraphs.length === 0 && repeatedFilenames.length === 0,
    duplicateLongParagraphs,
    repeatedFilenames,
  };
}

function collectAxTexts(node, out = []) {
  if (!node || typeof node !== "object") return out;
  for (const field of ["title", "value", "description", "label", "name"]) {
    if (typeof node[field] === "string" && node[field].trim().length > 0) {
      out.push(node[field]);
    }
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectAxTexts(child, out);
    }
  }
  return out;
}

export function extractTextsFromTreeText(treeText) {
  if (typeof treeText !== "string" || treeText.trim().length === 0) return [];
  const out = [];
  for (const rawLine of treeText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const quoted = [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
      .map((m) => m[1].replace(/\\"/g, '"').trim())
      .filter(Boolean);
    if (quoted.length > 0) {
      out.push(...quoted);
      continue;
    }
    const stripped = line
      .replace(/^(?:\[[^\]]+\]|@e\d+)\s*/i, "")
      .replace(/^(?:AX[A-Za-z]+|[a-z_]+)\s*[:=-]?\s*/i, "")
      .replace(/\s*(?:@\s*)?\([^)]*\)\s*$/, "")
      .trim();
    if (stripped) out.push(stripped);
  }
  return out;
}

export function extractAxTexts(payload) {
  if (typeof payload === "string") return extractTextsFromTreeText(payload);
  const treeText = payload?.result?.snapshot?.treeText ?? payload?.snapshot?.treeText ?? payload?.treeText;
  if (typeof treeText === "string") return extractTextsFromTreeText(treeText);
  return collectAxTexts(payload?.result?.tree ?? payload?.tree ?? payload);
}

export function resolveOrcaCli(env = process.env) {
  const cmd = String(env?.ORCA_CLI_COMMAND ?? "").trim();
  return cmd || "orca";
}

export function extractWindowFromListPayload(data) {
  const list = Array.isArray(data) ? data : data?.result?.windows ?? data?.windows ?? [];
  return list.find((w) => w && (w.id !== undefined || w.windowId !== undefined || w.cgWindowId !== undefined)) ?? null;
}

export function buildResizeAppleScript() {
  return [
    "on run argv",
    "  set appName to item 1 of argv",
    "  set targetW to (item 2 of argv) as integer",
    "  set targetH to (item 3 of argv) as integer",
    '  tell application "System Events"',
    "    tell process appName",
    "      if (count of windows) > 0 then",
    "        set position of window 1 to {0, 25}",
    "        set size of window 1 to {targetW, targetH}",
    "      end if",
    "    end tell",
    "  end tell",
    "end run",
  ].join("\n");
}

function runJson(cmd, args) {
  const raw = execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return JSON.parse(raw);
}

export function validateWindowId(raw) {
  const wid = String(raw ?? "").trim();
  if (!NUMERIC_WID_RE.test(wid)) {
    throw new Error(`Invalid window ID "${wid}": expected numeric CGWindowID.`);
  }
  return wid;
}

export function resolveActualBounds(win, fallback) {
  const box = win?.bounds ?? win?.frame ?? win ?? {};
  const rawW = Number(box.width);
  const rawH = Number(box.height);
  const width = Number.isFinite(rawW) && rawW > 0 ? Math.round(rawW) : fallback.width;
  const height = Number.isFinite(rawH) && rawH > 0 ? Math.round(rawH) : fallback.height;
  return {
    width,
    height,
    requestedWidth: fallback.width,
    requestedHeight: fallback.height,
    clamped: width !== fallback.width || height !== fallback.height,
    sizeClass: classifySizeClass(width),
  };
}

function sleepSync(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.round(ms));
}

function findAppWindow(appName) {
  const data = runJson(resolveOrcaCli(), ["computer", "list-windows", "--app", appName, "--json"]);
  return extractWindowFromListPayload(data);
}

function findAppWindowId(appName) {
  const win = findAppWindow(appName);
  if (!win) {
    throw new Error(`No visible window found for app "${appName}".`);
  }
  return validateWindowId(win.id ?? win.windowId ?? win.cgWindowId);
}

function resizeAppWindow(appName, width, height) {
  execFileSync(
    "osascript",
    ["-e", buildResizeAppleScript(), "--", appName, String(width), String(height)],
    { stdio: "ignore" },
  );
}

function captureLiveFrame(appName, wid, vp, runDir, settleMs = DEFAULT_SETTLE_MS) {
  resizeAppWindow(appName, vp.width, vp.height);
  sleepSync(settleMs);
  let actual = resolveActualBounds(null, vp);
  try {
    actual = resolveActualBounds(findAppWindow(appName), vp);
  } catch {
    // Keep requested dimensions when window bounds cannot be re-queried.
  }
  const screenshotPath = path.join(runDir, `${vp.id}-${actual.width}x${actual.height}.png`);
  execFileSync("screencapture", ["-l", wid, "-o", "-x", screenshotPath], { stdio: "ignore" });
  const axState = runJson(resolveOrcaCli(), ["computer", "get-app-state", "--app", appName, "--no-screenshot", "--json"]);
  return {
    id: vp.id,
    label: `${vp.id} (${actual.width}x${actual.height} · ${actual.sizeClass})`,
    viewport: vp.id,
    width: actual.width,
    height: actual.height,
    requestedWidth: actual.requestedWidth,
    requestedHeight: actual.requestedHeight,
    clamped: actual.clamped,
    sizeClass: actual.sizeClass,
    screenshot: screenshotPath,
    redundancy: auditTextRedundancy(extractAxTexts(axState)),
  };
}

const PILLOW_STITCH_PY = [
  "import json, math, sys",
  "from PIL import Image, ImageDraw",
  "out_path, items = sys.argv[1], json.loads(sys.argv[2])",
  "imgs = [(it['label'], Image.open(it['path']).convert('RGB')) for it in items]",
  "cols = 2 if len(imgs) > 1 else 1",
  "rows = math.ceil(len(imgs) / cols)",
  "pad, hdr = 24, 36",
  "cell_w = max(im.width for _, im in imgs)",
  "cell_h = max(im.height for _, im in imgs)",
  "canvas = Image.new('RGB', (cols * cell_w + (cols + 1) * pad, rows * (cell_h + hdr) + (rows + 1) * pad), (234, 231, 223))",
  "draw = ImageDraw.Draw(canvas)",
  "for idx, (label, im) in enumerate(imgs):",
  "  r, c = divmod(idx, cols)",
  "  x = pad + c * (cell_w + pad)",
  "  y = pad + r * (cell_h + hdr + pad)",
  "  draw.text((x, y + 8), label, fill=(31, 30, 26))",
  "  canvas.paste(im, (x, y + hdr))",
  "canvas.save(out_path)",
].join("\n");

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function generateContactSheet(runDir, frames, options = {}) {
  const pngPath = path.join(runDir, "contact-sheet.png");
  const htmlPath = path.join(runDir, "contact-sheet.html");
  const existing = frames.filter((f) => f.screenshot && fs.existsSync(f.screenshot));
  if (!options.disablePillow && existing.length > 0) {
    try {
      const payload = JSON.stringify(existing.map((f) => ({ path: f.screenshot, label: f.label })));
      execFileSync(options.pythonCmd || "python3", ["-c", PILLOW_STITCH_PY, pngPath, payload], { stdio: "ignore" });
      if (fs.existsSync(pngPath)) return pngPath;
    } catch {
      // Fallback to HTML contact sheet when python3/Pillow is unavailable.
    }
  }
  const cards = frames
    .map((f) => {
      const rel = path.basename(f.screenshot || "");
      const status = f.redundancy?.passed === false ? "FAIL" : "PASS";
      return `<figure><figcaption>${escapeHtml(f.label)} · ${status}</figcaption><img src="${escapeHtml(rel)}" alt="${escapeHtml(f.label)}" /></figure>`;
    })
    .join("\n");
  const html = `<!doctype html><meta charset="utf-8"><title>Drone Visual QA Contact Sheet</title><style>body{font:13px system-ui;background:#eae7df;color:#1f1e1a;margin:20px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px}figure{margin:0;background:#faf8f3;border:1px solid #ddd9ce;border-radius:12px;padding:10px}figcaption{font-weight:600;margin-bottom:8px}img{max-width:100%;height:auto;display:block;border-radius:6px}</style><main>${cards}</main>\n`;
  fs.writeFileSync(htmlPath, html, "utf8");
  return htmlPath;
}

export function buildManifest(opts, frames, contactSheetPath = null) {
  const failedRedundancy = frames.filter((f) => f.redundancy && !f.redundancy.passed).length;
  return {
    schemaVersion: 1,
    app: opts.app,
    generatedAt: new Date().toISOString(),
    dryRun: Boolean(opts.dryRun),
    runDir: opts.runDir,
    contactSheetPath,
    viewports: opts.viewports,
    frames,
    summary: {
      totalFrames: frames.length,
      failedRedundancy,
      passed: failedRedundancy === 0,
    },
  };
}

export function runCapture(opts) {
  fs.mkdirSync(opts.runDir, { recursive: true });
  let frames;
  if (opts.dryRun) {
    frames = opts.viewports.map((vp) => ({
      id: vp.id,
      label: `${vp.id} (${vp.width}x${vp.height} · ${vp.sizeClass})`,
      viewport: vp.id,
      width: vp.width,
      height: vp.height,
      sizeClass: vp.sizeClass,
      screenshot: path.join(opts.runDir, `${vp.id}-${vp.width}x${vp.height}.png`),
      redundancy: auditTextRedundancy([]),
    }));
  } else {
    const wid = findAppWindowId(opts.app);
    frames = opts.viewports.map((vp) => captureLiveFrame(opts.app, wid, vp, opts.runDir));
  }
  const contactSheetPath = generateContactSheet(opts.runDir, frames);
  const manifest = buildManifest(opts, frames, contactSheetPath);
  const manifestPath = path.join(opts.runDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return { manifest, manifestPath, contactSheetPath };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      "Usage: node scripts/visual-qa-capture.mjs --app <Drone|DroneDev> --run-dir <dir> --viewports desktop,laptop,tablet,mobile [--dry-run]",
    );
    process.exit(0);
  }
  const { manifest, manifestPath } = runCapture(opts);
  console.log(
    `Visual QA ${opts.dryRun ? "dry-run " : ""}complete: ${manifest.summary.totalFrames} viewport(s) -> ${manifestPath}`,
  );
  if (!manifest.summary.passed) {
    console.error(`Text redundancy audit failed on ${manifest.summary.failedRedundancy} frame(s).`);
    process.exit(1);
  }
}
