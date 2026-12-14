import { createMockFixtureDriver } from "../../../mocks";
import { host, mount, View } from "nsh";

import { applyDroneTheme, palette } from "../../../../src/theme";
import { LiteratureScreen } from "../../../../src/screens/literature/LiteratureScreen";

applyDroneTheme();

function LiteratureV2Harness() {
  const params = (host.params ?? {}) as { failFirstPreviewCode?: string };
  const baseClient = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  let failedOnce = false;

  const client = params.failFirstPreviewCode
    ? {
        ...baseClient,
        literature: {
          ...baseClient.literature,
          async previewPage(id: string, page: number) {
            if (!failedOnce) {
              failedOnce = true;
              throw Object.assign(new Error("Simulated PDF parse error"), {
                code: params.failFirstPreviewCode,
              });
            }
            return baseClient.literature.previewPage!(id, page);
          },
        },
      }
    : baseClient;

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <LiteratureScreen client={client} />
    </View>
  );
}

mount(LiteratureV2Harness);
export default LiteratureV2Harness;
