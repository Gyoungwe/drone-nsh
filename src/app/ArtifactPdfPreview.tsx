import { PdfNative } from "drone-host-nshm";
import { effect, Image, Scroll, signal, Text, View } from "nsh";
import { language } from "../i18n";
import { V2Button } from "../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import { isAbsoluteLocalPath, resolveLocalImageSrc } from "./ArtifactImagePreview";

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function resolveSafePdfPreviewPath(filePath: string, page: number): string | null {
  const proc = (globalThis as { process?: { dataDir?: string | null; env?: Record<string, string | undefined> } }).process;
  const rawBase = (proc?.dataDir || proc?.env?.TMPDIR || proc?.env?.TEMP || proc?.env?.TMP || "").trim();
  if (!rawBase || !isAbsoluteLocalPath(rawBase)) return null;
  const sep = rawBase.includes("\\") ? "\\" : "/";
  const base = rawBase.replace(/[\\/]+$/, "");
  return `${base}${sep}drone-pdf-preview${sep}p-${stableHash(filePath)}-pg${page}.png`;
}

interface PdfPageRenderResult {
  readonly ok: boolean;
  readonly pageCount: number;
  readonly width: number;
  readonly height: number;
  readonly path: string;
  readonly error?: string;
}

export interface ArtifactPdfPreviewProps {
  readonly path: string;
  readonly title: string;
  readonly maxHeight: number;
  readonly onOpenExternal: () => void;
  readonly onPageStateChange?: (page: number, pageCount: number) => void;
}

export function ArtifactPdfPreview(props: ArtifactPdfPreviewProps) {
  const isZh = () => language() === "zh";
  const pdfPage = signal(1);
  const pdfPageCount = signal(0);
  const pdfPageSrc = signal<string | null>(null);
  const pdfAspectRatio = signal(1.38);
  let renderSeq = 0;

  effect(() => {
    void props.path;
    pdfPage.set(1);
    pdfPageCount.set(0);
    pdfPageSrc.set(null);
    props.onPageStateChange?.(1, 0);
  });

  effect(() => {
    const filePath = props.path;
    const page = pdfPage();
    const seq = ++renderSeq;
    if (!filePath || !isAbsoluteLocalPath(filePath) || typeof PdfNative?.renderPageToPng !== "function") {
      pdfPageSrc.set(null);
      return;
    }

    const outPng = resolveSafePdfPreviewPath(filePath, page);
    if (!outPng) {
      pdfPageSrc.set(null);
      return;
    }
    try {
      const raw = PdfNative.renderPageToPng(filePath, page, 960, outPng);
      const parsed = JSON.parse(raw) as Partial<PdfPageRenderResult>;
      if (parsed.ok && typeof parsed.path === "string" && parsed.path.length > 0) {
        const count = typeof parsed.pageCount === "number" && parsed.pageCount > 0 ? parsed.pageCount : 1;
        pdfPageCount.set(count);
        props.onPageStateChange?.(page, count);
        if (typeof parsed.width === "number" && parsed.width > 0 && typeof parsed.height === "number" && parsed.height > 0) {
          pdfAspectRatio.set(Math.max(0.5, Math.min(2.2, parsed.height / parsed.width)));
        }
        void resolveLocalImageSrc(parsed.path).then((res) => {
          if (seq !== renderSeq) return;
          pdfPageSrc.set(res.src);
        });
      } else {
        pdfPageSrc.set(null);
      }
    } catch {
      pdfPageSrc.set(null);
    }
  });

  return (
    <View
      testID="artifact-preview-pdf"
      style={{
        width: "100%",
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        overflow: "hidden",
      }}
    >
      <If when={Boolean(pdfPageSrc())}>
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
              {isZh() ? `第 ${pdfPage()} / ${pdfPageCount()} 页` : `${pdfPage()} / ${pdfPageCount()}`}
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
            width: "100%",
            maxHeight: props.maxHeight - 36,
            backgroundColor: palette().canvas,
            padding: 8,
          }}
        >
          <Image
            testID="artifact-preview-pdf-page"
            src={pdfPageSrc() ?? ""}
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

      <If when={!pdfPageSrc()}>
        <View style={{ padding: 14, gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {props.title}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
            {isZh()
              ? "PDF 文档可直接点击下方按钮使用系统预览或默认阅读器打开完整阅读。"
              : "Open this PDF with your system Preview or default PDF viewer."}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
            {props.path}
          </Text>
          <View style={{ flexDirection: "row", paddingTop: 4 }}>
            <V2Button
              testID="artifact-preview-pdf-open-btn"
              variant="primary"
              size="xs"
              onPress={props.onOpenExternal}
            >
              {isZh() ? "用系统预览打开" : "Open in System Viewer"}
            </V2Button>
          </View>
        </View>
      </If>
    </View>
  );
}
