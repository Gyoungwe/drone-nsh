import { mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver, type KnowledgeDocument } from "../../client";
import { applyDroneTheme, palette } from "../../theme";
import { KnowledgeScreen } from "./KnowledgeScreen";

applyDroneTheme();

function KnowledgeHarness() {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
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
