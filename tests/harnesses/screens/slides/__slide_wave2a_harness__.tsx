import { host, mount, signal, Text, View } from "nsh";
import type { SlideDeckSnapshot, SlideNativePayloadKind, SlidePagePreviewResult, SlidePageSummary } from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { SlideCanvasStage } from "../../../../src/screens/slides/SlideCanvasStage";
import { SlideElementPropertyBar } from "../../../../src/screens/slides/SlideElementPropertyBar";
import { SlideNativeDataModal } from "../../../../src/screens/slides/SlideNativeDataModal";
import { SlideNoticeBanner } from "../../../../src/screens/slides/SlideStageToolbar";
import { SlideThumbnailRail } from "../../../../src/screens/slides/SlideThumbnailRail";
import type { SlideSelectedElementPayload } from "../../../../src/screens/slides/slide-direct-editor-script";
import { applyDroneTheme } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const SLIDES: readonly SlidePageSummary[] = [
  { index: 1, id: "slide_01", title: "Cover", stage: "final", svgRelativePath: "svg_output/slide_01.svg", reviewPngRelativePath: "review/slide_01.png", hasNote: true, updatedAt: 1 },
  { index: 2, id: "slide_02", title: "Results", stage: "draft", svgRelativePath: "svg_output/slide_02.svg", hasNote: false, updatedAt: 2 },
];

const SNAPSHOT: SlideDeckSnapshot = {
  deck: {
    id: "deck-w2a",
    slug: "w2a-deck",
    title: "Wave 2A Deck",
    bindingMode: "standalone",
    workspaceCwd: "/tmp/w2a",
    deckDir: "/tmp/w2a",
    sessionId: "sess-w2a",
    aspectRatio: "16:9",
    generationMode: "quick",
    createdAt: 1,
    updatedAt: 1,
  },
  slides: SLIDES,
  pptxFiles: [],
  hasDesignSpec: true,
  revision: 1,
  headRevId: "r0001",
};

const PREVIEW: SlidePagePreviewResult = {
  deckId: "deck-w2a",
  index: 1,
  svgRelativePath: "svg_output/slide_01.svg",
  svgContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><text id="el_t01" x="80" y="120" font-size="28">Title</text></svg>',
  reviewPngAbsolutePath: "/tmp/w2a/review/slide_01.png",
  noteContent: "",
  noteSource: "none",
  revision: 1,
};

export default function SlideWave2AHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const mode = ((host.params as { mode?: string } | undefined)?.mode ?? "stage") as "propbar" | "modal" | "rail" | "rail-compact" | "stage" | "stage-race" | "stage-self-patch" | "notice";
  const log = signal<string[]>([]);
  const pushLog = (entry: string) => log.set([...log(), entry]);
  const controlledEdit = signal(false);
  const stageSlideIdx = signal(1);
  const stagePreview = signal<SlidePagePreviewResult>(PREVIEW);
  let resolveSlowPatch: (() => void) | null = null;

  const selected = signal<SlideSelectedElementPayload>({
    elementId: "el_t01",
    tag: "text",
    kind: "text",
    pptxTier: 1,
    style: { fontSize: 24, fontWeight: "400", textAnchor: "start", fill: "#1F1E1A" },
    bbox: { x: 80, y: 120, w: 300, h: 40 },
    text: "Title",
  });
  const modalKind = signal<SlideNativePayloadKind>("table");
  const modalOpen = signal(true);
  const locks = signal<Record<string, boolean>>({});
  const client = createMockFixtureDriver();

  return (
    <View style={{ flex: 1 }}>
      <Text testID="w2a-log">{log().join("|")}</Text>

      <If when={mode === "propbar"}>
        <SlideElementPropertyBar
          selected={selected()}
          onUpdateStyle={(patch) => pushLog(`style:${JSON.stringify(patch)}`)}
          onDeleteElement={(id) => pushLog(`delete:${id}`)}
          onOpenNativeData={(id, kind) => pushLog(`native:${id}:${kind}`)}
          onInsertElement={(kind) => pushLog(`insert:${kind}`)}
        />
      </If>

      <If when={mode === "modal"}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text testID="w2a-switch-chart" onPress={() => { modalKind.set("chart"); modalOpen.set(true); }}>chart</Text>
          <Text testID="w2a-switch-formula" onPress={() => { modalKind.set("formula"); modalOpen.set(true); }}>formula</Text>
        </View>
        <SlideNativeDataModal
          open={modalOpen()}
          kind={modalKind()}
          elementId="el_native_1"
          onClose={() => modalOpen.set(false)}
          onSubmit={(p) => { pushLog(`submit:${p.kind}:${JSON.stringify(p.nativeJson)}`); modalOpen.set(false); }}
        />
      </If>

      <If when={mode === "rail"}>
        <SlideThumbnailRail
          slides={SLIDES}
          currentIndex={1}
          thumbnails={{ 1: null, 2: null }}
          editMode={true}
          lockedSlideIds={locks()}
          onSelectSlide={(idx) => pushLog(`select:${idx}`)}
          onMoveSlide={(idx, dir) => pushLog(`move:${idx}:${dir}`)}
          onDuplicateSlide={(idx) => pushLog(`dup:${idx}`)}
          onDeleteSlide={(idx) => pushLog(`del:${idx}`)}
          onToggleLockSlide={(idx, next) => {
            const id = SLIDES.find((s) => s.index === idx)!.id;
            locks.set({ ...locks(), [id]: next });
            pushLog(`lock:${idx}:${next}`);
          }}
          onInsertBlankSlide={() => pushLog("insert_blank")}
        />
      </If>

      <If when={mode === "rail-compact"}>
        <SlideThumbnailRail
          slides={SLIDES}
          currentIndex={1}
          thumbnails={{ 1: null, 2: null }}
          compact={true}
          editMode={true}
          lockedSlideIds={locks()}
          onSelectSlide={(idx) => pushLog(`select:${idx}`)}
          onMoveSlide={(idx, dir) => pushLog(`move:${idx}:${dir}`)}
          onToggleLockSlide={(idx, next) => {
            const id = SLIDES.find((s) => s.index === idx)!.id;
            locks.set({ ...locks(), [id]: next });
            pushLog(`lock:${idx}:${next}`);
          }}
          onInsertBlankSlide={() => pushLog("insert_blank")}
        />
      </If>

      <If when={mode === "stage"}>
        <Text testID="w2a-ext-toggle-edit" onPress={() => controlledEdit.set(!controlledEdit())}>ext-edit</Text>
        <SlideCanvasStage
          client={client}
          snapshot={SNAPSHOT}
          preview={PREVIEW}
          currentIndex={1}
          active={true}
          exporting={false}
          editMode={controlledEdit()}
          onEditModeChange={(next) => controlledEdit.set(next)}
          onBack={() => pushLog("back")}
          onStepSlide={(d) => pushLog(`step:${d}`)}
          onExportPptx={() => pushLog("export")}
          onOpenPptx={() => pushLog("open")}
        />
      </If>

      <If when={mode === "stage-race"}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text testID="w2a-goto-slide2" onPress={() => stageSlideIdx.set(2)}>slide2</Text>
          <Text testID="w2a-resolve-patch" onPress={() => resolveSlowPatch?.()}>resolve</Text>
        </View>
        <SlideCanvasStage
          client={client}
          snapshot={SNAPSHOT}
          preview={{ ...PREVIEW, index: stageSlideIdx(), svgContent: `<svg><text id="el_t01">Slide ${stageSlideIdx()}</text></svg>` }}
          currentIndex={stageSlideIdx()}
          active={true}
          exporting={false}
          editMode={true}
          onPatchElements={async () => {
            await new Promise<void>((r) => { resolveSlowPatch = r; });
            return {
              deckId: "deck-w2a",
              headRevId: "r0002",
              slideIndex: 1,
              svgContent: "<svg><text>STALE_SLIDE_1</text></svg>",
              revision: { revId: "r0002", parentRevId: "r0001", actor: "user", source: "canvas_edit", summary: "s", touchedSlides: ["slide_01"], createdAt: 1 },
            };
          }}
          onSlideMutated={(svg) => pushLog(`mutated:${svg ?? "none"}`)}
          onBack={() => undefined}
          onStepSlide={() => undefined}
          onExportPptx={() => undefined}
          onOpenPptx={() => undefined}
        />
      </If>

      <If when={mode === "stage-self-patch"}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text testID="w2a-echo-ext-rev" onPress={() => stagePreview.set({ ...stagePreview(), revision: stagePreview().revision + 6 })}>echo-rev</Text>
          <Text testID="w2a-bump-ext-rev" onPress={() => stagePreview.set({ ...stagePreview(), svgContent: `<svg><text id="el_t01">External ${stagePreview().revision + 1}</text></svg>`, revision: stagePreview().revision + 1 })}>ext-rev</Text>
        </View>
        <SlideCanvasStage
          client={client}
          snapshot={SNAPSHOT}
          preview={stagePreview()}
          currentIndex={1}
          active={true}
          exporting={false}
          editMode={true}
          initialSelected={selected()}
          onPatchElements={async (input) => {
            const nextSvg = `<svg><text id="el_t01">Patched ${stagePreview().revision + 1}</text></svg>`;
            stagePreview.set({ ...stagePreview(), svgContent: nextSvg, revision: stagePreview().revision + 1 });
            pushLog(`patched:${JSON.stringify(input.ops)}`);
            return {
              deckId: "deck-w2a",
              headRevId: `r000${stagePreview().revision}`,
              slideIndex: 1,
              svgContent: nextSvg,
              revision: { revId: `r000${stagePreview().revision}`, parentRevId: "r0001", actor: "user", source: "canvas_edit", summary: input.summary ?? "edit", touchedSlides: ["slide_01"], createdAt: 1 },
            };
          }}
          onBack={() => undefined}
          onStepSlide={() => undefined}
          onExportPptx={() => undefined}
          onOpenPptx={() => undefined}
        />
      </If>

      <If when={mode === "notice"}>
        <SlideNoticeBanner
          notice={{
            tone: "warn",
            title: "已导出 deck.pptx",
            detail: "原生对象：1 表格 · 1 图表 · 1 公式",
            warnings: ["Warning: fallback font Arial", "Warning: clipped subtitle"],
            canOpenPptx: true,
          }}
          onOpenPptx={(reveal) => pushLog(`open:${reveal ? "reveal" : "file"}`)}
          onDismiss={() => pushLog("dismiss")}
        />
      </If>
    </View>
  );
}

mount(SlideWave2AHarness);
