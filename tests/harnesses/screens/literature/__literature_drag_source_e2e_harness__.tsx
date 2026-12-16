import { host, mount, signal, Text, View } from "nsh";
import type { DroneClient, LiteratureRecord, ModelInfo } from "../../../../src/client";
import type { MentionReference } from "../../../../src/app/use-global-asset-index";
import { setLanguage } from "../../../../src/i18n";
import { applyDroneTheme } from "../../../../src/theme";
import { ConversationComposer, type AttachmentChipItem } from "../../../../src/screens/conversation/ConversationComposer";
import { LiteratureBookshelf } from "../../../../src/screens/literature/LiteratureBookshelf";
import { LiteratureReaderView } from "../../../../src/screens/literature/LiteratureReaderView";
import { LiteratureTable } from "../../../../src/screens/literature/LiteratureTable";

const PAPERS: readonly LiteratureRecord[] = [
  {
    id: "lit-haplo-2024",
    title: "<i>Haplodiploidy</i> accelerates mitogenome evolution in insects",
    authors: "Li Y., Zhang Q.",
    journal: "Molecular Biology and Evolution",
    year: 2024,
    doi: "10.1093/molbev/msae001",
    verification: "verified",
    abstractZh: "单倍二倍体加速昆虫线粒体基因组进化。",
    abstractEn: "Haplodiploidy accelerates mitogenome evolution in insects.",
    previewKind: "pdf",
    previewPath: "/Users/researcher/papers/haplodiploidy.pdf",
    category: "进化基因组学",
  },
  {
    id: "lit-mcmc-2023",
    title: "Dating microbial evolution with MCMCtree",
    authors: "dos Reis M., Yang Z.",
    journal: "Nature Protocols",
    year: 2023,
    doi: "10.1038/s41596-023-0001",
    verification: "verified",
    abstractZh: "使用 MCMCtree 估算微生物进化时间。",
    abstractEn: "Protocol for Bayesian divergence time estimation.",
    previewKind: "pdf",
    previewPath: "/Users/researcher/papers/mcmctree.pdf",
    category: "分子钟",
  },
];

const MODELS: readonly ModelInfo[] = [
  { id: "claude-sonnet-4", label: "Claude Sonnet 4", provider: "anthropic", enabled: true, supportsVision: true, contextWindow: 200_000 },
];

const MOCK_CLIENT = {
  settings: {
    listModels: async () => [...MODELS],
    listProviders: async () => [],
    get: async () => null,
    patch: async () => ({}),
  },
  literature: {
    outline: async () => [],
    listAnnotations: async () => [],
    translateSelection: async (text: string) => ({ translatedText: text, translated: text, terms: [], model: "mock" }),
  },
} as unknown as DroneClient;

export default function App() {
  applyDroneTheme();
  setLanguage("zh");
  const mode = (host.params as { mode?: string } | undefined)?.mode ?? "bookshelf";
  const selectedId = signal<string | null>(PAPERS[0]!.id);
  const activePaper = signal<LiteratureRecord>(PAPERS[0]!);
  const draft = signal("");
  const mentions = signal<readonly MentionReference[]>([]);
  const attachments = signal<readonly AttachmentChipItem[]>([]);
  const clickLog = signal<string[]>([]);

  const addMention = (ref: MentionReference) => {
    if (!mentions().some((m) => m.id === ref.id)) {
      mentions.set([...mentions(), ref]);
    }
  };

  return (
    <View style={{ flex: 1, flexDirection: "row", padding: 14, gap: 14 }}>
      {/* Left pane: real literature drag source */}
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <If when={mode === "bookshelf"}>
          <LiteratureBookshelf
            records={PAPERS}
            selectedId={selectedId()}
            checkedIds={new Set()}
            stageWidth={520}
            onSelect={(rec) => {
              selectedId.set(rec.id);
              clickLog.set([...clickLog(), `select:${rec.id}`]);
            }}
            onToggleCheck={() => {}}
            onOpenPreview={() => {}}
            onOpenAsk={() => {}}
          />
        </If>

        <If when={mode === "table"}>
          <LiteratureTable
            records={PAPERS}
            selectedId={selectedId()}
            yearSort="desc"
            compact={true}
            onSelect={(rec) => {
              selectedId.set(rec.id);
              clickLog.set([...clickLog(), `select:${rec.id}`]);
            }}
            onYearSortChange={() => {}}
          />
        </If>

        <If when={mode === "reader"}>
          <LiteratureReaderView
            client={MOCK_CLIENT}
            paper={activePaper()}
            records={PAPERS}
            stageWidth={540}
            pdfPage={{ number: 1, pages: 5, html: "<html><body><p>Sample PDF page</p></body></html>", text: "Sample PDF page" }}
            qaHistory={[]}
            onAppendQaTurn={() => {}}
            onSelectPaper={(rec) => activePaper.set(rec)}
            onClose={() => {}}
          />
        </If>
      </View>

      {/* Right pane: real ConversationComposer drop target */}
      <View style={{ width: 380, justifyContent: "space-between", gap: 10 }}>
        <View style={{ gap: 4 }}>
          <Text testID="e2e-mention-count">{`mentions:${mentions().length}`}</Text>
          <Text testID="e2e-click-log">{`clicks:${clickLog().join(",")}`}</Text>
          <Text testID="e2e-att-count">{`attachments:${attachments().length}`}</Text>
        </View>

        <ConversationComposer
          draft={draft()}
          onDraftChange={(v) => draft.set(v)}
          running={false}
          queueCount={0}
          mentions={mentions()}
          onAddMention={addMention}
          onRemoveMention={(id) => mentions.set(mentions().filter((m) => m.id !== id))}
          attachments={attachments()}
          onDropFiles={(uris) => {
            const next = [...attachments()];
            for (const uri of uris) {
              const path = uri.replace(/^file:\/\//, "");
              next.push({ id: `att-${next.length + 1}`, name: path.split("/").pop() || path, path, kind: "file" });
            }
            attachments.set(next);
          }}
          onRemoveAttachment={(id) => attachments.set(attachments().filter((a) => a.id !== id))}
          onSend={() => {}}
          onAbort={() => {}}
          models={MODELS}
          selectedModelId="anthropic/claude-sonnet-4"
        />
      </View>
    </View>
  );
}

mount(App);
