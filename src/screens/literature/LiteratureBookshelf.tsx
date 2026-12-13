import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { EmptyState } from "../../primitives/Frames";
import { MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatPaperYear } from "./bibtex";
import { isLocalPdf } from "./LazyArtifactWebView";
import { verificationLabel, verificationTone } from "./LiteratureTable";
import { lt } from "./strings";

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

const SPINE_COLORS = [
  "#4A6B82", // muted slate blue
  "#4F7762", // academic sage
  "#8C6D46", // warm parchment ochre
  "#7B5B6E", // muted plum
  "#5D687A", // cool graphite blue
] as const;

function journalStripeColor(rec: LiteratureRecord): string {
  const key = `${rec.category ?? ""}|${rec.journal}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SPINE_COLORS[hash % SPINE_COLORS.length]!;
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
  const columnCount = (): number => {
    if (props.stageWidth >= 960) return 3;
    if (props.stageWidth >= 560) return 2;
    return 1;
  };

  const rows = (): LiteratureRecord[][] => {
    const cols = columnCount();
    const out: LiteratureRecord[][] = [];
    for (let i = 0; i < props.records.length; i += cols) {
      out.push(props.records.slice(i, i + cols));
    }
    return out;
  };

  return (
    <View
      testID={props.testID ?? "literature-bookshelf"}
      style={{ flex: 1, minHeight: 0 }}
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
          <EmptyState
            testID="lit-bookshelf-empty"
            title={lt("lit.emptyTable")}
            hint={props.hasActiveFilter ? lt("lit.emptySearchHint") : undefined}
            action={
              props.hasActiveFilter ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 6 }}>
                  <If when={Boolean(props.onClearFilters)}>
                    <V2Button
                      variant="secondary"
                      size="sm"
                      testID="lit-empty-clear-btn"
                      onPress={props.onClearFilters}
                    >
                      {lt("lit.emptyClearFilters")}
                    </V2Button>
                  </If>
                  <If when={Boolean(props.searchQuery?.trim()) && Boolean(props.onOnlineImport)}>
                    <V2Button
                      variant="primary"
                      size="sm"
                      testID="lit-empty-online-import-btn"
                      onPress={() => props.onOnlineImport?.(props.searchQuery!.trim())}
                    >
                      {lt("lit.emptyOnlineImport")}
                    </V2Button>
                  </If>
                </View>
              ) : undefined
            }
          />
        </View>
      </If>

      <If when={props.records.length > 0}>
        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 12, paddingBottom: 16 }}>
          <Each of={rows()} key={(row) => row.map((r) => r.id).join(",")}>
            {(row) => (
              <View style={{ flexDirection: "row", gap: 12 }}>
                <Each of={row()} key={(rec) => rec.id}>
                  {(rec) => {
                    const selected = () => rec().id === props.selectedId;
                    const checked = () => props.checkedIds.has(rec().id);
                    const progress = () => readingProgressInfo(rec());
                    const stripe = () => journalStripeColor(rec());
                    const localPdf = () => isLocalPdf(rec().previewKind, rec().previewPath);

                    return (
                      <View
                        testID={`lit-shelf-card-${rec().id}`}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          borderRadius: RADIUS.panel,
                          borderWidth: 1,
                          borderColor: selected() ? palette().ink : palette().border,
                          backgroundColor: palette().surface,
                          overflow: "hidden",
                        }}
                      >
                        {/* Muted academic journal color stripe */}
                        <View style={{ height: 4, backgroundColor: stripe() }} />

                        <View style={{ flex: 1, padding: 14, gap: 10, justifyContent: "space-between" }}>
                          <View style={{ gap: 8 }}>
                            {/* Top meta row: Checkbox + Journal + Year + Verification */}
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 6,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                                <Button
                                  testID={`lit-check-${rec().id}`}
                                  accessibilityLabel={rec().title}
                                  onPress={() => props.onToggleCheck(rec().id)}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: 4,
                                    borderWidth: 1,
                                    borderColor: checked() ? palette().ink : palette().borderStrong,
                                    backgroundColor: checked() ? palette().ink : palette().surface,
                                    alignItems: "center",
                                    justifyContent: "center",
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 11,
                                      fontWeight: "700",
                                      color: checked() ? palette().primaryForeground : "transparent",
                                    }}
                                  >
                                    ✓
                                  </Text>
                                </Button>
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
                                {rec().title}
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
                            <If when={Boolean(rec().abstractZh?.trim() || rec().abstractEn?.trim())}>
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.xs,
                                  color: palette().inkSubtle,
                                  lineHeight: 17,
                                  numberOfLines: 2,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {rec().abstractZh?.trim() || rec().abstractEn?.trim() || ""}
                              </Text>
                            </If>

                            {/* Category + Reading Progress */}
                            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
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

                          {/* Card Action Footer */}
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                              paddingTop: 8,
                              borderTopWidth: 1,
                              borderTopColor: palette().border,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                              <V2Button
                                variant="primary"
                                size="xs"
                                testID={`lit-shelf-read-${rec().id}`}
                                onPress={() => props.onOpenPreview(rec())}
                              >
                                {localPdf() ? lt("lit.btnOpenPdf") : lt("lit.btnOpenBrowser")}
                              </V2Button>
                              <V2Button
                                variant="secondary"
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
                <Each
                  of={Array.from(
                    { length: Math.max(0, columnCount() - row().length) },
                    (_, i) => i,
                  )}
                  key={(idx) => String(idx)}
                >
                  {() => <View style={{ flex: 1, minWidth: 0 }} />}
                </Each>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}
