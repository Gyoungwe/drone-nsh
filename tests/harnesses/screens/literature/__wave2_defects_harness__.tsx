import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { DroneClient, LiteratureAnnotation, LiteratureRecord } from "../../../../src/client";
import { AnnotationFloatingBar, type PendingAnnotationDraft } from "../../../../src/screens/literature/AnnotationFloatingBar";
import { LiteratureDetailPane } from "../../../../src/screens/literature/LiteratureDetailPane";
import { LiteratureReaderToolbar } from "../../../../src/screens/literature/LiteratureReaderToolbar";
import type { ReaderPdfPageData } from "../../../../src/screens/literature/refined-blocks";
import { useLiteratureReader } from "../../../../src/screens/literature/use-literature-reader";
import { applyDroneTheme } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();

const BASE_PAPER: LiteratureRecord = {
  id: "paper-w2",
  title: "Wave 2 Real-Device E2E Regression Paper",
  authors: "Alice Smith, Bob Jones",
  journal: "Nature Methods",
  year: 2025,
  doi: "10.1038/s41592-025-00001-x",
  url: "",
  abstractZh: "中文摘要内容",
  abstractEn: "English abstract content",
  verification: "verified",
  previewKind: "pdf",
  previewPath: "/tmp/paper-w2.pdf",
  pageCount: 16,
  lastPage: 1,
};

function Wave2DefectsHarness() {
  const mode = signal<"reader" | "bar" | "toolbar-detail">("reader");

  // --- P0 #1 & P0 #2: Reader hook harness ---
  const paperSig = signal<LiteratureRecord>(BASE_PAPER);
  const pdfPageSig = signal<ReaderPdfPageData | null>(null);
  const rawLog: string[] = [];
  const logSnap = signal<string>("");
  const rawFetched: number[] = [];
  const fetchedSnap = signal<string>("");
  let flushScheduled = false;
  const scheduleLogFlush = () => {
    if (flushScheduled) return;
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      logSnap.set(rawLog.join("\n"));
      fetchedSnap.set(rawFetched.join(","));
    });
  };

  const mockBase = createMockFixtureDriver({ streamChunkDelayMs: 1 });
  const mockClient: DroneClient = {
    ...mockBase,
    literature: {
      ...mockBase.literature,
      pageMetrics: async (paperId) => ({
        paperId,
        pageCount: 16,
        pages: Array.from({ length: 16 }, (_, i) => ({ page: i + 1, width: 612, height: 792 })),
      }),
      previewPage: async (_id, page) => {
        rawFetched.push(page);
        scheduleLogFlush();
        return {
          page,
          pages: 16,
          html: `<body><span data-width="0.3" style="left:10%;top:10%;font-size:1.5vw">Page ${page}</span></body>`,
          text: `Page ${page}`,
        };
      },
      outline: async () => [],
      annotations: mockBase.literature.annotations,
    },
  };

  const reader = useLiteratureReader({
    client: mockClient,
    get paper() { return paperSig(); },
    records: [BASE_PAPER],
    get pdfPage() { return pdfPageSig(); },
    qaHistory: [],
    onAppendQaTurn: () => {},
    onSelectPaper: () => {},
    onClose: () => {},
  });

  const extractToken = () => {
    const html = reader.shellHtml() ?? "";
    const m = /TOKEN="([^"]+)"/.exec(html);
    return m ? m[1]! : "";
  };

  const fakeHandle = {
    injectJavaScript: (js: string) => {
      rawLog.push(js);
      scheduleLogFlush();
    },
  };

  // --- P1 #5: AnnotationFloatingBar harness ---
  const barDraft = signal<PendingAnnotationDraft | null>(null);
  const barEditing = signal<LiteratureAnnotation | null>(null);
  const barSavedCount = signal<number>(0);

  // --- P2 #6: Detail annotations ---
  const detailAnnotations: readonly LiteratureAnnotation[] = [
    {
      id: "ann-hl",
      paperId: "paper-w2",
      page: 1,
      kind: "highlight",
      color: "yellow",
      rects: [],
      sortIndex: "00001|01000|01000",
      quote: "Quoted passage text",
      comment: "Highlight comment",
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "ann-area",
      paperId: "paper-w2",
      page: 2,
      kind: "area",
      color: "green",
      rects: [{ x: 0.1, y: 0.2, w: 0.4, h: 0.3 }],
      sortIndex: "00002|02000|01000",
      quote: "",
      comment: "Figure 2 area note",
      createdAt: 2,
      updatedAt: 2,
    },
    {
      id: "ann-pin",
      paperId: "paper-w2",
      page: 3,
      kind: "note",
      color: "blue",
      rects: [{ x: 0.5, y: 0.5, w: 0, h: 0 }],
      sortIndex: "00003|05000|05000",
      quote: "   ",
      comment: "Pin note text",
      createdAt: 3,
      updatedAt: 3,
    },
  ];

  return (
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button testID="w2-mode-reader" onPress={() => mode.set("reader")}><Text>reader</Text></Button>
        <Button testID="w2-mode-bar" onPress={() => mode.set("bar")}><Text>bar</Text></Button>
        <Button testID="w2-mode-td" onPress={() => mode.set("toolbar-detail")}><Text>td</Text></Button>
      </View>

      <If when={mode() === "reader"}>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Button testID="w2-early-ready" onPress={() => reader.handleWebViewReady(fakeHandle)}>
              <Text>early-ready</Text>
            </Button>
            <Button
              testID="w2-update-pdfpage"
              onPress={() => pdfPageSig.set({
                number: 1,
                pages: 16,
                html: '<body><span data-width="0.2" style="left:5%;top:5%;font-size:1.2vw">Seeded P1</span></body>',
                text: "Seeded P1",
              })}
            >
              <Text>update-pdfpage</Text>
            </Button>
            <Button
              testID="w2-update-paper-lastpage"
              onPress={() => paperSig.set({ ...paperSig(), lastPage: 2 })}
            >
              <Text>update-lastpage</Text>
            </Button>
            <Button
              testID="w2-send-reader-ready"
              onPress={() => reader.handleBridgeMessage({ type: "reader_ready", token: extractToken() })}
            >
              <Text>reader-ready</Text>
            </Button>
            <Button testID="w2-jump-p5" onPress={() => reader.handleJumpToPage(5)}>
              <Text>jump-p5</Text>
            </Button>
            <Button testID="w2-jump-p10" onPress={() => reader.handleJumpToPage(10)}>
              <Text>jump-p10</Text>
            </Button>
            <Button testID="w2-clear-log" onPress={() => { rawLog.length = 0; logSnap.set(""); }}>
              <Text>clear-log</Text>
            </Button>
            <Button testID="w2-set-zoom-125" onPress={() => reader.zoom.set("1.25")}>
              <Text>zoom-125</Text>
            </Button>
            <Button testID="w2-set-tool-area" onPress={() => reader.annotationTool.set("area")}>
              <Text>tool-area</Text>
            </Button>
            <Button
              testID="w2-add-ann"
              onPress={() => {
                reader.handleBridgeMessage({
                  type: "selection_ready",
                  token: extractToken(),
                  page: 1,
                  quote: "Reactive hot update quote",
                  rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
                  anchor: { clientX: 120, clientY: 320 },
                });
                reader.handleCreateDraftWithColor("yellow");
              }}
            >
              <Text>add-ann</Text>
            </Button>
            <Button
              testID="w2-click-first-ann"
              onPress={() => {
                const first = reader.annotations()[0];
                if (!first) return;
                reader.handleBridgeMessage({
                  type: "annotation_click",
                  token: extractToken(),
                  id: first.id,
                  page: first.page,
                  anchor: { clientX: 120, clientY: 320 },
                });
              }}
            >
              <Text>click-ann</Text>
            </Button>
            <Button
              testID="w2-recolor-first-ann"
              onPress={() => {
                const first = reader.annotations()[0];
                if (first) reader.handleUpdateAnnotationColor(first, "green");
              }}
            >
              <Text>recolor-ann</Text>
            </Button>
            <Button
              testID="w2-delete-first-ann"
              onPress={() => {
                const first = reader.annotations()[0];
                if (first) reader.handleDeleteAnnotation(first.id);
              }}
            >
              <Text>delete-ann</Text>
            </Button>
          </View>
          <Text testID="w2-shell-ready">{reader.shellHtml() ? "shell:ready" : "shell:pending"}</Text>
          <Text testID="w2-editing-state">
            {`editing:${reader.editingAnnotation()?.id ?? "none"}:${reader.editingAnnotation()?.color ?? "none"}`}
          </Text>
          <Text testID="w2-fetched-pages">{`fetched:${fetchedSnap()}`}</Text>
          <Text testID="w2-log-summary">{logSnap()}</Text>
          <View style={{ minHeight: 160, position: "relative" }}>
            <AnnotationFloatingBar
              draft={reader.pendingDraft()}
              editingAnnotation={reader.editingAnnotation()}
              editingAnchor={reader.editingAnchor()}
              activeColor={reader.activeAnnColor()}
              onCreateWithColor={reader.handleCreateDraftWithColor}
              onAskAi={reader.handleAskAiFromBar}
              onUpdateColor={reader.handleUpdateAnnotationColor}
              onUpdateComment={reader.handleUpdateAnnotationComment}
              onDelete={reader.handleDeleteAnnotation}
              onDismiss={() => {
                reader.pendingDraft.set(null);
                reader.editingAnnotationId.set(null);
                reader.editingAnchor.set(null);
              }}
            />
          </View>
        </View>
      </If>

      <If when={mode() === "bar"}>
        <View style={{ flex: 1, position: "relative", gap: 8 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Button
              testID="w2-bar-pin"
              onPress={() => {
                barEditing.set(null);
                barDraft.set({ kind: "note", page: 1, quote: "", rects: [{ x: 0.5, y: 0.5, w: 0, h: 0 }], anchor: { clientX: 100, clientY: 300 } });
              }}
            >
              <Text>pin</Text>
            </Button>
            <Button
              testID="w2-bar-area"
              onPress={() => {
                barEditing.set(null);
                barDraft.set({ kind: "area", page: 1, quote: "", rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.3 }], anchor: { clientX: 100, clientY: 300 } });
              }}
            >
              <Text>area</Text>
            </Button>
            <Button
              testID="w2-bar-highlight"
              onPress={() => {
                barEditing.set(null);
                barDraft.set({ kind: "highlight", page: 1, quote: "Selected text", rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }], anchor: { clientX: 100, clientY: 300 } });
              }}
            >
              <Text>highlight</Text>
            </Button>
            <Button
              testID="w2-bar-edit-yellow"
              onPress={() => {
                barDraft.set(null);
                barEditing.set({ ...detailAnnotations[0]!, color: "yellow" });
              }}
            >
              <Text>edit-yellow</Text>
            </Button>
            <Button
              testID="w2-bar-edit-green"
              onPress={() => {
                barDraft.set(null);
                barEditing.set({ ...detailAnnotations[0]!, color: "green" });
              }}
            >
              <Text>edit-green</Text>
            </Button>
          </View>
          <Text testID="w2-bar-saved">{`saved:${barSavedCount()}`}</Text>
          <View style={{ flex: 1, minHeight: 220, position: "relative" }}>
            <AnnotationFloatingBar
              draft={barDraft()}
              editingAnnotation={barEditing()}
              editingAnchor={{ clientX: 100, clientY: 300 }}
              activeColor="yellow"
              onCreateWithColor={() => barSavedCount.set(barSavedCount() + 1)}
              onAskAi={() => {}}
              onUpdateColor={(ann, color) => barEditing.set({ ...ann, color })}
              onUpdateComment={() => {}}
              onDelete={() => {}}
              onDismiss={() => { barDraft.set(null); barEditing.set(null); }}
            />
          </View>
        </View>
      </If>

      <If when={mode() === "toolbar-detail"}>
        <View style={{ flex: 1, gap: 10 }}>
          <LiteratureReaderToolbar
            currentPage={2}
            totalPages={16}
            zoom="fit"
            annotationTool="select"
            searchOpen={false}
            searchQuery=""
            searching={false}
            searchHits={[]}
            activeHitIndex={0}
            onPageChange={() => {}}
            onZoomChange={() => {}}
            onAnnotationToolChange={() => {}}
            onToggleSearch={() => {}}
            onSearchQueryChange={() => {}}
            onSearchSubmit={() => {}}
            onStepHit={() => {}}
          />
          <LiteratureDetailPane
            paper={BASE_PAPER}
            loading={false}
            abstractMode="zh"
            onAbstractModeChange={() => {}}
            onOpenPreview={() => {}}
            annotations={detailAnnotations}
          />
        </View>
      </If>
    </View>
  );
}

mount(Wave2DefectsHarness);
export default Wave2DefectsHarness;
