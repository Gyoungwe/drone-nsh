import { Canvas, Text, View } from "nsh";
import { Button } from "nsh/base";
import { IconSwap, motionTransition } from "../../motion";
import { palette, RADIUS, SPACE } from "../../theme";
import { ct } from "./strings";

type Action = "copy" | "fork" | "resend";

function Glyph(props: { icon: Action | "check" }) {
  return (
    <Canvas
      style={{ width: 16, height: 16, pointerEvents: "none" }}
      draw={(cx) => {
        cx.clearRect(0, 0, 16, 16);
        cx.strokeStyle = palette().inkSubtle;
        cx.lineWidth = 1.5;
        cx.beginPath();
        switch (props.icon) {
          case "copy":
            cx.strokeRect(5.5, 5.5, 8, 9);
            cx.moveTo(3.5, 10.5);
            cx.lineTo(1.5, 10.5);
            cx.lineTo(1.5, 1.5);
            cx.lineTo(10, 1.5);
            cx.lineTo(10, 3.5);
            break;
          case "fork":
            for (const [x, y] of [[3.5, 3], [12.5, 3], [8, 13]] as const) {
              cx.moveTo(x + 1.8, y);
              cx.arc(x, y, 1.8, 0, 2 * Math.PI);
            }
            cx.moveTo(3.5, 5);
            cx.lineTo(3.5, 7);
            cx.lineTo(8, 9);
            cx.lineTo(12.5, 7);
            cx.lineTo(12.5, 5);
            cx.moveTo(8, 9);
            cx.lineTo(8, 11);
            break;
          case "resend":
            cx.moveTo(6, 1.5);
            cx.lineTo(2, 5.5);
            cx.lineTo(6, 9.5);
            cx.moveTo(2, 5.5);
            cx.lineTo(9, 5.5);
            cx.quadraticCurveTo(14, 5.5, 14, 10);
            cx.quadraticCurveTo(14, 14, 9, 14);
            cx.lineTo(6, 14);
            break;
          case "check":
            cx.moveTo(1.5, 8);
            cx.lineTo(6, 12.5);
            cx.lineTo(14.5, 3.5);
        }
        cx.stroke();
      }}
    />
  );
}

export function MessageAction(props: {
  action: Action;
  messageId: string;
  copied?: boolean;
  onPress: () => void;
}) {
  const label = () => ct(`conv.${props.action}` as const);
  return (
    <View tooltip={
      <View style={{ backgroundColor: palette().ink, borderRadius: RADIUS.tag, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs }}>
        <Text style={{ fontSize: 12, color: palette().surface }}>{label()}</Text>
      </View>
    }>
      <Button
        testID={`msg-${props.action}-${props.messageId}`}
        accessibilityLabel={label()}
        onPress={props.onPress}
        style={{
          width: 28,
          height: 28,
          borderRadius: RADIUS.tag,
          alignItems: "center",
          justifyContent: "center",
          padding: 0,
          ...motionTransition("transform", "micro"),
        }}
        activeStyle={{ transform: [{ scale: 0.95 }] }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <IconSwap
          size={16}
          swapKey={props.copied ? "check" : props.action}
          render={(k) =>
            k === "check" ? (
              <View testID={props.copied ? `msg-copied-${props.messageId}` : undefined}>
                <Glyph icon="check" />
              </View>
            ) : (
              <Glyph icon={k as Action} />
            )
          }
        />
      </Button>
    </View>
  );
}
