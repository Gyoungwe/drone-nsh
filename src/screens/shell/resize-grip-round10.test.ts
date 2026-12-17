import { expect, test } from "nsh/test";
import { palette } from "../../theme";
import { resizeHandleGripStyle } from "./workbench-dock-styles";

test("分隔缝静止时不画灰色胶囊手柄，仅悬停/拖拽时显示 2px 强调细线", () => {
  for (const axis of ["horizontal", "vertical"] as const) {
    const idle = resizeHandleGripStyle(axis);
    expect(idle.backgroundColor).toBe("transparent");
    expect(idle.backgroundColor === palette().borderStrong).toBe(false);
    expect(idle.borderRadius).toBe(undefined);
    for (const state of ["hovered", "pressed", "dragging"] as const) {
      expect(resizeHandleGripStyle(axis, state).backgroundColor).toBe(palette().primary);
    }
  }
  const seam = resizeHandleGripStyle("horizontal", "hovered");
  expect(seam.width).toBe(2);
  const row = resizeHandleGripStyle("vertical", "dragging");
  expect(row.height).toBe(2);
});
