import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  auditTextRedundancy,
  buildResizeAppleScript,
  extractAxTexts,
  extractWindowFromListPayload,
  generateContactSheet,
  parseArgs,
  resolveActualBounds,
  resolveOrcaCli,
  resolveViewports,
  runCapture,
  validateWindowId,
} from "./visual-qa-capture.mjs";

test("parseArgs parses --app, --run-dir, --viewports, and --dry-run with defaults", () => {
  const defaults = parseArgs([]);
  assert.equal(defaults.app, "Drone");
  assert.equal(defaults.dryRun, false);
  assert.deepEqual(
    defaults.viewports.map((v) => `${v.id}:${v.width}x${v.height}:${v.sizeClass}`),
    [
      "desktop:1440x900:large",
      "laptop:1080x760:expanded",
      "tablet:768x1024:medium",
      "mobile:390x844:compact",
    ],
  );

  const custom = parseArgs([
    "--app",
    "DroneDev",
    "--run-dir",
    "/tmp/qa-test",
    "--viewports",
    "tablet,mobile,1600x900",
    "--dry-run",
  ]);
  assert.equal(custom.app, "DroneDev");
  assert.equal(custom.runDir, "/tmp/qa-test");
  assert.equal(custom.dryRun, true);
  assert.deepEqual(
    custom.viewports.map((v) => `${v.id}:${v.width}x${v.height}:${v.sizeClass}`),
    ["tablet:768x1024:medium", "mobile:390x844:compact", "1600x900:1600x900:extraLarge"],
  );
});

test("resolveViewports rejects unknown tokens and undersized dimensions", () => {
  assert.throws(() => resolveViewports("ultrawide"), /Unknown viewport/);
  assert.throws(() => resolveViewports("100x100"), /below minimum/);
});

test("auditTextRedundancy catches duplicate long paragraphs and >=3x repeated filenames", () => {
  const clean = auditTextRedundancy([
    "Short label",
    "Short label",
    "analysis-report.pdf",
    "analysis-report.pdf",
    "This is a unique long paragraph describing the RNA-seq differential expression results.",
  ]);
  assert.equal(clean.passed, true);
  assert.deepEqual(clean.duplicateLongParagraphs, []);
  assert.deepEqual(clean.repeatedFilenames, []);

  const longParagraph =
    "This is a duplicated long paragraph describing the differential expression pipeline output.";
  const dirty = auditTextRedundancy([
    longParagraph,
    `  ${longParagraph}  `,
    "Header: figure-1.png",
    "Toolbar: figure-1.png",
    "Footer: figure-1.png",
  ]);
  assert.equal(dirty.passed, false);
  assert.equal(dirty.duplicateLongParagraphs.length, 1);
  assert.equal(dirty.duplicateLongParagraphs[0].count, 2);
  assert.equal(dirty.repeatedFilenames.length, 1);
  assert.equal(dirty.repeatedFilenames[0].filename, "figure-1.png");
  assert.equal(dirty.repeatedFilenames[0].count, 3);
});

test("runCapture --dry-run writes Contact-Sheet-compatible manifest.json without GUI", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "drone-visual-qa-"));
  try {
    const opts = parseArgs([
      "--app",
      "DroneDev",
      "--run-dir",
      tmpDir,
      "--viewports",
      "desktop,laptop,tablet,mobile",
      "--dry-run",
    ]);
    const { manifest, manifestPath } = runCapture(opts);
    assert.equal(fs.existsSync(manifestPath), true);
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assert.equal(parsed.app, "DroneDev");
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.frames.length, 4);
    assert.equal(parsed.summary.totalFrames, 4);
    assert.equal(parsed.summary.passed, true);
    assert.equal(typeof parsed.contactSheetPath, "string");
    assert.equal(fs.existsSync(parsed.contactSheetPath), true);
    assert.equal(manifest.frames[0].sizeClass, "large");
    assert.equal(manifest.frames[2].sizeClass, "medium");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveOrcaCli honors ORCA_CLI_COMMAND and falls back to orca", () => {
  assert.equal(resolveOrcaCli({}), "orca");
  assert.equal(resolveOrcaCli({ ORCA_CLI_COMMAND: "  " }), "orca");
  assert.equal(resolveOrcaCli({ ORCA_CLI_COMMAND: "/usr/local/bin/orca-cli" }), "/usr/local/bin/orca-cli");
});

test("extractWindowFromListPayload parses real orca computer list-windows result.windows", () => {
  const payload = {
    ok: true,
    result: {
      windows: [
        { id: 42819, title: "Drone", width: 768, height: 1007, x: 0, y: 25 },
      ],
    },
  };
  const win = extractWindowFromListPayload(payload);
  assert.ok(win);
  assert.equal(validateWindowId(win.id), "42819");
  const actual = resolveActualBounds(win, { id: "tablet", width: 768, height: 1024, sizeClass: "medium" });
  assert.equal(actual.width, 768);
  assert.equal(actual.height, 1007);
  assert.equal(actual.clamped, true);
  assert.equal(actual.sizeClass, "medium");
});

test("extractAxTexts parses real get-app-state result.snapshot.treeText and preserves JSON tree compatibility", () => {
  const longText = "This is a duplicated long paragraph from the accessibility snapshot tree output.";
  const appState = {
    ok: true,
    result: {
      snapshot: {
        treeText: [
          '[1] AXWindow "Drone" (0,25 1440x900)',
          `  [2] AXStaticText "${longText}" (10,50 400x20)`,
          `  [3] AXStaticText "${longText}" (10,80 400x20)`,
          '  [4] AXStaticText "Preview: summary-table.csv"',
          '  [5] AXStaticText "Toolbar: summary-table.csv"',
          '  [6] AXStaticText "Footer: summary-table.csv"',
        ].join("\n"),
      },
    },
  };
  const texts = extractAxTexts(appState);
  const audit = auditTextRedundancy(texts);
  assert.equal(audit.passed, false);
  assert.equal(audit.duplicateLongParagraphs.length, 1);
  assert.equal(audit.repeatedFilenames.length, 1);
  assert.equal(audit.repeatedFilenames[0].filename, "summary-table.csv");
  assert.equal(audit.repeatedFilenames[0].count, 3);

  const jsonTree = {
    title: "Drone",
    children: [{ label: "Unique short label" }],
  };
  assert.deepEqual(extractAxTexts(jsonTree), ["Drone", "Unique short label"]);
});

test("buildResizeAppleScript uses argv without shell interpolation and generateContactSheet falls back to HTML", () => {
  const script = buildResizeAppleScript();
  assert.match(script, /on run argv/);
  assert.match(script, /System Events/);
  assert.match(script, /set size of window 1 to \{targetW, targetH\}/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "drone-contact-sheet-"));
  try {
    const outPath = generateContactSheet(
      tmpDir,
      [
        {
          id: "desktop",
          label: "desktop (1440x900 · large)",
          screenshot: path.join(tmpDir, "desktop-1440x900.png"),
          redundancy: { passed: true },
        },
      ],
      { disablePillow: true },
    );
    assert.equal(outPath, path.join(tmpDir, "contact-sheet.html"));
    const html = fs.readFileSync(outPath, "utf8");
    assert.match(html, /desktop-1440x900\.png/);
    assert.match(html, /desktop \(1440x900 · large\)/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("validateWindowId enforces numeric CGWindowID and rejects malformed values", () => {
  assert.equal(validateWindowId(42819), "42819");
  assert.equal(validateWindowId(" 901 "), "901");
  assert.throws(() => validateWindowId(""), /Invalid window ID/);
  assert.throws(() => validateWindowId("abc"), /Invalid window ID/);
  assert.throws(() => validateWindowId("123; rm -rf /"), /Invalid window ID/);
  assert.throws(() => validateWindowId(null), /Invalid window ID/);
});

test("resolveActualBounds records macOS visibleFrame height clamping without failing", () => {
  const tablet = { id: "tablet", width: 768, height: 1024, sizeClass: "medium" };
  const clamped = resolveActualBounds({ bounds: { width: 768, height: 1007 } }, tablet);
  assert.equal(clamped.width, 768);
  assert.equal(clamped.height, 1007);
  assert.equal(clamped.requestedWidth, 768);
  assert.equal(clamped.requestedHeight, 1024);
  assert.equal(clamped.clamped, true);
  assert.equal(clamped.sizeClass, "medium");

  const exact = resolveActualBounds({ frame: { width: 768, height: 1024 } }, tablet);
  assert.equal(exact.clamped, false);

  const fallback = resolveActualBounds(null, tablet);
  assert.equal(fallback.width, 768);
  assert.equal(fallback.height, 1024);
  assert.equal(fallback.clamped, false);
});
