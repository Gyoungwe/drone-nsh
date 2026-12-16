import { host, mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { setLanguage } from "../../../../src/i18n";
import { applyDroneTheme } from "../../../../src/theme";
import { formatMentionsForPrompt, type MentionReference } from "../../../../src/app/use-global-asset-index";
import type { ModelInfo } from "../../../../src/client";
import {
  endLiteratureDrag,
  literatureDragSourceProps,
  startLiteratureDrag,
  type LiteratureDragPayload,
} from "../../../../src/lib/literature-drag";
import { ConversationComposer, type AttachmentChipItem } from "../../../../src/screens/conversation/ConversationComposer";
import { ResearchComposer } from "../../../../src/screens/home/ResearchComposer";

const PAPER_A: LiteratureDragPayload = {
  id: "lit-alpha-2025",
  title: "Single-Cell Spatial Atlas of Lung Repair",
  authors: "Chen et al.",
  year: 2025,
  doi: "10.1038/s41586-025-001",
  pdfPath: "/Users/researcher/papers/lung-repair.pdf",
};

const PAPER_B: LiteratureDragPayload = {
  id: "lit-beta-2024",
  title: "Metavirome Dynamics in Extreme Environments",
  authors: "Wang et al.",
  year: 2024,
  doi: "10.1126/science.2024.002",
};

const MODELS: readonly ModelInfo[] = [
  { id: "claude-sonnet-4", label: "Claude Sonnet 4", provider: "anthropic", enabled: true, supportsVision: true, contextWindow: 200_000 },
];

export default function App() {
  applyDroneTheme();
  setLanguage("zh");
  const mode = (host.params as { mode?: string } | undefined)?.mode ?? "conversation";
  const draft = signal("");
  const mentions = signal<readonly MentionReference[]>([]);
  const attachments = signal<readonly AttachmentChipItem[]>([]);
  const droppedFilesLog = signal<string[]>([]);
  const submittedLog = signal<string[]>([]);

  const addMention = (ref: MentionReference) => {
    if (!mentions().some((m) => m.id === ref.id)) {
      mentions.set([...mentions(), ref]);
    }
  };

  const handleDropFiles = (uris: readonly string[]) => {
    droppedFilesLog.set([...droppedFilesLog(), ...uris]);
    const next = [...attachments()];
    for (const uri of uris) {
      const path = uri.replace(/^file:\/\//, "");
      if (!next.some((a) => a.path === path)) {
        next.push({
          id: `att-${next.length + 1}`,
          name: path.split("/").pop() || path,
          path,
          kind: "file",
        });
      }
    }
    attachments.set(next);
  };

  return (
    <View style={{ flex: 1, padding: 20, gap: 16 }}>
      <View testID="outside-zone" style={{ height: 40, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Button testID="btn-start-drag-a" onPress={() => startLiteratureDrag(PAPER_A)}>
          <Text>Start Drag A</Text>
        </Button>
        <Button testID="btn-start-drag-b" onPress={() => startLiteratureDrag(PAPER_B)}>
          <Text>Start Drag B</Text>
        </Button>
        <Button testID="btn-end-drag" onPress={() => endLiteratureDrag()}>
          <Text>End Drag</Text>
        </Button>
      </View>

      <View style={{ flexDirection: "row", gap: 10 }}>
        <View
          testID="lit-card-a"
          {...literatureDragSourceProps(PAPER_A)}
          style={{ flex: 1, height: 48, padding: 10, borderWidth: 1, justifyContent: "center" }}
        >
          <Text>{PAPER_A.title}</Text>
        </View>
        <View
          testID="lit-card-b"
          {...literatureDragSourceProps(PAPER_B)}
          style={{ flex: 1, height: 48, padding: 10, borderWidth: 1, justifyContent: "center" }}
        >
          <Text>{PAPER_B.title}</Text>
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <Text testID="mention-count">{`mentions:${mentions().length}`}</Text>
        <Text testID="attachment-count">{`attachments:${attachments().length}`}</Text>
        <Text testID="dropped-files">{`droppedFiles:${droppedFilesLog().join(",")}`}</Text>
        <Text testID="submitted-text">{`submitted:${submittedLog().join("|")}`}</Text>
      </View>

      {mode === "home" ? (
        <ResearchComposer
          selectedBot="bee"
          onSelectBot={() => {}}
          models={MODELS}
          selectedModelId="anthropic/claude-sonnet-4"
          onSelectModel={() => {}}
          onSubmitPrompt={(payload) => {
            submittedLog.set([...submittedLog(), payload.text]);
          }}
        />
      ) : (
        <ConversationComposer
          draft={draft()}
          onDraftChange={(v) => draft.set(v)}
          running={false}
          queueCount={0}
          mentions={mentions()}
          onAddMention={addMention}
          onRemoveMention={(id) => mentions.set(mentions().filter((m) => m.id !== id))}
          attachments={attachments()}
          onDropFiles={handleDropFiles}
          onRemoveAttachment={(id) => attachments.set(attachments().filter((a) => a.id !== id))}
          onSend={() => {
            submittedLog.set([...submittedLog(), formatMentionsForPrompt(mentions(), draft())]);
            draft.set("");
            mentions.set([]);
          }}
          onAbort={() => {}}
          models={MODELS}
          selectedModelId="anthropic/claude-sonnet-4"
        />
      )}
    </View>
  );
}

mount(App);
