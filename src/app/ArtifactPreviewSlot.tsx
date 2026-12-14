import { PdfNative } from "drone-host-nshm";
import { Clipboard, effect, Image, Scroll, signal, Text, View, windowSize } from "nsh";
import { TextView } from "nsh/base";
import { language } from "../i18n";
import { MetaTag, V2Button } from "../primitives";
import { openLocalAttachment } from "../screens/conversation/files";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "../screens/ops/doc-preview";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import { buildHtmlPreviewDocument, detectArtifactFormat, formatJsonContent, parseDelimitedTable, wrapCodeAsMarkdownFence } from "./artifact-preview-format";
import type { ArtifactPreviewState } from "./use-drone-app";

export interface ArtifactPreviewSlotProps {
  readonly artifact: ArtifactPreviewState;
  readonly onClose: () => void;
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function isAbsoluteLocalPath(path: string): boolean {
  return /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) && !path.includes("\0") && !path.split(/[\\/]/).includes("..");
}

function resolveSafePdfPreviewPath(filePath: string, page: number): string | null {
  const proc = (globalThis as { process?: { dataDir?: string | null; env?: Record<string, string | undefined> } }).process;
  const rawBase = (proc?.dataDir || proc?.env?.TMPDIR || proc?.env?.TEMP || proc?.env?.TMP || "").trim();
  if (!rawBase || !isAbsoluteLocalPath(rawBase)) return null;
  const sep = rawBase.includes("\\") ? "\\" : "/";
  const base = rawBase.replace(/[\\/]+$/, "");
  return `${base}${sep}drone-pdf-preview${sep}p-${stableHash(filePath)}-pg${page}.png`;
}

function toFileImageSrc(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  if (normalized.startsWith("file://")) return normalized;
  return normalized.startsWith("/") ? `file://${encodeURI(normalized)}` : `file:///${encodeURI(normalized)}`;
}

interface PdfPageRenderResult {
  readonly ok: boolean;
  readonly pageCount: number;
  readonly width: number;
  readonly height: number;
  readonly path: string;
  readonly error?: string;
}

/**
 * Right-rail multi-format research artifact previewer (Quiet Monochrome v2).
 * Supports Markdown, CSV/TSV tables, syntax-highlighted code & JSON/YAML,
 * images, inline native PDF pages, sandboxed HTML/SVG, and binary file cards
 * with one-click OS default app launch.
 */
export function ArtifactPreviewSlot(props: ArtifactPreviewSlotProps) {
  const isZh = () => language() === "zh";
  const viewMode = signal<"rendered" | "source">("rendered");
  const copied = signal(false);

  // Inline native PDF rasterization state
  const pdfPage = signal(1);
  const pdfPageCount = signal(0);
  const pdfPngPath = signal<string | null>(null);
  const pdfAspectRatio = signal(1.38);

  const fmt = () => detectArtifactFormat(props.artifact.path || props.artifact.title);
  const previewMaxHeight = () => Math.max(360, windowSize().height - 230);

  // Reset per-file UI state whenever the active artifact changes
  effect(() => {
    void props.artifact.id;
    void props.artifact.path;
    viewMode.set("rendered");
    copied.set(false);
    pdfPage.set(1);
    pdfPageCount.set(0);
    pdfPngPath.set(null);
  });

  // Render active PDF page via native PdfNative bridge when available on local disk
  effect(() => {
    const currentFmt = fmt();
    const filePath = props.artifact.path;
    const page = pdfPage();
    if (
      currentFmt.kind !== "pdf" ||
      !filePath ||
      !isAbsoluteLocalPath(filePath) ||
      typeof PdfNative?.renderPageToPng !== "function"
    ) {
      pdfPngPath.set(null);
      return;
    }

    const outPng = resolveSafePdfPreviewPath(filePath, page);
    if (!outPng) { pdfPngPath.set(null); return; }
    try {
      const raw = PdfNative.renderPageToPng(filePath, page, 960, outPng);
      const parsed = JSON.parse(raw) as Partial<PdfPageRenderResult>;
      if (parsed.ok && typeof parsed.path === "string" && parsed.path.length > 0) {
        const count = typeof parsed.pageCount === "number" && parsed.pageCount > 0 ? parsed.pageCount : 1;
        pdfPageCount.set(count);
        if (typeof parsed.width === "number" && parsed.width > 0 && typeof parsed.height === "number" && parsed.height > 0) {
          pdfAspectRatio.set(Math.max(0.5, Math.min(2.2, parsed.height / parsed.width)));
        }
        pdfPngPath.set(parsed.path);
      } else {
        pdfPngPath.set(null);
      }
    } catch {
      pdfPngPath.set(null);
    }
  });

  const parsedTable = () => {
    const currentFmt = fmt();
    if (currentFmt.kind !== "table") return null;
    return parseDelimitedTable(props.artifact.content ?? "", currentFmt.delimiter ?? ",");
  };

  const formattedJson = () => {
    const currentFmt = fmt();
    if (currentFmt.kind !== "json") return null;
    return formatJsonContent(props.artifact.content ?? "", currentFmt.isJsonl);
  };

  const badgeText = (): string => {
    const currentFmt = fmt();
    const base = isZh() ? currentFmt.labelZh : currentFmt.labelEn;
    if (currentFmt.kind === "table" && !props.artifact.loading && !props.artifact.error) {
      const tbl = parsedTable();
      if (tbl && tbl.totalCols > 0) {
        return isZh()
          ? `${base} · ${tbl.totalRows}行×${tbl.totalCols}列`
          : `${base} · ${tbl.totalRows}×${tbl.totalCols}`;
      }
    }
    if (currentFmt.kind === "pdf" && pdfPageCount() > 0) {
      return isZh()
        ? `PDF · 第 ${pdfPage()}/${pdfPageCount()} 页`
        : `PDF · Page ${pdfPage()}/${pdfPageCount()}`;
    }
    return base;
  };

  const canCopyText = () =>
    !fmt().skipTextRead &&
    !props.artifact.loading &&
    !props.artifact.error &&
    typeof props.artifact.content === "string";

  const handleCopy = () => {
    const text = props.artifact.content ?? "";
    void Clipboard.writeText(text)
      .then((res) => {
        if (res === "written") {
          copied.set(true);
          setTimeout(() => copied.set(false), 1600);
        }
      })
      .catch(() => {});
  };

  const handleOpenExternal = () => {
    if (!props.artifact.path) return;
    void openLocalAttachment(props.artifact.path);
  };

  const isContentReady = () => !props.artifact.loading && !props.artifact.error;
  const showSourceView = () =>
    isContentReady() &&
    !fmt().skipTextRead &&
    (fmt().kind === "text" || viewMode() === "source");

  return (
    <View testID="artifact-preview-slot" style={{ gap: 8 }}>
      {/* Top lightweight toolbar: format badge + Render/Source toggle + Copy + Open in OS */}
      <View
        testID="artifact-preview-toolbar"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 6,
          paddingBottom: 2,
        }}
      >
        <MetaTag tone="accent" testID="artifact-preview-format-badge">
          {badgeText()}
        </MetaTag>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <If when={fmt().supportsSourceToggle && isContentReady()}>
            <V2Button
              testID="artifact-preview-mode-toggle"
              variant="ghost"
              size="xs"
              onPress={() => viewMode.set(viewMode() === "rendered" ? "source" : "rendered")}
            >
              {viewMode() === "rendered"
                ? (isZh() ? "源码" : "Source")
                : (isZh() ? "渲染" : "Rendered")}
            </V2Button>
          </If>

          <If when={canCopyText()}>
            <V2Button
              testID="artifact-preview-copy"
              variant="ghost"
              size="xs"
              onPress={handleCopy}
            >
              {copied() ? (isZh() ? "已复制" : "Copied") : (isZh() ? "复制" : "Copy")}
            </V2Button>
          </If>

          <If when={Boolean(props.artifact.path)}>
            <V2Button
              testID="artifact-preview-open-external"
              variant="secondary"
              size="xs"
              onPress={handleOpenExternal}
            >
              {isZh() ? "系统打开" : "Open"}
            </V2Button>
          </If>
        </View>
      </View>

      {/* Loading indicator */}
      <If when={Boolean(props.artifact.loading)}>
        <View
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            padding: 12,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {isZh() ? "正在读取文件内容…" : "Loading file preview…"}
          </Text>
        </View>
      </If>

      {/* Error notice */}
      <If when={Boolean(props.artifact.error)}>
        <View
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().destructive,
            backgroundColor: palette().surface,
            padding: 10,
            gap: 6,
          }}
        >
          <Text
            testID="artifact-preview-error"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}
          >
            {props.artifact.error ?? ""}
          </Text>
        </View>
      </If>

      {/* 1. Source view (for toggleable formats in source mode) OR plain text */}
      <If when={showSourceView()}>
        <Scroll
          style={{
            maxHeight: previewMaxHeight(),
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 10,
          }}
        >
          <Text
            testID="artifact-preview-code"
            style={{
              fontFamily: "monospace",
              fontSize: 11.5,
              lineHeight: 17,
              color: palette().ink,
            }}
          >
            {props.artifact.content || (isZh() ? "(空文件)" : "(Empty file)")}
          </Text>
        </Scroll>
      </If>

      {/* 2. Markdown rendered view */}
      <If when={isContentReady() && fmt().kind === "markdown" && viewMode() === "rendered"}>
        <Scroll
          style={{
            maxHeight: previewMaxHeight(),
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            paddingHorizontal: 12,
            paddingVertical: 10,
          }}
        >
          <View testID="artifact-preview-markdown">
            <TextView
              markdown={
                (props.artifact.content ?? "").trim()
                  ? sanitizeBotDocPreviewMarkdown(props.artifact.content ?? "")
                  : (isZh() ? "*（空 Markdown 文档）*" : "*(Empty Markdown document)*")
              }
              selectable={true}
              onLinkPress={(e) => openSafePreviewLink(e.url)}
              options={{ math: true, alerts: true, links: true }}
              codeBlockActions={[{ id: "copy" }]}
              styles={{
                heading1: { fontSize: 15, fontWeight: "600", lineHeight: 22, color: palette().ink },
                heading2: { fontSize: 13.5, fontWeight: "600", lineHeight: 20, color: palette().ink },
                heading3: { fontSize: 12.5, fontWeight: "600", lineHeight: 18, color: palette().ink },
                paragraph: { color: palette().ink, fontSize: 12.5, lineHeight: 19 },
              }}
            />
          </View>
        </Scroll>
      </If>

      {/* 3. CSV / TSV Table rendered view */}
      <If when={isContentReady() && fmt().kind === "table" && viewMode() === "rendered"}>
        <View
          testID="artifact-preview-table"
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            overflow: "hidden",
          }}
        >
          <If when={(parsedTable()?.headers.length ?? 0) === 0}>
            <View style={{ padding: 12 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {isZh() ? "(空数据表)" : "(Empty table)"}
              </Text>
            </View>
          </If>

          <If when={(parsedTable()?.headers.length ?? 0) > 0}>
            <Scroll style={{ maxHeight: previewMaxHeight() - 36 }}>
              <Scroll horizontal={true}>
                <View style={{ minWidth: "100%" }}>
                  {/* Header row */}
                  <View
                    style={{
                      flexDirection: "row",
                      backgroundColor: palette().surfaceSubtle,
                      borderBottomWidth: 1,
                      borderBottomColor: palette().borderStrong,
                    }}
                  >
                    <Each of={parsedTable()?.headers ?? []} key="index">
                      {(col) => (
                        <View
                          style={{
                            width: 118,
                            paddingHorizontal: 8,
                            paddingVertical: 6,
                            borderRightWidth: 1,
                            borderRightColor: palette().border,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "600",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {col() || "—"}
                          </Text>
                        </View>
                      )}
                    </Each>
                  </View>

                  {/* Data rows */}
                  <Each of={parsedTable()?.rows ?? []} key="index">
                    {(row, rIdx) => (
                      <View
                        style={{
                          flexDirection: "row",
                          backgroundColor:
                            rIdx() % 2 === 0 ? palette().surface : palette().canvas,
                          borderBottomWidth: 1,
                          borderBottomColor: palette().border,
                        }}
                      >
                        <Each
                          of={(parsedTable()?.headers ?? []).map((_, cIdx) => row()[cIdx] ?? "")}
                          key="index"
                        >
                          {(cell) => (
                            <View
                              style={{
                                width: 118,
                                paddingHorizontal: 8,
                                paddingVertical: 5,
                                borderRightWidth: 1,
                                borderRightColor: palette().border,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  lineHeight: 15,
                                  color: palette().ink,
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {cell()}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    )}
                  </Each>
                </View>
              </Scroll>
            </Scroll>

            <If when={Boolean(parsedTable()?.truncated)}>
              <View
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderTopWidth: 1,
                  borderTopColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    color: palette().inkMuted,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {isZh()
                    ? `仅预览前 ${parsedTable()!.rows.length} 行（共 ${parsedTable()!.totalRows} 行 × ${parsedTable()!.totalCols} 列），可点「系统打开」查看全表`
                    : `Showing first ${parsedTable()!.rows.length} of ${parsedTable()!.totalRows} rows (${parsedTable()!.totalCols} cols). Click Open for full table.`}
                </Text>
              </View>
            </If>
          </If>
        </View>
      </If>

      {/* 4. Code & JSON / YAML syntax-highlighted view */}
      <If
        when={
          isContentReady() &&
          (fmt().kind === "code" || fmt().kind === "json") &&
          viewMode() === "rendered"
        }
      >
        <Scroll
          style={{
            maxHeight: previewMaxHeight(),
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 8,
          }}
        >
          <View testID="artifact-preview-code">
            <TextView
              markdown={wrapCodeAsMarkdownFence(
                fmt().kind === "json"
                  ? (formattedJson()?.formatted ?? "")
                  : (props.artifact.content ?? ""),
                fmt().language ?? "",
              )}
              selectable={true}
              options={{ math: false, alerts: false, links: false }}
              codeBlockActions={[{ id: "copy" }]}
              styles={{
                paragraph: { color: palette().ink, fontSize: 11.5, lineHeight: 17 },
              }}
            />
          </View>
        </Scroll>
      </If>

      {/* 5. Image preview */}
      <If when={isContentReady() && fmt().kind === "image"}>
        <View
          testID="artifact-preview-image-card"
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 10,
            gap: 8,
          }}
        >
          <Image
            testID="artifact-preview-image"
            src={toFileImageSrc(props.artifact.path)}
            style={{
              width: "100%",
              height: Math.min(360, previewMaxHeight() - 80),
              maxHeight: 360,
              objectFit: "contain",
              borderRadius: RADIUS.control,
              backgroundColor: palette().canvas,
            }}
          />
          <View style={{ gap: 2 }}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.artifact.title}
            </Text>
            <Text
              style={{
                fontSize: 10.5,
                fontFamily: "monospace",
                color: palette().inkSubtle,
                numberOfLines: 2,
                textOverflow: "ellipsis",
              }}
            >
              {props.artifact.path}
            </Text>
          </View>
        </View>
      </If>

      {/* 6. PDF preview (inline native page rasterization with pagination + fallback info card) */}
      <If when={isContentReady() && fmt().kind === "pdf"}>
        <View
          testID="artifact-preview-pdf"
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            overflow: "hidden",
          }}
        >
          <If when={Boolean(pdfPngPath())}>
            <If when={pdfPageCount() > 1}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderBottomWidth: 1,
                  borderBottomColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                }}
              >
                <V2Button
                  testID="artifact-preview-pdf-prev"
                  variant="ghost"
                  size="xs"
                  disabled={pdfPage() <= 1}
                  onPress={() => pdfPage.update((p) => Math.max(1, p - 1))}
                >
                  {isZh() ? "上一页" : "Prev"}
                </V2Button>
                <Text
                  style={{
                    fontSize: 11,
                    color: palette().inkMuted,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {isZh()
                    ? `第 ${pdfPage()} / ${pdfPageCount()} 页`
                    : `${pdfPage()} / ${pdfPageCount()}`}
                </Text>
                <V2Button
                  testID="artifact-preview-pdf-next"
                  variant="ghost"
                  size="xs"
                  disabled={pdfPage() >= pdfPageCount()}
                  onPress={() => pdfPage.update((p) => Math.min(pdfPageCount(), p + 1))}
                >
                  {isZh() ? "下一页" : "Next"}
                </V2Button>
              </View>
            </If>
            <Scroll
              style={{
                maxHeight: previewMaxHeight() - 36,
                backgroundColor: palette().canvas,
                padding: 8,
              }}
            >
              <Image
                testID="artifact-preview-pdf-page"
                src={toFileImageSrc(pdfPngPath() ?? "")}
                style={{
                  width: "100%",
                  height: Math.round(320 * pdfAspectRatio()),
                  objectFit: "contain",
                  borderRadius: RADIUS.control,
                  backgroundColor: palette().surface,
                }}
              />
            </Scroll>
          </If>

          <If when={!pdfPngPath()}>
            <View style={{ padding: 14, gap: 8 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {props.artifact.title}
              </Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
                {isZh()
                  ? "PDF 文档可直接点击下方按钮使用系统预览或默认阅读器打开完整阅读。"
                  : "Open this PDF with your system Preview or default PDF viewer."}
              </Text>
              <Text
                style={{
                  fontSize: 10.5,
                  fontFamily: "monospace",
                  color: palette().inkSubtle,
                }}
              >
                {props.artifact.path}
              </Text>
              <View style={{ flexDirection: "row", paddingTop: 4 }}>
                <V2Button
                  testID="artifact-preview-pdf-open-btn"
                  variant="primary"
                  size="xs"
                  onPress={handleOpenExternal}
                >
                  {isZh() ? "用系统预览打开" : "Open in System Viewer"}
                </V2Button>
              </View>
            </View>
          </If>
        </View>
      </If>

      {/* 7. HTML / SVG sandboxed rendered preview (reuses LazyArtifactWebView with error recovery & progress bar) */}
      <If when={isContentReady() && fmt().kind === "html" && viewMode() === "rendered"}>
        <View testID="artifact-preview-html">
          <LazyArtifactWebView
            open={true}
            kind="html"
            hideHeader={true}
            height={Math.min(420, previewMaxHeight())}
            pdfHtml={buildHtmlPreviewDocument(props.artifact.content ?? "", fmt().isSvg)}
            testID="artifact-preview-webview"
            onClose={() => viewMode.set("source")}
            onRetry={() => {
              viewMode.set("source");
              queueMicrotask(() => viewMode.set("rendered"));
            }}
          />
        </View>
      </If>

      {/* 8. Binary scientific / office file card */}
      <If when={isContentReady() && fmt().kind === "binary"}>
        <View
          testID="artifact-preview-binary-card"
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            padding: 14,
            gap: 8,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {props.artifact.title}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
            {isZh()
              ? (fmt().descriptionZh ?? "二进制数据文件，不支持纯文本直接展示。")
              : (fmt().descriptionEn ?? "Binary file. Open with the system default application.")}
          </Text>
          <Text
            style={{
              fontSize: 10.5,
              fontFamily: "monospace",
              color: palette().inkSubtle,
            }}
          >
            {props.artifact.path}
          </Text>
          <View style={{ flexDirection: "row", paddingTop: 4 }}>
            <V2Button
              testID="artifact-preview-binary-open-btn"
              variant="primary"
              size="xs"
              onPress={handleOpenExternal}
            >
              {isZh() ? "用系统默认应用打开" : "Open with Default App"}
            </V2Button>
          </View>
        </View>
      </If>
    </View>
  );
}
