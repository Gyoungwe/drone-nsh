import { type JSX, type ScrollEvent, type ViewStyle } from "nsh";
import { type ScrollbarTheme } from "nsh/base";
import {
  HIDDEN_HORIZONTAL_SCROLLBAR,
  installScrollAreaTheme,
  isScrollAreaOverflowing,
  ScrollArea,
  scrollAreaScrollbarTheme,
  scrollAreaThumbMetrics,
  type ScrollAreaThumbMetrics,
} from "./ScrollArea";
import type { ScrollFadeEdge, ScrollFadeSurfaceTone } from "./ScrollFadeMask";

/**
 * Inset scroll indicator shared by every column (Item #544 rounds 7 and 9).
 * Delegates rendering to the unified `<ScrollArea>` (`Scroll(scrollbar={false})` + `<Scrollbar>`).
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
  return isScrollAreaOverflowing(contentHeight, viewportHeight);
}

export type InsetThumbMetrics = ScrollAreaThumbMetrics;

export function insetThumbMetrics(contentHeight: number, viewportHeight: number, scrollY: number): InsetThumbMetrics | null {
  return scrollAreaThumbMetrics(contentHeight, viewportHeight, scrollY);
}

/** The bar's look for both axes, from the active palette (Warm Alabaster / Soft Light Glass). */
export function insetScrollbarTheme(): ScrollbarTheme {
  return scrollAreaScrollbarTheme(INSET_SCROLLBAR.inset);
}

/** The horizontal bar of tab strips and other sideways rows: zero-height, transparent, takes no presses. */
export const HIDDEN_HORIZONTAL_BAR = HIDDEN_HORIZONTAL_SCROLLBAR;

/** Gives every scroll view and list in the app the unified scrollbar theme (delegates to `installScrollAreaTheme`). */
export function installInsetScrollbarTheme(): void {
  installScrollAreaTheme();
}

export interface InsetScrollAreaProps {
  readonly testID?: string;
  /** Style of the outer frame (it fills its column by default: `flex: 1, minHeight: 0`). */
  readonly style?: ViewStyle;
  /** Style of the scrolling content (padding, gap, `flexGrow: 1` for centred empty states). */
  readonly contentStyle?: ViewStyle;
  readonly edgeFade?: ScrollFadeEdge;
  readonly fadeTone?: ScrollFadeSurfaceTone;
  readonly bottomFadeHeight?: number;
  readonly topFadeHeight?: number;
  readonly children?: JSX.Element;
  readonly onScroll?: (e: ScrollEvent) => void;
}

/**
 * Compatibility wrapper around unified `<ScrollArea>` preserving the `1pt` inset contract.
 */
export function InsetScrollArea(props: InsetScrollAreaProps) {
  return (
    <ScrollArea
      testID={props.testID}
      style={props.style}
      contentStyle={props.contentStyle}
      scrollbarInsetRight={INSET_SCROLLBAR.inset}
      edgeFade={props.edgeFade}
      fadeTone={props.fadeTone}
      bottomFadeHeight={props.bottomFadeHeight}
      topFadeHeight={props.topFadeHeight}
      onScroll={props.onScroll}
    >
      {props.children}
    </ScrollArea>
  );
}
