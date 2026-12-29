import { batch, computed, Scroll, signal, Text, View, type ScrollRef } from "nsh";
import { TextView, type TextViewProps } from "nsh/base";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { EDITORIAL_MONO_FONT, tableFade } from "../../theme/editorial-markdown";
import { isNumericCell, readableCell } from "./table-copy";
import type { TableSource } from "./table-source";
import { label, TableActions } from "./TableActions";

const MIN_COL_WIDTH = 76;
const MAX_COL_WIDTH = 288;
const MIN_THUMB_WIDTH = 24;

/** Estimate compact, readable column widths across header and body cells. */
export function columnWidths(table: TableSource): number[] {
  const widths = table.head.map(() => MIN_COL_WIDTH);
  for (const row of [table.head, ...table.rows]) {
    row.forEach((cell, col) => {
      if (widths[col] === MAX_COL_WIDTH) return;
      let width = 28;
      for (const char of readableCell(cell)) {
        width += char.charCodeAt(0) > 255 ? 15 : 8;
        if (width >= MAX_COL_WIDTH) break;
      }
      widths[col] = Math.min(MAX_COL_WIDTH, Math.max(widths[col]!, width));
    });
  }
  return widths;
}

/** Pure horizontal overflow and scrollbar thumb geometry calculation. */
export function overflow(content: number, viewport: number, offset: number, track: number) {
  const maxX = Math.max(0, content - viewport);
  const x = Math.max(0, Math.min(offset, maxX));
  const safeTrack = Math.max(0, track);
  const thumb =
    safeTrack <= 0
      ? 0
      : Math.min(safeTrack, Math.max(MIN_THUMB_WIDTH, (safeTrack * viewport) / Math.max(1, content)));
  const travel = Math.max(0, safeTrack - thumb);
  return {
    x,
    maxX,
    left: x > 1,
    right: x < maxX - 1,
    thumb,
    start: maxX > 0 ? (travel * x) / maxX : 0,
    scale: travel > 0 ? maxX / travel : 0,
  };
}

export interface WideTableProps {
  readonly table: TableSource;
  readonly body: TextViewProps;
  readonly initialX?: number;
  readonly onMove?: (x: number) => void;
}

/**
 * Interactive GFM wide table with persistent toolbar, horizontal Scroll,
 * non-blocking edge fade hints, draggable scrollbar thumb, paging buttons,
 * keyboard arrows, Shift+wheel mapping, and in-place Markdown source toggle.
 */
export function WideTable(props: WideTableProps) {
  const source = signal(false);
  const viewport = signal(0);
  const offset = signal(props.initialX ?? 0);
  const track = signal(0);

  const widths = computed(() => columnWidths(props.table));
  const content = computed(() => widths().reduce((sum, value) => sum + value, 0));
  const state = computed(() => overflow(content(), viewport(), offset(), track()));
  const rows = computed(() => [props.table.head, ...props.table.rows]);

  let scroll: ScrollRef | undefined;
  let grab: number | undefined;

  function move(value: number) {
    const x = Math.min(state().maxX, Math.max(0, value));
    offset.set(x);
    scroll?.scrollTo({ x, animated: false });
  }

  function page(direction: number) {
    move(state().x + direction * Math.max(120, viewport() * 0.8));
  }

  function drag(position: number) {
    if (grab !== undefined && state().scale > 0) {
      move((position - grab) * state().scale);
    }
  }

  const release = () => {
    grab = undefined;
  };

  function edge(side: "left" | "right") {
    return (
      <If when={state()[side]}>
        <View
          testID={`table-fade-${side}`}
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            [side]: 0,
            width: 20,
            pointerEvents: "none",
            ...tableFade(palette(), side),
          }}
        />
      </If>
    );
  }

  function arrow(side: "left" | "right") {
    const isLeft = side === "left";
    const enabled = () => state()[side];
    return (
      <View
        role="button"
        focusable={enabled()}
        testID={`table-${side}`}
        disabled={!enabled()}
        accessibilityLabel={isLeft ? label("向左翻页", "Page left") : label("向右翻页", "Page right")}
        onPress={() => {
          if (enabled()) page(isLeft ? -1 : 1);
        }}
        onKeyDown={(e) => {
          if (enabled() && (e.key === "Enter" || e.key === " ")) page(isLeft ? -1 : 1);
        }}
        hoverStyle={enabled() ? { backgroundColor: palette().surfaceHover } : undefined}
        style={{
          width: 24,
          height: 22,
          borderRadius: RADIUS.tag - 2,
          alignItems: "center",
          justifyContent: "center",
          opacity: enabled() ? 1 : 0.28,
          pointerEvents: enabled() ? "auto" : "none",
        }}
      >
        <Text style={{ color: palette().inkMuted, fontSize: TYPOGRAPHY.fontSize.lg, lineHeight: 16 }}>
          {isLeft ? "‹" : "›"}
        </Text>
      </View>
    );
  }

  return (
    <View
      testID="wide-table"
      style={{
        minWidth: 0,
        alignSelf: "stretch",
        marginVertical: 8,
        borderWidth: 1,
        borderRadius: RADIUS.tag,
        borderColor: palette().border,
        backgroundColor: palette().surface,
      }}
    >
      <TableActions
        table={props.table}
        source={source()}
        onToggleSource={() => source.set(!source())}
        expanded={
          props.onMove
            ? undefined
            : () => (
                <Scroll style={{ maxHeight: 520 }}>
                  <WideTable
                    table={props.table}
                    body={props.body}
                    initialX={offset()}
                    onMove={move}
                  />
                </Scroll>
              )
        }
      />

      <If when={source()}>
        <TextView
          testID="table-raw"
          selectable={true}
          codeBlockLanguageLabel={false}
          document={{
            blocks: [
              {
                type: "codeBlock",
                language: "markdown",
                code: props.table.rawMarkdown,
              },
            ],
          }}
          styles={{
            root: { gap: 0 },
            codeBlock: {
              marginVertical: 0,
              borderWidth: 0,
              borderRadius: 0,
              borderBottomLeftRadius: RADIUS.tag,
              borderBottomRightRadius: RADIUS.tag,
              backgroundColor: palette().surface,
              paddingHorizontal: 10,
              paddingVertical: 10,
            },
            codeBlockCode: {
              fontFamily: EDITORIAL_MONO_FONT,
              fontSize: TYPOGRAPHY.fontSize.xs,
              lineHeight: 19,
              color: palette().ink,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            },
          }}
        />
      </If>

      <If when={!source()}>
        <View style={{ minWidth: 0 }}>
          <Scroll
            horizontal={true}
            scrollbar={false}
            ref={(node) => {
              scroll = node;
            }}
            style={{ width: "100%", minWidth: 0 }}
            contentStyle={{ width: content() }}
            onLayout={(e) => {
              const nextWidth = e.bounds.size.width;
              viewport.set(nextWidth);
              if (nextWidth > 0 && offset() > 0) move(offset());
            }}
            onScroll={(e) => {
              const clamped = Math.max(
                0,
                Math.min(e.offset.x, Math.max(0, content() - e.size.width)),
              );
              batch(() => {
                viewport.set(e.size.width);
                offset.set(e.offset.x);
              });
              props.onMove?.(clamped);
            }}
            onWheel={(e) => {
              // Map Shift+vertical wheel only when horizontal overflow exists and device did not swap axes.
              if (state().maxX > 1 && e.modifiers.shift && !e.delta.x && e.delta.y) {
                move(state().x + e.delta.y * (e.deltaMode === "lines" ? 32 : 1));
              }
            }}
          >
            <View style={{ width: content() }}>
              <Each of={rows()} key={(_, i) => String(i)}>
                {(row, r) => (
                  <View
                    style={{
                      flexDirection: "row",
                      borderTopWidth: r() > 0 ? 1 : 0,
                      borderTopColor: palette().border,
                      backgroundColor: r() > 0 ? palette().surface : palette().surfaceSubtle,
                    }}
                  >
                    <Each of={row()} key={(_, i) => String(i)}>
                      {(cell, c) => (
                        <View
                          style={{
                            width: widths()[c()],
                            flexShrink: 0,
                            paddingHorizontal: SPACE.mdOptical,
                            paddingVertical: r() > 0 ? SPACE.smOptical : SPACE.sm,
                            borderRightWidth: c() < row().length - 1 ? 1 : 0,
                            borderRightColor: palette().border,
                          }}
                        >
                          <TextView
                            markdown={cell().replace(/\\\|/g, "|")}
                            selectable={true}
                            options={{ html: false, links: true, math: true, ...props.body.options }}
                            links={props.body.links}
                            contextMenu={props.body.contextMenu}
                            onLinkPress={props.body.onLinkPress}
                            onImagePress={props.body.onImagePress}
                            extensions={props.body.extensions}
                            renderCustom={props.body.renderCustom}
                            renderImage={props.body.renderImage}
                            styles={{
                              paragraph: {
                                fontSize: TYPOGRAPHY.fontSize.sm,
                                lineHeight: 20,
                                color: palette().ink,
                                fontWeight: r() > 0 ? "400" : "600",
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                                textAlign:
                                  props.table.align[c()] ??
                                  (r() > 0 && isNumericCell(cell()) ? "right" : "left"),
                              },
                            }}
                          />
                        </View>
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
          {edge("left")}
          {edge("right")}
        </View>

        <If when={state().maxX > 1}>
          <View
            testID="table-scrollbar-bar"
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: SPACE.xxs,
              paddingVertical: SPACE.xxs,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              borderBottomLeftRadius: RADIUS.tag,
              borderBottomRightRadius: RADIUS.tag,
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") page(-1);
              else if (e.key === "ArrowRight") page(1);
              else if (e.key === "Home") move(0);
              else if (e.key === "End") move(state().maxX);
            }}
          >
            {arrow("left")}
            <View
              focusable={true}
              testID="table-track"
              accessibilityLabel={label("横向滚动条", "Horizontal scrollbar")}
              style={{ flex: 1, height: 22, justifyContent: "center" }}
              focusVisibleStyle={{ backgroundColor: palette().surfaceHover, borderRadius: RADIUS.tag }}
              onLayout={(e) => track.set(e.bounds.size.width)}
              onPressDown={(e) => {
                const dx = e.position.x - state().start;
                grab = dx >= 0 && dx <= state().thumb ? dx : state().thumb / 2;
                drag(e.position.x);
              }}
              onMouseMove={(e) => (e.pressedButton === "left" ? drag(e.position.x) : release())}
              onMouseUp={release}
              onMouseLeave={release}
              onPressUp={release}
            >
              <View
                style={{
                  height: 5,
                  borderRadius: RADIUS.swatch,
                  backgroundColor: palette().border,
                  pointerEvents: "none",
                }}
              >
                <View
                  testID="table-thumb"
                  style={{
                    height: 5,
                    borderRadius: RADIUS.swatch,
                    width: state().thumb,
                    marginLeft: state().start,
                    backgroundColor: palette().inkSubtle,
                  }}
                />
              </View>
            </View>
            {arrow("right")}
          </View>
        </If>
      </If>
    </View>
  );
}
