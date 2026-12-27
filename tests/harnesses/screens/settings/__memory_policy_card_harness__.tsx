import { mount, signal, Text, View } from "nsh";
import { applyDroneTheme, palette } from "../../../../src/theme";
import {
  MemoryPolicyCard,
  type MemoryPolicyMode,
} from "../../../../src/screens/settings/MemoryPolicyCard";

export default function MemoryPolicyCardHarness() {
  applyDroneTheme();
  const mode = signal<MemoryPolicyMode>("auto_reversible");
  const error = signal<string | null>(null);
  const log = signal<string[]>([]);

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 20, gap: 12 }}>
      <MemoryPolicyCard
        mode={mode()}
        error={error()}
        onChangeMode={(next) => {
          mode.set(next);
          log.update((prev) => [...prev, `mode:${next}`]);
        }}
      />
      <Text testID="policy-harness-mode">{`current:${mode()}`}</Text>
      <Text testID="policy-harness-log">{log().join("|")}</Text>
    </View>
  );
}

mount(() => <MemoryPolicyCardHarness />);
