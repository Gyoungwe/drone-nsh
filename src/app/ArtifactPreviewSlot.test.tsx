import { expect, open, test } from "nsh/test";
import { computeArtifactPreviewHeight } from "./ArtifactPreviewSlot";

test("ArtifactPreviewSlot renders PNG image preview and full-height JSON editor matching Markdown", async () => {
  const app = await open("../../tests/harnesses/app/__artifact_preview_harness__.tsx", {
    width: 1120,
    height: 1080,
    platform: "macos",
  });

  // 1. PNG image preview renders inline image card + Image node + zoom capsule
  await app.waitFor("id:artifact-preview-image-card");
  await app.waitFor("id:artifact-preview-image");
  expect(app.shows("id:artifact-preview-image-error")).toBe(false);
  await app.waitFor("id:artifact-image-zoom-capsule");
  expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("100%");
  await app.press("id:artifact-image-zoom-in");
  expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("125%");
  await app.waitFor("id:artifact-image-zoom-reset");
  await app.press("id:artifact-image-zoom-reset");
  expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("100%");

  // Toggle pin/region annotate mode via header button & exit with Escape
  await app.press("id:artifact-comment-toggle-pin-btn");
  await app.waitFor("id:artifact-image-annotate-hint");
  await app.keyboard.press("escape");
  expect(app.shows("id:artifact-image-annotate-hint")).toBe(false);

  // 2. JSON preview renders native code editor at full preview height (not capped at 440px)
  await app.press("id:switch-json");
  await app.waitFor("id:artifact-code-editor");
  const jsonRect = app.layout("id:artifact-code-editor");
  expect(jsonRect).not.toBeNull();
  const expectedHeight = computeArtifactPreviewHeight(1080);
  expect(jsonRect!.height).toBeGreaterThanOrEqual(expectedHeight - 4);
  expect(jsonRect!.height).toBeGreaterThan(600);
  expect(jsonRect!.width).toBeGreaterThan(900);

  // 3. Markdown preview uses the same full width
  await app.press("id:switch-md");
  await app.waitFor("id:artifact-preview-markdown");
  const mdRect = app.layout("id:artifact-preview-markdown");
  expect(mdRect).not.toBeNull();
  expect(Math.abs(jsonRect!.width - mdRect!.width)).toBeLessThan(40);

  // 4. Bioinformatics Newick (.nwk) renders as full-size text preview
  await app.press("id:switch-nwk");
  await app.waitFor("id:artifact-preview-code");
  expect(app.texts().join("\n")).toContain("((Human:0.1,Chimp:0.12)");
});
