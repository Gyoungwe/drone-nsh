import { Canvas, View } from "nsh";
import { palette } from "../theme";

export interface MeadowLineProps {
  /** Canvas height in points (default 64). */
  height?: number;
  /** Overall botanical subtlety opacity (spec default: 0.55). */
  opacity?: number;
  testID?: string;
}

/**
 * Quiet static 1px rolling meadow horizon with restrained botanical grass blades.
 * Rendered natively on `<Canvas>` using semantic theme tokens; zero animation noise.
 */
export function MeadowLine(props: MeadowLineProps) {
  const height = props.height ?? 64;
  const opacity = props.opacity ?? 0.55;

  return (
    <View
      testID={props.testID}
      style={{
        width: "100%",
        height,
        opacity,
        pointerEvents: "none",
      }}
    >
      <Canvas
        style={{ width: "100%", height }}
        draw={(cx, size) => {
          const p = palette();
          const w = size.width;
          const h = size.height;
          if (w <= 0 || h <= 0) return;

          cx.clearRect(0, 0, w, h);

          const horizonY = (x: number): number => {
            const t = x / Math.max(1, w);
            return (
              h * 0.72 +
              Math.sin(t * Math.PI * 2.1 + 0.4) * (h * 0.075) +
              Math.sin(t * Math.PI * 5.2 + 1.3) * (h * 0.025)
            );
          };

          // 1px rolling horizon curve
          cx.beginPath();
          cx.lineWidth = 1;
          cx.strokeStyle = p.meadow.line;
          const steps = Math.max(32, Math.min(120, Math.floor(w / 6)));
          for (let i = 0; i <= steps; i++) {
            const x = (w * i) / steps;
            const y = horizonY(x);
            if (i === 0) cx.moveTo(x, y);
            else cx.lineTo(x, y);
          }
          cx.stroke();

          // Sparse deterministic botanical grass blades (1px hairline)
          cx.strokeStyle = p.meadow.grass;
          cx.lineWidth = 1;
          const bladeCount = Math.max(24, Math.min(84, Math.floor(w / 10)));
          for (let i = 1; i < bladeCount; i++) {
            const frac = i / bladeCount;
            const x = frac * w;
            const baseY = horizonY(x);
            // Deterministic pseudo-random height & lean
            const seed = Math.sin(i * 12.9898) * 43758.5453;
            const rand = seed - Math.floor(seed);
            const bladeH = 4 + rand * 11;
            const lean = (rand - 0.5) * 5;
            cx.beginPath();
            cx.moveTo(x, baseY);
            cx.quadraticCurveTo(x + lean * 0.4, baseY - bladeH * 0.55, x + lean, baseY - bladeH);
            cx.stroke();
          }

          // Three quiet botanical accents (dandelion / twig / reed silhouettes)
          cx.strokeStyle = p.meadow.silhouette;
          cx.lineWidth = 1;
          const accents = [0.18, 0.52, 0.84];
          for (const ratio of accents) {
            const ax = w * ratio;
            const ay = horizonY(ax);
            const stemH = Math.min(20, h * 0.34);
            cx.beginPath();
            cx.moveTo(ax, ay);
            cx.quadraticCurveTo(ax + 2, ay - stemH * 0.5, ax + 1, ay - stemH);
            cx.stroke();
            cx.beginPath();
            cx.arc(ax + 1, ay - stemH - 2, 2.5, 0, Math.PI * 2);
            cx.stroke();
          }
        }}
      />
    </View>
  );
}
