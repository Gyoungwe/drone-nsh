import { mount, Text, View } from "nsh";
import { Button, type DockAreaLayout } from "nsh/base";
import { applyDroneTheme, palette } from "../../../../src/theme";
import {
  activeSessionMergeTarget,
  activeSessionSplitEdge,
  setHoveredSessionMergeTarget,
  setHoveredSessionSplitEdge,
  startSessionSplitDrag,
} from "../../../../src/screens/shell/session-split-drag";
import { SessionEdgeDropOverlay } from "../../../../src/screens/shell/WorkbenchDockParts";

applyDroneTheme();

const LAYOUT: DockAreaLayout = {
  center: {
    type: "split",
    axis: "horizontal",
    children: [
      { type: "tabs", panels: ["stage"], activeIndex: 0 },
      { type: "tabs", panels: ["session:b"], activeIndex: 0 },
    ],
  },
};

function MergePreviewHarness() {
  const press = (id: string, label: string, run: () => void) => (
    <Button testID={id} onPress={run} style={{ padding: 4 }}>
      <Text style={{ color: palette().ink }}>{label}</Text>
    </Button>
  );
  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {press("h-start", "start", () => startSessionSplitDrag({ sessionId: "c", title: "C" }))}
        {press("h-merge", "merge", () => setHoveredSessionMergeTarget("session:b"))}
        {press("h-edge", "edge", () => setHoveredSessionSplitEdge("right"))}
        <Text testID="h-state" style={{ color: palette().ink }}>{`edge:${activeSessionSplitEdge() ?? "-"} merge:${activeSessionMergeTarget() ?? "-"}`}</Text>
      </View>
      <View style={{ flex: 1, position: "relative" }}>
        <SessionEdgeDropOverlay locked={false} isZh={true} layout={LAYOUT} onDropSession={() => {}} onMergeSession={() => {}} />
      </View>
    </View>
  );
}

mount(MergePreviewHarness);
export default MergePreviewHarness;
