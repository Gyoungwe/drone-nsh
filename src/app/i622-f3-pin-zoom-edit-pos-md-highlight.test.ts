import { describe, expect, open, test } from "nsh/test";
import { TextView, type TextViewBlock, type TextViewInline } from "nsh/base";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import {
  computeOverlayBorderWidth,
  computeOverlayInverseScale,
} from "./artifact-image-viewport";
import {
  buildHighlightedMarkdownDocument,
  extractInlinePlainText,
  resolveCommentRangeInPlainText,
  stripInlineMarkdownMarkers,
} from "./artifact-markdown-highlight";
import { computeFloatingCardTopBelowAnchor } from "./ArtifactCommentPopover";
import { computeCommentVerticalRatio } from "./ArtifactMarginCommentGutter";

function makeComment(overrides: Partial<ArtifactComment> = {}): ArtifactComment {
  return {
    id: overrides.id ?? "c-1",
    projectCwd: overrides.projectCwd ?? "/Users/demo/project",
    relativePath: overrides.relativePath ?? "reports/sample_report.md",
    sessionId: overrides.sessionId ?? "sess-f3",
    anchor: overrides.anchor ?? { kind: "quote", exact: "Tumor" },
    body: overrides.body ?? "检查指标",
    status: overrides.status ?? "draft",
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
  };
}

function collectHighlightedText(nodes: readonly TextViewInline[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "highlight") {
      out += extractInlinePlainText(node.content);
    } else if ("content" in node && Array.isArray(node.content)) {
      out += collectHighlightedText(node.content);
    }
  }
  return out;
}

function collectBlockHighlightedText(blocks: readonly TextViewBlock[]): string {
  let out = "";
  for (const block of blocks) {
    if (block.type === "paragraph" || block.type === "heading") {
      out += collectHighlightedText(block.content);
    } else if (block.type === "blockquote") {
      out += collectBlockHighlightedText(block.children);
    } else if (block.type === "list") {
      for (const item of block.items) out += collectBlockHighlightedText(item.children);
    }
  }
  return out;
}

describe("I622-F3: unit checks for inverse pin scale, below-anchor card positioning & cross-inline Markdown highlight", () => {
  test("inverse-scales image pins and region borders cleanly at 100%, 200%, and 400% zoom", () => {
    expect(computeOverlayInverseScale(1)).toBe(1);
    expect(computeOverlayInverseScale(2)).toBe(0.5);
    expect(computeOverlayInverseScale(4)).toBe(0.25);
    expect(computeOverlayInverseScale(0)).toBe(1);
    expect(computeOverlayInverseScale(-2)).toBe(1);
    expect(computeOverlayInverseScale(Number.NaN)).toBe(1);
    expect(computeOverlayBorderWidth(1.5, 1)).toBe(1.5);
    expect(computeOverlayBorderWidth(1.5, 2)).toBe(0.75);
    expect(computeOverlayBorderWidth(1.5, 4)).toBe(0.375);
    expect(computeOverlayBorderWidth(1.5, 0)).toBe(1.5);
    expect(computeOverlayBorderWidth(Number.NaN, 2)).toBe(0.5);
  });

  test("places floating edit card below anchor (anchorBottom + 8px) and flips above only when bottom space is insufficient", () => {
    // Normal room below: bubble at y=60, h=26 -> card starts at 60 + 26 + 8 = 94 (never overlaps bubble/line)
    expect(
      computeFloatingCardTopBelowAnchor({
        anchorTopY: 60,
        anchorHeight: 26,
        containerHeight: 520,
        overlayHeight: 128,
        gap: 8,
        padding: 8,
      }),
    ).toBe(94);

    // Near bottom: bubble at y=430, h=26 in 520px container -> 430+26+8+128+8 = 600 > 520 -> flips above to 430 - 8 - 128 = 294
    expect(
      computeFloatingCardTopBelowAnchor({
        anchorTopY: 430,
        anchorHeight: 26,
        containerHeight: 520,
        overlayHeight: 128,
        gap: 8,
        padding: 8,
      }),
    ).toBe(294);

    // Out-of-viewport bottom anchor & NaN anchorHeight stay strictly clamped inside [padding, containerHeight - overlayHeight - padding]
    const clampedBottom = computeFloatingCardTopBelowAnchor({
      anchorTopY: 500,
      anchorHeight: 26,
      containerHeight: 420,
      overlayHeight: 128,
      gap: 8,
      padding: 8,
    });
    expect(clampedBottom).toBeLessThanOrEqual(420 - 128 - 8);
    expect(clampedBottom).toBeGreaterThanOrEqual(8);

    expect(
      computeFloatingCardTopBelowAnchor({
        anchorTopY: 60,
        anchorHeight: Number.NaN,
        containerHeight: 520,
        overlayHeight: 128,
        gap: 8,
        padding: 8,
      }),
    ).toBe(68);
  });

  test("highlights Markdown spans continuously across <strong>, <em>, <code>, and <a> without drifting plainText offsets", () => {
    const md = [
      "## 1. Executive Overview",
      "",
      "This verification report summarizes the **Tumor** vs *Normal* comparison using `DESeq2` and [TCGA](https://example.org) cohorts.",
    ].join("\n");

    const exactCross = "This verification report summarizes the Tumor vs Normal comparison using DESeq2 and TCGA";
    const comment = makeComment({
      id: "c-cross-1",
      anchor: { kind: "quote", exact: exactCross },
    });

    const res = buildHighlightedMarkdownDocument(md, [comment], {
      activeCommentId: null,
      highlightColor: "#F3ECE3",
      activeHighlightColor: "#F4EAE2",
    });

    expect(res.doc).not.toBeNull();
    // Plain text must remain character-for-character identical after injecting highlight AST nodes
    expect(TextView.plainText(res.doc!)).toBe(res.plainText);
    // Every single character across TextNode + <strong> + <em> + <code> + <a> must be highlighted
    expect(collectBlockHighlightedText(res.doc!.blocks)).toBe(exactCross);

    // Source-style markdown delimiters in `exact` also resolve cleanly against rendered plain text
    const sourceComment = makeComment({
      id: "c-src-md",
      anchor: { kind: "quote", exact: "the **Tumor** vs *Normal* comparison using `DESeq2`" },
    });
    const range = resolveCommentRangeInPlainText(res.plainText, sourceComment);
    expect(range).not.toBeNull();
    expect(res.plainText.slice(range!.start, range!.end)).toBe(
      "the Tumor vs Normal comparison using DESeq2",
    );
    // Margin bubble vertical ratio also resolves source-markdown quotes cleanly
    expect(computeCommentVerticalRatio(sourceComment, res.plainText, 4, 0, 1)).toBeCloseTo(
      range!.start / res.plainText.length,
      4,
    );

    // Link AST node remains intact around highlighted inner text
    const para = res.doc!.blocks.find((b) => b.type === "paragraph");
    expect(para?.type === "paragraph" && para.content.some((n) => n.type === "link" && n.url === "https://example.org")).toBe(true);
  });

  test("preserves highlights after footnote references, blocks raw HTML AST injection, and resists ReDoS", () => {
    const mdWithFootnote = "Report[^note] compares **Tumor** vs *Normal*.\n\n[^note]: Cohort detail.";
    const fnRes = buildHighlightedMarkdownDocument(mdWithFootnote, [makeComment({ anchor: { kind: "quote", exact: "compares Tumor vs Normal" } })], {
      highlightColor: "#F3ECE3",
      activeHighlightColor: "#F4EAE2",
    });
    expect(fnRes.doc).not.toBeNull();
    expect(TextView.plainText(fnRes.doc!)).toBe(fnRes.plainText);
    expect(collectBlockHighlightedText(fnRes.doc!.blocks)).toBe("compares Tumor vs Normal");

    // Raw HTML tags stay plain text by default (html: false, images: false)
    const rawHtmlMd = 'Hello <a href="javascript:alert(1)">evil</a> <img src="https://x.test/p.png" alt="pic"> **Tumor**';
    const safeRes = buildHighlightedMarkdownDocument(rawHtmlMd, [makeComment({ anchor: { kind: "quote", exact: "Tumor" } })], {
      highlightColor: "#F3ECE3",
      activeHighlightColor: "#F4EAE2",
    });
    const safePara = safeRes.doc?.blocks[0];
    expect(safePara?.type === "paragraph" && safePara.content.some((n) => n.type === "link" || n.type === "image")).toBe(false);

    // Linear-time adversarial inputs (no quadratic regex backtracking)
    const t0 = Date.now();
    stripInlineMarkdownMarkers((" *a **").repeat(4000));
    stripInlineMarkdownMarkers(("*a ").repeat(4000));
    stripInlineMarkdownMarkers("[".repeat(8000));
    resolveCommentRangeInPlainText("word ".repeat(6000), makeComment({ anchor: { kind: "quote", exact: `${"word ".repeat(400)}MISS` } }));
    expect(Date.now() - t0).toBeLessThan(250);
  });
});

describe("I622-F3: interactive UI — pin click keeps 100% zoom, edit card sits below bubble/chip & narrow table fits", () => {
  test("keeps 100% zoom on pin click, places edit card below bubble & chip jump, and fits Markdown table in 475px rail", async () => {
    language.set("zh");
    const app = await open(
      "../../tests/harnesses/app/__i622_f3_pin_zoom_edit_pos_md_highlight_harness__.tsx",
      { width: 960, height: 820, platform: "macos" },
    );

    // 1. Markdown narrow right rail (475px): table + markdown preview stay bounded inside 475px rail
    await app.waitFor("id:artifact-preview-markdown");
    await app.waitFor("id:artifact-margin-bubble-c-md-cross");
    const railRect = app.layout("id:f3-narrow-rail");
    const mdRect = app.layout("id:artifact-preview-markdown");
    expect(railRect).not.toBeNull();
    expect(mdRect).not.toBeNull();
    expect(mdRect!.x + mdRect!.width).toBeLessThanOrEqual(railRect!.x + railRect!.width + 2);

    // 2. Clicking right-margin bubble opens floating edit card strictly BELOW the bubble (no occlusion)
    const bubbleRect = app.layout("id:artifact-margin-bubble-c-md-cross");
    expect(bubbleRect).not.toBeNull();
    await app.press("id:artifact-margin-bubble-c-md-cross");
    await app.waitFor("id:artifact-comment-composer");
    const cardFromBubble = app.layout("id:artifact-comment-composer");
    expect(cardFromBubble).not.toBeNull();
    expect(cardFromBubble!.y).toBeGreaterThanOrEqual(bubbleRect!.y + bubbleRect!.height);

    // Close card, then jump from left chip -> edit card also opens strictly BELOW the bubble
    await app.keyboard.press("escape");
    expect(app.shows("id:artifact-comment-composer")).toBe(false);
    await app.press("id:f3-jump-md-chip");
    await app.waitFor("id:artifact-comment-composer");
    const cardFromChip = app.layout("id:artifact-comment-composer");
    expect(cardFromChip).not.toBeNull();
    expect(cardFromChip!.y).toBeGreaterThanOrEqual(bubbleRect!.y + bubbleRect!.height);
    await app.keyboard.press("escape");

    // 3. Image preview: clicking pin #1 at 100% zoom opens edit card while zoom stays strictly 100%
    await app.press("id:f3-mode-img");
    await app.waitFor("id:artifact-image-pin-c-img-1");
    await app.waitFor("id:artifact-image-zoom-pct");
    expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("100%");

    await app.press("id:artifact-image-pin-c-img-1");
    await app.waitFor("id:artifact-comment-composer");
    expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("100%");

    // Closing and clicking pin #1 again must still keep 100% zoom (no accidental double-click zoom)
    await app.keyboard.press("escape");
    await app.press("id:artifact-image-pin-c-img-1");
    await app.waitFor("id:artifact-comment-composer");
    expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("100%");
    await app.keyboard.press("escape");

    // Explicit zoom-in button still works normally (100% -> 125% -> 156% -> 195%) and clicking pin preserves zoom
    await app.press("id:artifact-image-zoom-in");
    expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("125%");
    await app.press("id:artifact-image-pin-c-img-1");
    await app.waitFor("id:artifact-comment-composer");
    expect(app.texts("id:artifact-image-zoom-pct").join("")).toBe("125%");
    await app.keyboard.press("escape");
  });
});
