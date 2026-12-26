import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  auditTextRedundancy,
  parseArgs,
  resolveActualBounds,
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
    assert.equal(manifest.frames[0].sizeClass, "large");
    assert.equal(manifest.frames[2].sizeClass, "medium");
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
