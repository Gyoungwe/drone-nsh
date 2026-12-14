import { createMockFixtureDriver } from "../../../mocks";
import { mount, signal, Text, View } from "nsh";
import { type KnowledgeDocument } from "../../../../src/client";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { KnowledgeScreen } from "../../../../src/screens/knowledge/KnowledgeScreen";

applyDroneTheme();

function KnowledgeHarness() {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const tree = client.knowledge.tree;
  client.knowledge.tree = async () => [...await tree(), {
    id: "private", title: "System", kind: "note", path: "Hidden.md", tags: ["drone/system"],
  }];
  const read = client.knowledge.read;
  client.knowledge.read = async path => path !== "Hidden.md" ? read(path) : {
    path, title: "System", tags: ["drone/system"], updatedAt: 0,
    content: "![Chart](https://example.invalid/chart.png)",
  };
  const lastOpenedInChat = signal<string | null>(null);

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={lastOpenedInChat() !== null}>
        <Text testID="harness-opened-chat">{`chat:${lastOpenedInChat()}`}</Text>
      </If>
      <KnowledgeScreen
        client={client}
        onOpenInConversation={(doc: KnowledgeDocument) => lastOpenedInChat.set(doc.path)}
      />
    </View>
  );
}

mount(KnowledgeHarness);
export default KnowledgeHarness;
