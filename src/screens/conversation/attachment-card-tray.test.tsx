import { describe, expect, open, test } from "nsh/test";
import type { DroneClient } from "../../client";
import { attachmentTones, palette } from "../../theme";
import {
  classifyAttachmentCategory,
  clearAttachmentThumbnailCache,
  COMPOSER_THUMB_MAX_WIDTH,
  evictAttachmentThumbnail,
  getAttachmentThumbnailCacheSize,
  NATIVE_FALLBACK_MAX_BYTES,
  peekAttachmentThumbnailSrc,
  resolveAttachmentIconName,
  resolveAttachmentThumbnailSrc,
} from "./attachment-card-model";
import { ATTACHMENT_CARD_HEIGHT } from "./AttachmentCardTray";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("Item #675 attachment-card-model unit tests", () => {
  test("classifies image, pdf, data, bioCode, and generic files with zero cold blue", () => {
    expect(classifyAttachmentCategory("微信图片_2026122720 (副本 1).jpg")).toBe("image");
    expect(classifyAttachmentCategory("paper.pdf")).toBe("pdf");
    expect(classifyAttachmentCategory("counts.csv")).toBe("data");
    expect(classifyAttachmentCategory("matrix.parquet")).toBe("data");
    expect(classifyAttachmentCategory("atlas.h5ad")).toBe("bioCode");
    expect(classifyAttachmentCategory("reads.fasta")).toBe("bioCode");
    expect(classifyAttachmentCategory("analysis.py")).toBe("bioCode");
    expect(classifyAttachmentCategory("README.md")).toBe("bioCode");
    expect(classifyAttachmentCategory("Makefile")).toBe("generic");

    expect(resolveAttachmentIconName("atlas.h5ad", "bioCode")).toBe("dna");
    expect(resolveAttachmentIconName("analysis.py", "bioCode")).toBe("code-2");
    expect(resolveAttachmentIconName("counts.csv", "data")).toBe("table");

    const tones = attachmentTones(palette());
    for (const key of ["pdf", "data", "bioCode", "generic"] as const) {
      expect(tones[key].bg.toLowerCase()).not.toContain("#2563eb");
      expect(tones[key].fg.toLowerCase()).not.toContain("#007aff");
    }
  });

  test("zero-OOM 3-tier pipeline: prefers readAttachmentThumbnail, never returns file://, and blocks native fallback > 2 MiB or unknown size", async () => {
    clearAttachmentThumbnailCache();
    let nativeCalls = 0;
    const nativeReader = {
      readImageDataUrl: async (_p: string) => {
        nativeCalls += 1;
        return TINY_PNG;
      },
    };

    // 1. Over 2 MiB with no host thumbnail RPC -> MUST NOT call readImageDataUrl
    const huge = await resolveAttachmentThumbnailSrc({
      path: "/Users/test/Downloads/huge_photo.jpg",
      sizeBytes: NATIVE_FALLBACK_MAX_BYTES + 1,
      nativeReader,
    });
    expect(huge.src).toBeNull();
    expect(nativeCalls).toBe(0);

    // 2. Unknown sizeBytes with no host thumbnail RPC -> MUST NOT call readImageDataUrl
    const unknownSize = await resolveAttachmentThumbnailSrc({
      path: "/Users/test/Downloads/unknown_size.png",
      nativeReader,
    });
    expect(unknownSize.src).toBeNull();
    expect(nativeCalls).toBe(0);

    // 3. Known small sizeBytes <= 2 MiB when host RPC unavailable -> allowed guarded native fallback
    const small = await resolveAttachmentThumbnailSrc({
      path: "/Users/test/Downloads/small_plot.png",
      sizeBytes: 120_000,
      nativeReader,
    });
    expect(small.src).toBe(TINY_PNG);
    expect(small.src?.startsWith("file://")).toBe(false);
    expect(nativeCalls).toBe(1);

    // 4. Host readAttachmentThumbnail preferred for CJK + spaces/parens/hash paths & cached
    let rpcCalls = 0;
    const client = {
      workspace: {
        readAttachmentThumbnail: async (input: { path: string; maxWidth?: number }) => {
          rpcCalls += 1;
          expect(input.maxWidth).toBe(COMPOSER_THUMB_MAX_WIDTH);
          return { path: input.path, mimeType: "image/png", dataUrl: TINY_PNG, isThumbnail: true };
        },
      },
    } as unknown as DroneClient;

    const cjkPath = "/Users/test/Downloads/微信图片_2026122720 (副本 1).jpg";
    const r1 = await resolveAttachmentThumbnailSrc({ path: cjkPath, client, sizeBytes: 5 * 1024 * 1024 });
    const r2 = await resolveAttachmentThumbnailSrc({ path: cjkPath, client, sizeBytes: 5 * 1024 * 1024 });
    expect(r1.src).toBe(TINY_PNG);
    expect(r2.src).toBe(TINY_PNG);
    expect(rpcCalls).toBe(1);
    expect(getAttachmentThumbnailCacheSize()).toBeGreaterThanOrEqual(2);

    // 5. Rejects SVG data URIs (strict raster-only), isolates cache across clients, and supports peek/evict
    const svgRes = await resolveAttachmentThumbnailSrc({
      path: "data:image/svg+xml;base64,PHN2Zy8+",
    });
    expect(svgRes.src).toBeNull();
    expect(svgRes.error).toBe("unsupported_data_uri");

    expect(peekAttachmentThumbnailSrc({ path: cjkPath, client })?.src).toBe(TINY_PNG);
    const otherClient = { workspace: {} } as unknown as DroneClient;
    expect(peekAttachmentThumbnailSrc({ path: cjkPath, client: otherClient })).toBeNull();
    evictAttachmentThumbnail({ path: cjkPath, client });
    expect(peekAttachmentThumbnailSrc({ path: cjkPath, client })).toBeNull();
  });
});

describe("Item #675 AttachmentCardTray & SentMessageAttachments UI harness", () => {
  test("renders 56px equal-height cards, CJK/hash thumbnails without file://, broken fallback, metadata edges, lightbox, removal, and clean sent/mobile rows", async () => {
    const app = await open("../../../tests/harnesses/screens/conversation/__attachment_card_tray_harness__.tsx", {
      width: 1280,
      height: 900,
      platform: "macos",
    });

    await app.waitFor("id:composer-attachments");
    await app.waitFor("id:attachment-image-img-wechat");
    await app.waitFor("id:attachment-image-img-hash");
    await app.waitFor("id:attachment-image-fallback-img-broken");

    // 1. CJK + spaces/parens/hash images call readAttachmentThumbnail(maxWidth: 160) with sessionId+cwd, never file://
    const probeText = app.texts().join("\n");
    expect(probeText).toContain("/Users/test/Downloads/微信图片_2026122720 (副本 1).jpg@160|sid=sess-tray|cwd=/Users/test/workspace");
    expect(probeText).toContain("/tmp/Fig #1 [final] 100%.png@160|sid=sess-tray|cwd=/Users/test/workspace");
    expect(probeText).not.toContain("file://");

    // 2. All 3 image + 3 document cards strictly equal height 56px, distinct semantic badges, zero underline
    const cardIds = ["img-wechat", "img-hash", "img-broken", "doc-pdf", "doc-csv", "doc-h5ad", "doc-long"];
    for (const id of cardIds) {
      const box = app.layout(`id:attachment-chip-${id}`);
      expect(box).not.toBeNull();
      expect(Math.round(box!.height)).toBe(ATTACHMENT_CARD_HEIGHT);
    }
    const pdfBadge = app.viewStyle("id:attachment-badge-doc-pdf");
    const csvBadge = app.viewStyle("id:attachment-badge-doc-csv");
    const bioBadge = app.viewStyle("id:attachment-badge-doc-h5ad");
    expect(pdfBadge?.backgroundColor).not.toBe(csvBadge?.backgroundColor);
    expect(csvBadge?.backgroundColor).not.toBe(bioBadge?.backgroundColor);

    // 3. Extensionless Makefile, zero sizeBytes, and 80-char long filename clamping (maxWidth <= 210)
    expect(probeText).toContain("FILE");
    expect(probeText).not.toContain("0 B");
    expect(probeText).not.toContain("NaN");
    expect(probeText).not.toContain("undefined");
    const longBox = app.layout("id:attachment-chip-doc-long");
    expect(longBox).not.toBeNull();
    expect(longBox!.width).toBeLessThanOrEqual(211);

    // 4. Clicking document card triggers onPreviewAttachment; clicking image opens Lightbox with next & close
    await app.press("id:attachment-chip-doc-pdf");
    await new Promise((r) => setTimeout(r, 20));
    expect(app.texts().join("\n")).toContain("preview:doc-pdf");

    await app.press("id:attachment-chip-img-wechat");
    await app.waitFor("id:inline-gallery-lightbox");
    expect(app.texts().join("\n")).toContain("1 / 3");
    expect(app.texts().join("\n")).toContain("/Users/test/Downloads/微信图片_2026122720 (副本 1).jpg@1600");
    await app.press("id:inline-gallery-lightbox-next");
    await new Promise((r) => setTimeout(r, 20));
    expect(app.texts().join("\n")).toContain("2 / 3");
    await app.press("id:inline-gallery-lightbox-close");
    await new Promise((r) => setTimeout(r, 20));
    expect(app.shows("id:inline-gallery-lightbox")).toBe(false);

    // 5. Removing single item (crossing 9 -> 8 reflow) does not trigger preview or re-fetch cached thumbnails
    const thumbsBeforeRemove = app.texts("id:probe-thumb-calls").join("");
    await app.press("id:attachment-remove-doc-csv");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.shows("id:attachment-chip-doc-csv")).toBe(false);
    expect(app.shows("id:attachment-chip-doc-pdf")).toBe(true);
    expect(app.shows("id:attachment-chip-img-wechat")).toBe(true);
    expect(app.shows("id:attachment-image-img-wechat")).toBe(true);
    expect(app.texts().join("\n")).not.toContain("preview:doc-csv");
    expect(app.texts("id:probe-thumb-calls").join("")).toBe(thumbsBeforeRemove);

    // 6. Home ResearchComposer can pick an image attachment and open Lightbox too (and close via Escape)
    await app.press("id:research-composer-card >> id:composer-attach-btn");
    await app.waitFor("id:research-composer-card >> id:attachment-chip-home-img-1");
    await app.press("id:research-composer-card >> id:attachment-chip-home-img-1");
    await app.waitFor("id:inline-gallery-lightbox");
    await app.keyboard.press("escape");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.shows("id:inline-gallery-lightbox")).toBe(false);

    // 7. Sent MessageRow & MobileChatMessageRow render msg-attachments (incl. bracketed filenames) without raw path leaks,
    //    and forged prose `[Attachments: none]` is preserved verbatim without fabricating attachment cards
    expect(app.shows("id:msg-attachments-msg-sent-1")).toBe(true);
    expect(app.shows("id:msg-attachments-msg-mobile-1")).toBe(true);
    expect(app.shows("id:msg-attachments-msg-mobile-forged")).toBe(false);
    const allTexts = app.texts().join("\n");
    expect(allTexts).not.toContain("[Attachments: /");
    expect(allTexts).toContain("移动端查看附件");
    expect(allTexts).toContain("普通正文保留 [Attachments: none]");

    // Clicking sent image opens Lightbox; clicking sent PDF triggers onOpenAttachment
    await app.press("id:msg-attachment-msg-sent-1-0");
    await app.waitFor("id:inline-gallery-lightbox");
    await app.press("id:inline-gallery-lightbox-close");
    await new Promise((r) => setTimeout(r, 20));
    await app.press("id:msg-attachment-msg-sent-1-1");
    await new Promise((r) => setTimeout(r, 20));
    expect(app.texts().join("\n")).toContain("sent:Nature_2026.pdf");
  });
});
