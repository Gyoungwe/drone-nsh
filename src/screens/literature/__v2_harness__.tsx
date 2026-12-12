import { mount, View } from "nsh";
import { createMockFixtureDriver } from "../../client";
import { applyDroneTheme, palette } from "../../theme";
import { LiteratureScreen } from "./LiteratureScreen";

applyDroneTheme();

function LiteratureV2Harness() {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <LiteratureScreen client={client} />
    </View>
  );
}

mount(LiteratureV2Harness);
export default LiteratureV2Harness;
