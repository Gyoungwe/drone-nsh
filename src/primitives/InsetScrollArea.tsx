import { effect, Scroll, signal, View, type JSX, type ScrollEvent, type ViewStyle } from "nsh";
import { Scrollbar, type ScrollbarTheme } from "nsh/base";
import { palette, RADIUS } from "../theme";

/**
 * Inset scroll indicator shared by every column (Item #544 rounds 7 and 9).
 *
 * The bar is nsh's own built-in `Scrollbar` drawn with our look (`ScrollbarTheme`), so there is
 * exactly one bar per view (no platform indicator underneath, no second hand-drawn one): a 5pt
 * pill thumb riding the column's outer right edge (1pt off it), clear of the reading text and of
 * floating buttons inset from that edge, tinted with theme tokens. The core never shows a bar while
 * the content fits its viewport, so it appears only when there is more to see.
 *
 * Only vertical views get a visible bar. Horizontal scroll views are tab strips (the dock tab bars,
 * session capsules, segmented rows): they scroll with the wheel or trackpad and never show a bar.
 */
export const INSET_SCROLLBAR = {
  /** Thumb thickness. */
  width: 5,
  /** Distance from the column's outer right edge. */
  inset: 1,
  /** Distance from the viewport's top / bottom. */
  insetY: 4,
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
  const { insetY: inset, minThumb } = INSET_SCROLLBAR;
  const track = Math.max(0, viewportHeight - inset * 2);
  const height = Math.min(track, Math.max(minThumb, (track * viewportHeight) / contentHeight));
  const range = contentHeight - viewportHeight;
  const progress = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0;
  return { top: inset + (track - height) * progress, height };
}

/** The bar's look for both axes, from the active palette (Warm Alabaster / Soft Light Glass). */
export function insetScrollbarTheme(): ScrollbarTheme {
  const p = palette();
  const { width, inset, insetY, minThumb } = INSET_SCROLLBAR;
  const thumbStyle: ViewStyle = { borderRadius: RADIUS.pill, backgroundColor: p.inkSubtle };
  // Resting a touch lighter, darker under the pointer or while dragged (opacity only: no colour literals).
  const thumbClass = "opacity-40 hover:opacity-70 active:opacity-80";
  return {
    mode: "always",
    minThumbLength: minThumb,
    vertical: {
      style: { position: "absolute", top: insetY, bottom: insetY, right: inset, width },
      thumbStyle: { ...thumbStyle, width: "100%" },
      thumbClass,
      accessibilityLabel: "scrollbar",
    },
    // A look of its own (else the platform's indicator would come back), never seen and never hit.
    horizontal: HIDDEN_HORIZONTAL_BAR,
  };
}

/** The horizontal bar of tab strips and other sideways rows: zero-height, transparent, takes no presses. */
export const HIDDEN_HORIZONTAL_BAR = {
  style: { position: "absolute", left: 0, right: 0, bottom: 0, height: 0, opacity: 0, pointerEvents: "none" },
  thumbStyle: { height: 0, opacity: 0 },
  accessibilityLabel: null,
} as const satisfies NonNullable<ScrollbarTheme["horizontal"]>;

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
      style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0, position: "relative", ...props.style }}
    >
      <Scroll
        testID={props.testID}
        style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0 }}
        contentStyle={grows() ? { flexGrow: 1, width: "100%", minWidth: 0 } : { width: "100%", minWidth: 0 }}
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
        <View style={{ width: "100%", minWidth: 0, ...props.contentStyle }} onLayout={(e) => content.set(e.bounds.size.height)}>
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
