import { mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver, type LiteratureRecord } from "../../client";
import { applyDroneTheme, palette } from "../../theme";
import { LiteratureScreen } from "./LiteratureScreen";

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
