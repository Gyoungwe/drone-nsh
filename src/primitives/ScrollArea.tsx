import { batch, cleanup, effect, Scroll, signal, View, type JSX, type ScrollEvent, type ViewRef, type ViewStyle } from "nsh";
import { Scrollbar, type ScrollbarMode, type ScrollbarTheme } from "nsh/base";
import { palette, RADIUS } from "../theme";
import {
  computeScrollFadeVisibility,
  SCROLL_FADE_HEIGHT,
  SCROLL_FADE_RIGHT_INSET,
  ScrollFadeMask,
  type ScrollFadeEdge,
  type ScrollFadeSurfaceTone,
} from "./ScrollFadeMask";

/** Unified vertical scroll-area primitive: `Scroll(scrollbar={false})` + sibling `nsh/base` `<Scrollbar>`. */
export const SCROLL_AREA_BAR = {
  width: 5, insetRight: 2, insetY: 4, minThumb: 28, gutterRight: 10, overflowSlack: 2,
} as const;

/** Hidden horizontal bar look for sideways strips (zero height, non-interactive). */
export const HIDDEN_HORIZONTAL_SCROLLBAR = {
  style: { position: "absolute", left: 0, right: 0, bottom: 0, height: 0, opacity: 0, pointerEvents: "none" },
  thumbStyle: { height: 0, opacity: 0 },
  accessibilityLabel: null,
} as const satisfies NonNullable<ScrollbarTheme["horizontal"]>;

export function isScrollAreaOverflowing(contentHeight: number, viewportHeight: number): boolean {
  return viewportHeight > 0 && contentHeight > viewportHeight + SCROLL_AREA_BAR.overflowSlack;
}

export interface ScrollAreaThumbMetrics { readonly top: number; readonly height: number; }

export function scrollAreaThumbMetrics(contentHeight: number, viewportHeight: number, scrollY: number): ScrollAreaThumbMetrics | null {
  if (!isScrollAreaOverflowing(contentHeight, viewportHeight)) return null;
  const { insetY, minThumb } = SCROLL_AREA_BAR;
  const track = Math.max(0, viewportHeight - insetY * 2);
  const height = Math.min(track, Math.max(minThumb, (track * viewportHeight) / contentHeight));
  const range = contentHeight - viewportHeight;
  const progress = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0;
  return { top: insetY + (track - height) * progress, height };
}

/** Reactive scrollbar theme for `Scrollbar.setTheme()` across light & dark palettes. */
export function scrollAreaScrollbarTheme(insetRight: number = SCROLL_AREA_BAR.insetRight): ScrollbarTheme {
  const p = palette();
  const { width, insetY, minThumb } = SCROLL_AREA_BAR;
  return {
    mode: "always",
    minThumbLength: minThumb,
    vertical: {
      style: { position: "absolute", top: insetY, bottom: insetY, right: insetRight, width },
      thumbStyle: { borderRadius: RADIUS.pill, backgroundColor: p.inkSubtle, width: "100%" },
      thumbClass: "opacity-40 hover:opacity-70 active:opacity-80",
      accessibilityLabel: "scrollbar",
    },
    horizontal: HIDDEN_HORIZONTAL_SCROLLBAR,
  };
}

const themeOwners = new Set<symbol>();
let activeThemeOwner: symbol | null = null;
let rootThemeInstalled = false;

function syncScrollbarTheme(): void {
  const theme = scrollAreaScrollbarTheme();
  try { Scrollbar.setTheme(theme); } catch {}
}

/** Installs reactive global `Scrollbar.setTheme()` with multi-owner handover (survives first owner disposal). */
export function installScrollAreaTheme(): void {
  if (rootThemeInstalled) return;
  const token = Symbol("scroll-area-theme-owner");
  let hasOwner = true;
  try {
    cleanup(() => {
      themeOwners.delete(token);
      if (activeThemeOwner === token) {
        activeThemeOwner = themeOwners.values().next().value ?? null;
        if (activeThemeOwner !== null) syncScrollbarTheme();
      }
    });
  } catch {
    hasOwner = false;
  }
  if (!hasOwner) {
    rootThemeInstalled = true;
    effect(syncScrollbarTheme);
    return;
  }
  themeOwners.add(token);
  if (activeThemeOwner === null) activeThemeOwner = token;
  effect(() => {
    const theme = scrollAreaScrollbarTheme();
    if (activeThemeOwner === token) { try { Scrollbar.setTheme(theme); } catch {} }
  });
}

export interface ScrollAreaProps {
  readonly testID?: string;
  readonly style?: ViewStyle;
  readonly contentStyle?: ViewStyle;
  readonly scrollbarInsetRight?: number;
  readonly scrollbarMode?: ScrollbarMode;
  readonly edgeFade?: ScrollFadeEdge;
  readonly fadeTone?: ScrollFadeSurfaceTone;
  readonly bottomFadeHeight?: number;
  readonly topFadeHeight?: number;
  readonly children?: JSX.Element;
  readonly onScroll?: (e: ScrollEvent) => void;
}

/** Unified vertical `<ScrollArea>` using `Scroll(scrollbar={false})` + `<Scrollbar scroll={ref} />`. */
export function ScrollArea(props: ScrollAreaProps) {
  const scrollRef = signal<ViewRef | undefined>(undefined);
  const viewport = signal(0);
  const content = signal(0);
  const offset = signal(0);
  cleanup(() => scrollRef.set(undefined));
  const thumb = () => scrollAreaThumbMetrics(content(), viewport(), offset());
  const edgeFade = (): ScrollFadeEdge => props.edgeFade ?? "none";
  const fadeVis = () => computeScrollFadeVisibility(content(), viewport(), offset(), edgeFade());
  const fadeRightInset = () => Math.max(SCROLL_FADE_RIGHT_INSET, insetRight() + SCROLL_AREA_BAR.width);
  const grows = () => props.contentStyle?.flexGrow !== undefined;
  const insetRight = () => props.scrollbarInsetRight ?? SCROLL_AREA_BAR.insetRight;
  const isPositiveDimension = (v: unknown): boolean => {
    if (typeof v === "number") return Number.isFinite(v) && v > 0;
    if (typeof v === "string") {
      const t = v.trim().toLowerCase();
      return Boolean(t && t !== "auto" && t !== "0" && t !== "0%" && t !== "0px");
    }
    return false;
  };
  const hasExplicitHeight = () => isPositiveDimension(props.style?.height) || isPositiveDimension(props.style?.minHeight);
  const hasMaxHeightOnly = () => !hasExplicitHeight() && isPositiveDimension(props.style?.maxHeight);

  return (
    <View
      testID={props.testID ? `${props.testID}-frame` : undefined}
      style={{
        ...(hasExplicitHeight() || hasMaxHeightOnly() ? { flexGrow: 0, flexShrink: 1 } : { flex: 1 }),
        width: "100%",
        minWidth: 0,
        minHeight: 0,
        position: "relative",
        ...props.style,
      }}
    >
      <Scroll
        ref={(node) => scrollRef.set(node)}
        testID={props.testID}
        style={
          hasMaxHeightOnly()
            ? { width: "100%", minWidth: 0, minHeight: 0, maxHeight: props.style?.maxHeight }
            : { flex: 1, width: "100%", minWidth: 0, minHeight: 0 }
        }
        contentStyle={grows() ? { flexGrow: 1, width: "100%", minWidth: 0 } : { width: "100%", minWidth: 0 }}
        scrollbar={false}
        scrollEventThrottle={16}
        onLayout={(e) => viewport.set(e.bounds.size.height)}
        onScroll={(e) => {
          batch(() => { offset.set(e.offset.y); viewport.set(e.size.height); content.set(e.contentSize.height); });
          props.onScroll?.(e);
        }}
      >
        <View style={{ width: "100%", minWidth: 0, ...props.contentStyle }} onLayout={(e) => content.set(e.bounds.size.height)}>
          {props.children}
        </View>
      </Scroll>
      <If when={edgeFade() === "both"}>
        <ScrollFadeMask
          testID={props.testID ? `${props.testID}-fade-top` : undefined}
          edge="top"
          visible={fadeVis().showTop}
          surfaceTone={props.fadeTone}
          height={props.topFadeHeight ?? SCROLL_FADE_HEIGHT.top}
          rightInset={fadeRightInset()}
        />
      </If>
      <If when={edgeFade() !== "none"}>
        <ScrollFadeMask
          testID={props.testID ? `${props.testID}-fade-bottom` : undefined}
          edge="bottom"
          visible={fadeVis().showBottom}
          surfaceTone={props.fadeTone}
          height={props.bottomFadeHeight ?? SCROLL_FADE_HEIGHT.viewportBottom}
          rightInset={fadeRightInset()}
        />
      </If>
      <Scrollbar
        testID={props.testID ? `${props.testID}-scrollbar` : undefined}
        scroll={scrollRef()}
        axis="vertical"
        mode={props.scrollbarMode ?? "always"}
        minThumbLength={SCROLL_AREA_BAR.minThumb}
        style={{ position: "absolute", top: SCROLL_AREA_BAR.insetY, bottom: SCROLL_AREA_BAR.insetY, right: insetRight(), width: SCROLL_AREA_BAR.width }}
        thumbStyle={{ width: "100%", borderRadius: RADIUS.pill, backgroundColor: palette().inkSubtle }}
        thumbClass="opacity-40 hover:opacity-70 active:opacity-80"
        accessibilityLabel="scrollbar"
      />
      <If when={thumb() !== null}>
        <View
          testID={props.testID ? `${props.testID}-thumb` : undefined}
          accessibilityElementsHidden={true}
          style={{ position: "absolute", pointerEvents: "none", right: insetRight(), width: SCROLL_AREA_BAR.width, top: thumb()?.top ?? 0, height: thumb()?.height ?? 0 }}
        />
      </If>
    </View>
  );
}
