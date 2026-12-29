import { Canvas, View, type ViewStyle } from "nsh";
import { motionTransition } from "../motion";
import { palette, SPACE, type SemanticPalette } from "../theme";

export type DotMatrixHighlightMode = "peak" | "last" | "both";

export interface DotMatrixSparklineProps {
  /** Ordered time-series or bucket values (non-finite / negative values clamp safely to 0). */
  readonly values: readonly number[];
  /** Number of vertical dot rows per column (defaults to `5`). */
  readonly rows?: number;
  /** Optional explicit 0-based column index to highlight with `palette().accent`. */
  readonly highlightIndex?: number;
  /** Automatic highlight rule when `highlightIndex` is omitted (`"peak"` | `"last"` | `"both"`). */
  readonly highlightMode?: DotMatrixHighlightMode;
  /** Dot diameter in points (defaults to `SPACE.xs = 4`). */
  readonly dotSize?: number;
  /** Gap between adjacent dots in points (defaults to `SPACE.xxs = 2`). */
  readonly gap?: number;
  /** Optional explicit width in points; defaults to filling container width. */
  readonly width?: number;
  /** Optional explicit height in points; defaults to `rows * dotSize + (rows - 1) * gap`. */
  readonly height?: number;
  readonly ariaLabel?: string;
  readonly testID?: string;
  readonly style?: ViewStyle;
}

export interface DotMatrixColumn {
  readonly index: number;
  readonly value: number;
  readonly litDots: number;
  readonly highlighted: boolean;
}

export interface DotMatrixModel {
  readonly rows: number;
  readonly maxValue: number;
  readonly columns: readonly DotMatrixColumn[];
  readonly highlightedIndices: readonly number[];
}

export interface DotMatrixColors {
  readonly empty: string;
  readonly active: string;
  readonly highlight: string;
}

export interface DotMatrixGeometry {
  readonly radius: number;
  readonly rowStep: number;
  readonly colStep: number;
  readonly startX: number;
  readonly bottomBaseY: number;
}

const DEFAULT_ROWS = 5;
const MIN_ROWS = 1;
const MAX_ROWS = 10;

function sanitizeRows(rows: number | undefined): number {
  if (typeof rows !== "number" || !Number.isFinite(rows)) return DEFAULT_ROWS;
  return Math.max(MIN_ROWS, Math.min(MAX_ROWS, Math.floor(rows)));
}

function sanitizeValue(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/**
 * Resolve theme-aware dot colors (adapts cleanly to Warm Alabaster, Soft Light Glass, and dark overrides):
 * neutral muted gray for active dots, subtle track for empty dots, and brand `accent` ONLY on the highlighted column.
 */
export function resolveDotMatrixColors(p: SemanticPalette = palette()): DotMatrixColors {
  return {
    empty: p.border,
    active: p.inkSubtle,
    highlight: p.accent,
  };
}

/**
 * Pure data normalization for `<DotMatrixSparkline>`:
 * handles empty, all-zero, negative, and NaN/Infinity inputs deterministically.
 */
export function computeDotMatrix(
  values: readonly number[],
  options?: {
    readonly rows?: number;
    readonly highlightIndex?: number;
    readonly highlightMode?: DotMatrixHighlightMode;
  },
): DotMatrixModel {
  const rows = sanitizeRows(options?.rows);
  const safeValues = Array.isArray(values) ? values.map(sanitizeValue) : [];
  let maxValue = 0;
  let peakIndex = -1;
  for (let i = 0; i < safeValues.length; i++) {
    const v = safeValues[i]!;
    if (v > 0 && v >= maxValue) {
      maxValue = v;
      peakIndex = i;
    }
  }

  const highlightSet = new Set<number>();
  const explicit = options?.highlightIndex;
  if (explicit !== undefined) {
    if (typeof explicit === "number" && Number.isInteger(explicit) && explicit >= 0 && explicit < safeValues.length) {
      highlightSet.add(explicit);
    }
  } else if (safeValues.length > 0) {
    const mode: DotMatrixHighlightMode = options?.highlightMode ?? "peak";
    if ((mode === "peak" || mode === "both") && peakIndex >= 0) {
      highlightSet.add(peakIndex);
    }
    if (mode === "last" || mode === "both") {
      highlightSet.add(safeValues.length - 1);
    }
  }

  const columns: DotMatrixColumn[] = safeValues.map((value, index) => {
    const litDots =
      maxValue > 0 && value > 0
        ? Math.max(1, Math.min(rows, Math.round((value / maxValue) * rows)))
        : 0;
    return {
      index,
      value,
      litDots,
      highlighted: highlightSet.has(index),
    };
  });

  const highlightedIndices = [...highlightSet].sort((a, b) => a - b);
  return { rows, maxValue, columns, highlightedIndices };
}

/**
 * Pure canvas layout geometry for `<DotMatrixSparkline>`:
 * guards against non-finite / zero dimensions and tiny viewports so dots never
 * produce NaN coordinates, negative radii, or clip outside `[0, width] x [0, height]`.
 */
export function computeDotMatrixGeometry(
  model: DotMatrixModel,
  width: number,
  height: number,
  dotSize: number = SPACE.xs,
  gap: number = SPACE.xxs,
): DotMatrixGeometry | null {
  const cols = model.columns.length;
  if (
    cols === 0 ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  const safeDot = typeof dotSize === "number" && Number.isFinite(dotSize) && dotSize >= 2 ? dotSize : SPACE.xs;
  const safeGap = typeof gap === "number" && Number.isFinite(gap) && gap >= 0 ? gap : SPACE.xxs;
  const effectiveDot = Math.min(safeDot, width, height);
  const radius = effectiveDot / 2;
  if (!Number.isFinite(radius) || radius <= 0) return null;

  const rowStep =
    model.rows > 1
      ? Math.max(0, Math.min(effectiveDot + safeGap, (height - effectiveDot) / (model.rows - 1)))
      : 0;
  const gridHeight = effectiveDot + rowStep * Math.max(0, model.rows - 1);
  const bottomBaseY = height - Math.max(0, (height - gridHeight) / 2) - radius;

  const naturalStep = effectiveDot + safeGap;
  const maxStep = cols > 1 ? (width - effectiveDot) / (cols - 1) : 0;
  const colStep = cols > 1 ? Math.max(0, Math.min(naturalStep * 2, maxStep)) : 0;
  const totalWidth = effectiveDot + colStep * Math.max(0, cols - 1);
  const startX = Math.max(0, (width - totalWidth) / 2) + radius;

  return { radius, rowStep, colStep, startX, bottomBaseY };
}

/**
 * Low-noise dot-matrix micro-histogram for subtracted KPI cards (`DESIGN.md` §6.5).
 *
 * Renders neutral muted dots on a subtle track via native `<Canvas>`, lighting brand
 * `palette().accent` strictly on the peak or today column. Zero animation loops;
 * respects `reduceMotion` via `motionTransition`.
 */
export function DotMatrixSparkline(props: DotMatrixSparklineProps) {
  const rows = () => sanitizeRows(props.rows);
  const dotSize = () => (typeof props.dotSize === "number" && Number.isFinite(props.dotSize) && props.dotSize >= 2 ? props.dotSize : SPACE.xs);
  const gap = () => (typeof props.gap === "number" && Number.isFinite(props.gap) && props.gap >= 0 ? props.gap : SPACE.xxs);
  const resolvedWidth = (): number | "100%" => {
    if (typeof props.width === "number" && Number.isFinite(props.width) && props.width >= 0) {
      return props.width;
    }
    return "100%";
  };
  const resolvedHeight = () => {
    if (typeof props.height === "number" && Number.isFinite(props.height) && props.height > 0) {
      return props.height;
    }
    const r = rows();
    return r * dotSize() + Math.max(0, r - 1) * gap();
  };

  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.ariaLabel}
      style={{
        width: resolvedWidth(),
        height: resolvedHeight(),
        ...motionTransition("opacity", "micro"),
        ...props.style,
      }}
    >
      <Canvas
        style={{ width: resolvedWidth(), height: resolvedHeight() }}
        draw={(cx, size) => {
          const w = size.width;
          const h = size.height;
          if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
          cx.clearRect(0, 0, w, h);

          const model = computeDotMatrix(props.values, {
            rows: props.rows,
            highlightIndex: props.highlightIndex,
            highlightMode: props.highlightMode,
          });
          const geom = computeDotMatrixGeometry(model, w, h, dotSize(), gap());
          if (!geom) return;

          const colors = resolveDotMatrixColors(palette());
          for (let c = 0; c < model.columns.length; c++) {
            const col = model.columns[c]!;
            const cxPos = geom.startX + c * geom.colStep;
            for (let r = 0; r < model.rows; r++) {
              const isLit = r < col.litDots;
              const cyPos = geom.bottomBaseY - r * geom.rowStep;
              cx.beginPath();
              cx.arc(cxPos, cyPos, geom.radius, 0, Math.PI * 2);
              cx.fillStyle = isLit ? (col.highlighted ? colors.highlight : colors.active) : colors.empty;
              cx.fill();
            }
          }
        }}
      />
    </View>
  );
}
