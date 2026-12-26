import { host, mount, signal, Text, View } from "nsh";
import type { SlideDeckSnapshot, SlideNativePayloadKind, SlidePagePreviewResult, SlidePageSummary } from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { SlideCanvasStage } from "../../../../src/screens/slides/SlideCanvasStage";
import { SlideElementPropertyBar } from "../../../../src/screens/slides/SlideElementPropertyBar";
import { SlideNativeDataModal } from "../../../../src/screens/slides/SlideNativeDataModal";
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
  const mode = ((host.params as { mode?: string } | undefined)?.mode ?? "stage") as "propbar" | "modal" | "rail" | "stage";
  const log = signal<string[]>([]);
  const pushLog = (entry: string) => log.set([...log(), entry]);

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

      <If when={mode === "stage"}>
        <SlideCanvasStage
          client={client}
          snapshot={SNAPSHOT}
          preview={PREVIEW}
          currentIndex={1}
          active={true}
          exporting={false}
          onBack={() => pushLog("back")}
          onStepSlide={(d) => pushLog(`step:${d}`)}
          onExportPptx={() => pushLog("export")}
          onOpenPptx={() => pushLog("open")}
        />
      </If>
    </View>
  );
}

mount(SlideWave2AHarness);
