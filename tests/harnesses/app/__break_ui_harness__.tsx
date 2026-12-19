import { host, mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { DroneApp } from "../../../DroneApp";
import { palette } from "../../../src/theme";
import { createMockFixtureDriver, type BreakUiDatasetMode } from "../../mocks";

const SEGMENTS: ReadonlyArray<readonly [BreakUiDatasetMode, string]> = [
  ["demo", "Demo data"],
  ["worst", "Worst case"],
  ["empty", "Empty"],
  ["one", "One"],
  ["huge", "1,000 rows"],
];

function BreakUiHarness() {
  const params = (host.params ?? {}) as { mode?: BreakUiDatasetMode };
  const mode = signal<BreakUiDatasetMode>(params.mode ?? "worst");

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", position: "relative" }}>
      <Each of={[mode()]} key={(m) => m}>
        {(current) =>
          DroneApp({
            kind: "custom",
            client: createMockFixtureDriver({ streamChunkDelayMs: 10, datasetMode: current() }),
            clientFactory: () => createMockFixtureDriver({ streamChunkDelayMs: 10, datasetMode: current() }),
          })
        }
      </Each>
      <View
        testID="break-ui-dev-toggle"
        style={{
          position: "absolute",
          bottom: 34,
          left: 0,
          right: 0,
          alignItems: "center",
          pointerEvents: "box-none",
          zIndex: 99,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 2,
            padding: 3,
            borderRadius: 999,
            backgroundColor: palette().surfaceSubtle,
            borderWidth: 1,
            borderColor: palette().border,
          }}
        >
          <Each of={SEGMENTS} key={(s) => s[0]}>
            {(seg) => {
              const active = () => mode() === seg()[0];
              return (
                <Button
                  testID={`break-ui-seg-${seg()[0]}`}
                  selected={active()}
                  onPress={() => mode.set(seg()[0])}
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 4,
                    borderRadius: 999,
                    backgroundColor: active() ? palette().surface : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "600",
                      color: active() ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {seg()[1]}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </View>
    </View>
  );
}

mount(BreakUiHarness);
