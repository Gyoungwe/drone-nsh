import { expect, test } from "nsh/test";
import { dockAreaOutsideDropProps, type DockPanelOutsideDropEvent } from "./dock-outside-drop";

test("dockAreaOutsideDropProps forwards validated onPanelDropOutside events (null screenPoint on Linux)", () => {
  const seen: DockPanelOutsideDropEvent[] = [];
  const props = dockAreaOutsideDropProps((e) => seen.push(e)) as Record<string, unknown>;
  const fire = props.onPanelDropOutside as (raw: unknown) => void;
  fire({ panel: "literature", screenPoint: { x: -1200, y: 300 } });
  fire({ panel: "terminal", screenPoint: null });
  fire({ panel: "knowledge", screenPoint: { x: Number.NaN, y: 1 } });
  fire({ panel: "", screenPoint: null });
  fire(null);
  expect(seen).toEqual([
    { panel: "literature", screenPoint: { x: -1200, y: 300 } },
    { panel: "terminal", screenPoint: null },
    { panel: "knowledge", screenPoint: null },
  ]);
});
