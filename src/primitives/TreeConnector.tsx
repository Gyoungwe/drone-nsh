import { Canvas, View } from "nsh";
import { palette } from "../theme";

export const TREE_PITCH = 34;
export const TREE_INDENT = 18;

/** Parent indices for a pre-order list. The section heading is the implicit root. */
export function treeBranches(depths: readonly number[]) {
  const stack: number[] = [];
  return depths.map((rawDepth, index) => {
    const depth = Number.isFinite(rawDepth) ? Math.max(0, Math.floor(rawDepth)) : 0;
    const parent = stack[depth - 1] ?? -1;
    stack.length = depth;
    stack.push(index);
    return { parent, depth, index };
  });
}

function maxDepth(depths: readonly number[]): number {
  let max = 0;
  for (const d of depths) if (Number.isFinite(d) && d > max) max = Math.floor(d);
  return max;
}

interface TreeConnectorProps {
  depths: readonly number[];
  active: number;
  hover: number;
  /** Row pitch in points (defaults to `TREE_PITCH = 34`). */
  pitch?: number;
  testID?: string;
}

/** Paint behind the entire list, with one continuous highlight from parent to child. */
export function TreeConnector(props: TreeConnectorProps) {
  const pitch = () => (typeof props.pitch === "number" && Number.isFinite(props.pitch) && props.pitch > 0 ? props.pitch : TREE_PITCH);
  const width = () => 26 + TREE_INDENT * maxDepth(props.depths);
  const height = () => props.depths.length * pitch();
  return (
    <View testID={props.testID} style={{ position: "absolute", top: 0, left: 0, width: width(), height: height(), pointerEvents: "none" }}>
      <Canvas style={{ width: width(), height: height() }} draw={(cx, size) => {
        cx.clearRect(0, 0, size.width, size.height);
        const rows = treeBranches(props.depths);
        if (rows.length === 0) return;
        cx.lineCap = "round";
        const step = pitch();
        const p = palette();
        const last = new Map<number, number>();
        for (const row of rows) last.set(row.parent, row.index);
        const branch = (index: number, mode: "base" | "hover" | "active") => {
          const row = rows[index];
          if (!row) return;
          const x = 6 + row.depth * TREE_INDENT;
          const y = (index + 0.5) * step;
          const top = (row.parent + 1) * step + 4;
          const active = mode === "active";
          cx.beginPath();
          cx.strokeStyle = active ? p.accent : mode === "hover" ? p.treePreview : p.treeLine;
          cx.lineWidth = active ? 1.5 : mode === "hover" ? 1.2 : 1;
          if (mode !== "base" || last.get(row.parent) === index) {
            cx.moveTo(x, top);
            cx.lineTo(x, y - 8);
          } else cx.moveTo(x, y - 8);
          cx.quadraticCurveTo(x, y, x + 8, y);
          cx.lineTo(x + (active ? 14 : 16), y);
          cx.stroke();
          if (active) {
            cx.beginPath();
            cx.arc(x + 15, y, 2.2, 0, Math.PI * 2);
            cx.fillStyle = p.accent;
            cx.fill();
          }
        };
        for (const row of rows) branch(row.index, "base");
        if (props.hover !== props.active) branch(props.hover, "hover");
        branch(props.active, "active");
      }} />
    </View>
  );
}
