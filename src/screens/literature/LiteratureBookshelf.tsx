import { cleanup, computed, linkedSignal, List, Text, View, type ListRef } from "nsh";
import { Button, Scrollbar } from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { literatureDragSourceProps } from "../../lib/literature-drag";
import { Checkbox, MetaTag, SCROLL_AREA_BAR, StatusChip, V2Button } from "../../primitives";
import { LiteratureEmptyState } from "./LiteratureEmptyState";
import { BOOK_SPINE_COLORS, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatPaperYear } from "./bibtex";
import { chunkBookshelfRows, resolveBookshelfColumns, type PaperShelfRow } from "./bookshelf-rows";
import { toLiteratureDragPayload } from "./drag-payload";
import { isLocalPdf } from "./LazyArtifactWebView";
import { verificationLabel, verificationTone } from "./LiteratureTable";
import { lt } from "./strings";
import { cleanLiteratureAbstract, cleanLiteratureTitle } from "./text-clean";

export interface LiteratureBookshelfProps {
  records: readonly LiteratureRecord[];
  selectedId: string | null;
  checkedIds: ReadonlySet<string>;
  stageWidth: number;
  hasActiveFilter?: boolean;
  searchQuery?: string;
  onSelect: (record: LiteratureRecord) => void;
  onToggleCheck: (id: string) => void;
  onOpenPreview: (record: LiteratureRecord) => void;
  onOpenAsk: (record: LiteratureRecord) => void;
  onInspectInList?: (record: LiteratureRecord) => void;
  onClearFilters?: () => void;
  onOnlineImport?: (query: string) => void;
  testID?: string;
}

function journalStripeColor(rec: LiteratureRecord): string {
  const key = `${rec.category ?? ""}|${rec.journal}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return BOOK_SPINE_COLORS[hash % BOOK_SPINE_COLORS.length]!;
}

function readingProgressInfo(rec: LiteratureRecord): { label: string; ratio: number } | null {
  const total = rec.pageCount;
  if (!total || total <= 0) return null;
  const current = Math.max(1, Math.min(total, rec.lastPage ?? 1));
  if (rec.lastPage && rec.lastPage > 1) {
    return {
      label: lt("lit.readingProgress", { current, total }),
      ratio: Math.min(1, current / total),
    };
  }
  return {
    label: lt("lit.readingUnread", { total }),
    ratio: 1 / total,
  };
}

/**
 * Paper Light Bookshelf Grid (2–3 responsive academic cards).
 * Each card displays a muted journal color stripe, title, authors & year,
 * category & verification badges, reading progress, batch checkbox, and quick Read/Ask CTAs.
 */
export function LiteratureBookshelf(props: LiteratureBookshelfProps) {
  const hasRecords = computed(() => props.records.length > 0);
  const listRef = linkedSignal<ListRef | undefined>(() => {
    hasRecords();
    return undefined;
  });
  cleanup(() => listRef.set(undefined));
  const columnCount = () => resolveBookshelfColumns(props.stageWidth);
  const rows = (): PaperShelfRow[] => chunkBookshelfRows(props.records, columnCount());

  return (
    <View
      testID={props.testID ?? "literature-bookshelf"}
      style={{ flex: 1, minHeight: 0, position: "relative" }}
    >
      <If when={props.records.length === 0}>
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <LiteratureEmptyState
            testID="lit-bookshelf-empty"
            hasActiveFilter={props.hasActiveFilter}
            searchQuery={props.searchQuery}
            onClearFilters={props.onClearFilters}
            onOnlineImport={props.onOnlineImport}
          />
        </View>
      </If>

      <If when={props.records.length > 0}>
        <List
          ref={(node) => listRef.set(node)}
          testID="lit-bookshelf-list"
          each={rows()}
          keyExtractor={(row) => row.key}
          estimatedItemSize={228}
          scrollbar={false}
          style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0 }}
          contentStyle={{ gap: SPACE.md, paddingRight: SCROLL_AREA_BAR.gutterRight, paddingBottom: SPACE.lg }}
        >
          {(row) => (
            <View testID={`lit-shelf-row-${row().key}`} style={{ flexDirection: "row", gap: SPACE.md }}>
              <Each of={row().items} key={(rec) => rec.id}>
                {(rec) => {
                  const selected = () => rec().id === props.selectedId;
                  const checked = () => props.checkedIds.has(rec().id);
                  const progress = () => readingProgressInfo(rec());
                  const stripe = () => journalStripeColor(rec());
                  const localPdf = () => isLocalPdf(rec().previewKind, rec().previewPath);

                  return (
                    <View
                      testID={`lit-shelf-card-${rec().id}`}
                      {...literatureDragSourceProps(() => toLiteratureDragPayload(rec()))}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        borderRadius: RADIUS.panel,
                        borderWidth: 1,
                        borderColor: selected() ? palette().accent : palette().border,
                        backgroundColor: selected() ? palette().paperTint : palette().surface,
                        overflow: "hidden",
                      }}
                    >
                      <View style={{ flex: 1, padding: SPACE.lg, gap: SPACE.mdOptical, justifyContent: "space-between" }}>
                        <View style={{ gap: SPACE.sm }}>
                          {/* Top bar: Checkbox + 6px soft category dot + Journal + Year | Verification */}
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: SPACE.smOptical,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                              <Checkbox
                                testID={`lit-check-${rec().id}`}
                                size="md"
                                checked={checked()}
                                accessibilityLabel={cleanLiteratureTitle(rec().title)}
                                onCheckedChange={() => props.onToggleCheck(rec().id)}
                              />
                              <View
                                testID={`lit-shelf-dot-${rec().id}`}
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: RADIUS.pill,
                                  backgroundColor: stripe(),
                                  flexShrink: 0,
                                }}
                              />
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.xs,
                                  fontWeight: "600",
                                  color: palette().inkMuted,
                                  flexShrink: 1,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {rec().journal}
                              </Text>
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.xs,
                                  fontWeight: "600",
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                  color: palette().inkSubtle,
                                }}
                              >
                                {formatPaperYear(rec().year)}
                              </Text>
                            </View>
                            <StatusChip tone={verificationTone(rec().verification)}>
                              {verificationLabel(rec().verification)}
                            </StatusChip>
                          </View>

                          {/* Paper Title (clickable to select) */}
                          <Button
                            testID={`lit-row-${rec().id}`}
                            onPress={() => props.onSelect(rec())}
                            style={{ alignItems: "flex-start" }}
                          >
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.md,
                                fontWeight: "600",
                                color: palette().ink,
                                lineHeight: 20,
                                numberOfLines: 2,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {cleanLiteratureTitle(rec().title)}
                            </Text>
                          </Button>

                          {/* Authors */}
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.xs,
                              color: palette().inkMuted,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {rec().authors}
                          </Text>

                          {/* Concise Abstract Excerpt */}
                          <If when={Boolean(cleanLiteratureAbstract(rec().abstractZh) || cleanLiteratureAbstract(rec().abstractEn))}>
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.xs,
                                color: palette().inkSubtle,
                                lineHeight: 17,
                                numberOfLines: 2,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {cleanLiteratureAbstract(rec().abstractZh) || cleanLiteratureAbstract(rec().abstractEn)}
                            </Text>
                          </If>

                          {/* Category + Reading Progress */}
                          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
                            <If when={Boolean(rec().category)}>
                              <MetaTag>{rec().category ?? ""}</MetaTag>
                            </If>
                            <If when={progress() !== null}>
                              <MetaTag testID={`lit-shelf-progress-${rec().id}`}>
                                {progress()?.label ?? ""}
                              </MetaTag>
                            </If>
                          </View>

                          {/* Subtle reading progress hairline */}
                          <If when={progress() !== null}>
                            <View
                              style={{
                                height: 3,
                                borderRadius: RADIUS.pill,
                                backgroundColor: palette().border,
                                overflow: "hidden",
                              }}
                            >
                              <View
                                style={{
                                  height: 3,
                                  width: `${Math.round((progress()?.ratio ?? 0) * 100)}%`,
                                  backgroundColor: stripe(),
                                }}
                              />
                            </View>
                          </If>
                        </View>

                        {/* Card Action Footer (1px hairline divider) */}
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: SPACE.smOptical,
                            paddingTop: SPACE.mdOptical,
                            borderTopWidth: 1,
                            borderTopColor: palette().border,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                            <V2Button
                              variant="secondary"
                              size="xs"
                              testID={`lit-shelf-read-${rec().id}`}
                              onPress={() => props.onOpenPreview(rec())}
                            >
                              {localPdf() ? lt("lit.btnOpenPdf") : lt("lit.btnOpenBrowser")}
                            </V2Button>
                            <V2Button
                              variant="ghost"
                              size="xs"
                              testID={`lit-shelf-ask-${rec().id}`}
                              onPress={() => props.onOpenAsk(rec())}
                            >
                              {lt("lit.btnAskDrone")}
                            </V2Button>
                          </View>
                          <If when={Boolean(props.onInspectInList)}>
                            <V2Button
                              variant="ghost"
                              size="xs"
                              testID={`lit-shelf-detail-${rec().id}`}
                              onPress={() => props.onInspectInList?.(rec())}
                            >
                              {lt("lit.btnInspect")}
                            </V2Button>
                          </If>
                        </View>
                      </View>
                    </View>
                  );
                }}
              </Each>
              {/* Invisible spacers to keep last row card width aligned */}
              <If when={row().trailingSpacers >= 1}>
                <View style={{ flex: 1, minWidth: 0 }} />
              </If>
              <If when={row().trailingSpacers >= 2}>
                <View style={{ flex: 1, minWidth: 0 }} />
              </If>
            </View>
          )}
        </List>
        <Scrollbar
          testID="lit-bookshelf-scrollbar"
          scroll={listRef()}
          axis="vertical"
          mode="always"
          minThumbLength={SCROLL_AREA_BAR.minThumb}
          style={{
            position: "absolute",
            top: SCROLL_AREA_BAR.insetY,
            bottom: SCROLL_AREA_BAR.insetY,
            right: SCROLL_AREA_BAR.insetRight,
            width: SCROLL_AREA_BAR.width,
          }}
          thumbStyle={{
            width: "100%",
            borderRadius: RADIUS.pill,
            backgroundColor: palette().inkSubtle,
          }}
          thumbClass="opacity-40 hover:opacity-70 active:opacity-80"
          accessibilityLabel="scrollbar"
        />
      </If>
    </View>
  );
}
