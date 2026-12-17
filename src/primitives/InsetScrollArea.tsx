import { effect, Scroll, signal, View, type JSX, type ScrollEvent, type ViewStyle } from "nsh";
import { Scrollbar, type ScrollbarTheme } from "nsh/base";
import { palette, RADIUS } from "../theme";

/**
 * Inset scroll indicator shared by every column (Item #544 round 7).
 *
 * The bar is nsh's own built-in `Scrollbar` drawn with our look (`ScrollbarTheme`), so there is
 * exactly one bar per view (no platform indicator underneath, no second hand-drawn one): a 6pt
 * pill thumb kept 4pt off the column's right edge, tinted with theme tokens. The core never
 * shows a bar while the content fits its viewport, so it appears only when there is more to see.
 */
export const INSET_SCROLLBAR = {
  /** Thumb thickness. */
  width: 6,
  /** Distance from the column's edge (and from the viewport's top / bottom). */
  inset: 4,
  /** Shortest thumb, so a very long list still shows a grabbable pill. */
  minThumb: 28,
  /** Content must exceed the viewport by more than this to count as overflowing. */
  overflowSlack: 2,
} as const;

export function isScrollOverflowing(contentHeight: number, viewportHeight: number): boolean {
  return viewportHeight > 0 && contentHeight > viewportHeight + INSET_SCROLLBAR.overflowSlack;
}

export interface InsetThumbMetrics {
  readonly top: number;
  readonly height: number;
}

/**
 * Where the thumb sits: `null` while the content fits; otherwise a thumb proportional to the
 * visible share (never shorter than `minThumb`) whose `top` follows `scrollY / (content - viewport)`.
 */
export function insetThumbMetrics(contentHeight: number, viewportHeight: number, scrollY: number): InsetThumbMetrics | null {
  if (!isScrollOverflowing(contentHeight, viewportHeight)) return null;
  const { inset, minThumb } = INSET_SCROLLBAR;
  const track = Math.max(0, viewportHeight - inset * 2);
  const height = Math.min(track, Math.max(minThumb, (track * viewportHeight) / contentHeight));
  const range = contentHeight - viewportHeight;
  const progress = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0;
  return { top: inset + (track - height) * progress, height };
}

/** The bar's look for both axes, from the active palette (Warm Alabaster / Soft Light Glass). */
export function insetScrollbarTheme(): ScrollbarTheme {
  const p = palette();
  const { width, inset, minThumb } = INSET_SCROLLBAR;
  const thumbStyle: ViewStyle = { borderRadius: RADIUS.pill, backgroundColor: p.inkSubtle };
  // Resting a touch lighter, darker under the pointer or while dragged (opacity only: no colour literals).
  const thumbClass = "opacity-40 hover:opacity-70 active:opacity-80";
  return {
    mode: "always",
    minThumbLength: minThumb,
    vertical: {
      style: { position: "absolute", top: inset, bottom: inset, right: inset, width },
      thumbStyle: { ...thumbStyle, width: "100%" },
      thumbClass,
      accessibilityLabel: "scrollbar",
    },
    horizontal: {
      style: { position: "absolute", left: inset, right: inset, bottom: inset, height: width },
      thumbStyle: { ...thumbStyle, height: "100%" },
      thumbClass,
      accessibilityLabel: "scrollbar",
    },
  };
}

let installed = false;

/** Gives every scroll view and list in the app the inset bar (and restyles it when the theme changes). */
export function installInsetScrollbarTheme(): void {
  if (installed) return;
  installed = true;
  effect(() => {
    const theme = insetScrollbarTheme();
    try {
      Scrollbar.setTheme(theme);
    } catch {
      // No native scrollbar runtime (pure unit tests)
    }
  });
}

export interface InsetScrollAreaProps {
  readonly testID?: string;
  /** Style of the outer frame (it fills its column by default: `flex: 1, minHeight: 0`). */
  readonly style?: ViewStyle;
  /** Style of the scrolling content (padding, gap, `flexGrow: 1` for centred empty states). */
  readonly contentStyle?: ViewStyle;
  readonly children?: JSX.Element;
  readonly onScroll?: (e: ScrollEvent) => void;
}

/**
 * A vertical scroll area with the inset bar. It tracks its viewport, content height and offset so
 * the thumb's place is known to the app as well (`<testID>-thumb`, a hit-transparent marker that
 * exists only while the content overflows): tests and assistive tech can tell "there is more".
 */
export function InsetScrollArea(props: InsetScrollAreaProps) {
  const viewport = signal(0);
  const content = signal(0);
  const offset = signal(0);
  const thumb = () => insetThumbMetrics(content(), viewport(), offset());
  const grows = () => props.contentStyle?.flexGrow !== undefined;

  return (
    <View
      testID={props.testID ? `${props.testID}-frame` : undefined}
      style={{ flex: 1, minHeight: 0, position: "relative", ...props.style }}
    >
      <Scroll
        testID={props.testID}
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={grows() ? { flexGrow: 1 } : undefined}
        scrollbar={insetScrollbarTheme()}
        scrollEventThrottle={16}
        onLayout={(e) => viewport.set(e.bounds.size.height)}
        onScroll={(e) => {
          offset.set(e.offset.y);
          viewport.set(e.size.height);
          content.set(e.contentSize.height);
          props.onScroll?.(e);
        }}
      >
        <View style={props.contentStyle} onLayout={(e) => content.set(e.bounds.size.height)}>
          {props.children}
        </View>
      </Scroll>
      <If when={thumb() !== null}>
        <View
          testID={props.testID ? `${props.testID}-thumb` : undefined}
          accessibilityElementsHidden={true}
          style={{
            position: "absolute",
            pointerEvents: "none",
            right: INSET_SCROLLBAR.inset,
            width: INSET_SCROLLBAR.width,
            top: thumb()?.top ?? 0,
            height: thumb()?.height ?? 0,
          }}
        />
      </If>
    </View>
  );
}
