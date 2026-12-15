import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { KeepAliveSlot } from "../../../src/app/KeepAliveSlot";
import { LiteratureScreen } from "../../../src/screens/literature";
import { createMockFixtureDriver } from "../../mocks";

function StatefulChild(props: { testID: string; label: string }) {
  const count = signal(0);
  return (
    <View testID={props.testID}>
      <Text testID={`${props.testID}-label`}>{`${props.label}:${count()}`}</Text>
      <Button testID={`${props.testID}-inc`} onPress={() => count.update((n) => n + 1)}>
        +1
      </Button>
    </View>
  );
}

function KeepAliveHarness() {
  const tab = signal<"alpha" | "beta" | "lit">("alpha");
  const client = createMockFixtureDriver();

  return (
    <View style={{ flex: 1, width: "100%", height: "100%" }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button testID="tab-alpha" onPress={() => tab.set("alpha")}>Alpha</Button>
        <Button testID="tab-beta" onPress={() => tab.set("beta")}>Beta</Button>
        <Button testID="tab-lit" onPress={() => tab.set("lit")}>Lit</Button>
      </View>

      <KeepAliveSlot testID="slot-alpha" active={tab() === "alpha"}>
        <StatefulChild testID="child-alpha" label="A" />
      </KeepAliveSlot>

      <KeepAliveSlot testID="slot-beta" active={tab() === "beta"}>
        <StatefulChild testID="child-beta" label="B" />
      </KeepAliveSlot>

      <KeepAliveSlot testID="slot-lit" active={tab() === "lit"}>
        <LiteratureScreen testID="screen-lit" active={tab() === "lit"} client={client} />
      </KeepAliveSlot>
    </View>
  );
}

mount(KeepAliveHarness);
