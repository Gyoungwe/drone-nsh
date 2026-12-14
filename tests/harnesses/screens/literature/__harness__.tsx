import { createMockFixtureDriver } from "../../../mocks";
import { mount, signal, Text, View } from "nsh";
import { type LiteratureRecord } from "../../../../src/client";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { LiteratureScreen } from "../../../../src/screens/literature/LiteratureScreen";

applyDroneTheme();

function LiteratureHarness() {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const lastAskedPaper = signal<string | null>(null);

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={lastAskedPaper() !== null}>
        <Text testID="harness-asked-paper">{`ask:${lastAskedPaper()}`}</Text>
      </If>
      <LiteratureScreen
        client={client}
        onAskDroneAboutPaper={(paper: LiteratureRecord) => lastAskedPaper.set(paper.id)}
      />
    </View>
  );
}

mount(LiteratureHarness);
export default LiteratureHarness;
