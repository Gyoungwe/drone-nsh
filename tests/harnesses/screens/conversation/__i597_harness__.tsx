import { host, mount, Scroll, signal, Text, View } from "nsh";
import type { ChatInlineImage, ChatMessage, DroneClient, WorkspaceImageThumbnail } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { MessageRow } from "../../../../src/screens/conversation/MessageRow";
import { clearInlineGalleryThumbCache } from "../../../../src/screens/conversation/InlineImageGallery";
import { palette, TYPOGRAPHY } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";
import { applyHarnessTheme } from "../../shared/dark-palette";

interface I597HarnessParams {
  readonly theme?: "light" | "dark";
  readonly cleanScreenshot?: boolean;
  readonly includeTableImageProbe?: boolean;
}

function makeFigureSvgDataUrl(title: string, accent: string, bg: string): string {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260" viewBox="0 0 400 260">`,
    `<rect width="400" height="260" fill="${bg}"/>`,
    `<rect x="16" y="16" width="368" height="228" rx="10" fill="white" fill-opacity="0.92" stroke="${accent}" stroke-width="2"/>`,
    `<line x1="48" y1="205" x2="352" y2="205" stroke="#64748b" stroke-width="1.5"/>`,
    `<line x1="48" y1="54" x2="48" y2="205" stroke="#64748b" stroke-width="1.5"/>`,
    `<polyline fill="none" stroke="${accent}" stroke-width="3" points="60,188 110,140 160,152 210,88 260,104 310,66 340,78"/>`,
    `<circle cx="110" cy="140" r="5" fill="${accent}"/>`,
    `<circle cx="210" cy="88" r="5" fill="${accent}"/>`,
    `<circle cx="310" cy="66" r="5" fill="${accent}"/>`,
    `<text x="58" y="42" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="700" fill="#1e293b">${title}</text>`,
    `</svg>`,
  ].join("");
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const FIGURE_DATA: Record<string, string> = {
  "/Users/alice/research/figures/fig1_volcano.png": makeFigureSvgDataUrl("Fig 1 · Volcano Plot", "#2563eb", "#eff6ff"),
  "/Users/alice/research/figures/fig2_umap.png": makeFigureSvgDataUrl("Fig 2 · UMAP Clusters", "#0d9488", "#f0fdfa"),
  "/Users/alice/research/figures/fig3_heatmap.png": makeFigureSvgDataUrl("Fig 3 · Marker Heatmap", "#7c3aed", "#f5f3ff"),
  "/Users/alice/research/figures/fig4_km.png": makeFigureSvgDataUrl("Fig 4 · Survival Curve", "#d97706", "#fffbeb"),
  "/Users/alice/research/figures/fig5_manhattan.png": makeFigureSvgDataUrl("Fig 5 · Manhattan GWAS", "#db2777", "#fdf2f8"),
  "/Users/alice/research/deliverables/final_panel.png": makeFigureSvgDataUrl("Final · 300 DPI Panel", "#059669", "#ecfdf5"),
};

const SHOW_IMAGES: readonly ChatInlineImage[] = [
  { path: "/Users/alice/research/figures/fig1_volcano.png", title: "Fig 1 · Volcano Plot", source: "show_image", exists: true },
  { path: "/Users/alice/research/figures/fig2_umap.png", title: "Fig 2 · UMAP Clusters", source: "show_image", exists: true },
  { path: "/Users/alice/research/figures/fig3_heatmap.png", title: "Fig 3 · Marker Heatmap", source: "show_image", exists: true },
  { path: "/Users/alice/research/figures/fig4_km.png", title: "Fig 4 · Survival Curve", source: "show_image", exists: true },
  { path: "/Users/alice/research/figures/fig5_manhattan.png", title: "Fig 5 · Manhattan GWAS", source: "show_image", exists: true },
  { path: "/Users/alice/research/figures/fig6_moved.png", title: "Fig 6 · Archived Draft", source: "show_image", exists: false },
];

const ASSISTANT_MD = [
  "已完成 **6 张候选图件** 的视觉自检与终稿交付，相关路径可直接点击在右栏预览：",
  "- 绝对路径：/Users/alice/research/figures/fig1_volcano.png 与（/Users/alice/research/a.md）。",
  "- 含空格与中文的反引号路径：`/Users/alice/Obsidian Vault/方案.md` 与 `scripts/plot.R:42`。",
  "- 远程图片不静默拉取：![Nature Reference](https://example.com/a.png)",
  "",
  "```bash",
  "# 代码块内路径与敏感路径绝不误伤：",
  "cat /etc/hosts",
  "cat ~/.pi/settings.json",
  "```",
].join("\n");

const DEMO_MESSAGE: ChatMessage = {
  id: "msg-i597-demo",
  role: "assistant",
  botId: "bee",
  content: ASSISTANT_MD,
  createdAt: 1_735_000_000_000,
  images: SHOW_IMAGES,
  deliverables: [
    {
      path: "/Users/alice/research/deliverables/final_panel.png",
      relativePath: "deliverables/final_panel.png",
      title: "Final 300 DPI Main Figure",
      ext: "PNG",
      kind: "figure",
      primary: true,
      source: "deliver_files",
      exists: true,
    },
    {
      path: "/Users/alice/research/deliverables/analysis_report.md",
      relativePath: "deliverables/analysis_report.md",
      title: "Differential Expression Report",
      ext: "MD",
      kind: "report",
      source: "deliver_files",
      exists: true,
    },
  ],
};

const TABLE_PROBE_MD = [
  "",
  "| Col A | Col B |",
  "| --- | --- |",
  "| ![TableEtc](/etc/passwd.png) | ![TableSpy](https://evil.example.com/table-spy.png) |",
].join("\n");

export default function I597Harness() {
  const params = (host.params ?? {}) as I597HarnessParams;
  const isDark = signal(params.theme === "dark");
  const demoMessage: ChatMessage = params.includeTableImageProbe
    ? { ...DEMO_MESSAGE, content: `${ASSISTANT_MD}\n${TABLE_PROBE_MD}` }
    : DEMO_MESSAGE;
  applyHarnessTheme(params.theme === "dark" ? "dark" : "light");
  setLanguage("zh");
  clearInlineGalleryThumbCache();

  const openedLog = signal("opened:none");
  const linkLog = signal("link:none");
  const recordedWidths: number[] = [];
  const thumbMaxWidths = signal<string>("");

  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const client: DroneClient = {
    ...base,
    workspace: {
      ...base.workspace,
      async readImageThumbnail(input): Promise<WorkspaceImageThumbnail> {
        const path = typeof input === "string" ? input : input.path;
        const maxWidth = typeof input === "string" ? 400 : (input.maxWidth ?? 400);
        recordedWidths.push(maxWidth);
        queueMicrotask(() => thumbMaxWidths.set(recordedWidths.join(",")));
        const dataUrl = FIGURE_DATA[path];
        if (!dataUrl) throw new Error(`ENOENT: ${path}`);
        return {
          path,
          mimeType: "image/svg+xml",
          dataUrl,
          width: 400,
          height: 260,
          isThumbnail: maxWidth <= 400,
        };
      },
    },
  };

  return (
    <View
      testID="i597-harness-root"
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        padding: 18,
        gap: 10,
      }}
    >
      <If when={!params.cleanScreenshot}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text testID="i597-opened-log" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {openedLog()}
          </Text>
          <Text testID="i597-link-log" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {linkLog()}
          </Text>
          <Text testID="i597-thumb-widths" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {thumbMaxWidths()}
          </Text>
          <V2Button
            testID="i597-toggle-theme"
            size="xs"
            variant="secondary"
            onPress={() => {
              const next = !isDark();
              isDark.set(next);
              applyHarnessTheme(next ? "dark" : "light");
            }}
          >
            {isDark() ? "Warm" : "Glass/Dark"}
          </V2Button>
        </View>
      </If>

      <Scroll style={{ flex: 1 }}>
        <View style={{ maxWidth: 860, width: "100%", alignSelf: "center" }}>
          <MessageRow
            session="sess-i597"
            client={client}
            cwd="/Users/alice/research"
            message={() => demoMessage}
            onOpenAttachment={(att) => openedLog.set(`opened:${att.path}`)}
            onOpenLink={(url) => linkLog.set(`link:${url}`)}
          />
        </View>
      </Scroll>
    </View>
  );
}

mount(I597Harness);
