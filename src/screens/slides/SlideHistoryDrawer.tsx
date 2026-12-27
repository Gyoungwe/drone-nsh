import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { SlideRevisionActor, SlideRevisionDiffResult, SlideRevisionSummary } from "../../client/protocol.generated";
import { CloseButton, EditorialSheet, EmptyState, fieldStyle, inputFocusStyle, MetaTag, PressableRow, SCROLL_AREA_BAR, ScrollArea, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatSlideElementChangeLabel } from "./slide-chart-labels";
import { st } from "./slide-strings";
import { diffCacheKey } from "./use-slide-edit-history";

export interface SlideHistoryDrawerProps {
  readonly open: boolean;
  readonly compact?: boolean;
  readonly headRevId: string;
  readonly currentSlideIndex: number;
  readonly revisions: readonly SlideRevisionSummary[];
  readonly diffs: Readonly<Record<string, SlideRevisionDiffResult>>;
  readonly diffLoadingRev: string | null;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onCheckpoint: (label: string) => Promise<unknown> | void;
  readonly onSelectRevision: (rev: SlideRevisionSummary) => void;
  readonly onRollback: (targetRev: string, scope: "deck" | "slide") => void;
  readonly testID?: string;
}

export function formatRevisionTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function actorBadgeProps(actor: SlideRevisionActor): { readonly label: string; readonly tone: "accent" | "warn" | "default" } {
  if (actor === "user") return { label: st("history.actor.user"), tone: "accent" };
  if (actor === "agent") return { label: st("history.actor.agent"), tone: "warn" };
  return { label: st("history.actor.system"), tone: "default" };
}

/**
 * Shared human + AI revision timeline drawer.
 * Wide screens: right-hand overlay sheet; M3 `compact`: bottom sheet.
 */
export function SlideHistoryDrawer(props: SlideHistoryDrawerProps) {
  const checkpointDraft = signal("");
  const expandedRevId = signal<string | null>(null);
  const orderedRevisions = () => [...props.revisions].sort((a, b) => b.createdAt - a.createdAt || b.revId.localeCompare(a.revId));

  const toggleExpand = (rev: SlideRevisionSummary) => {
    const next = expandedRevId() === rev.revId ? null : rev.revId;
    expandedRevId.set(next);
    if (next) props.onSelectRevision(rev);
  };

  const handleSaveCheckpoint = async () => {
    const label = checkpointDraft().trim();
    if (!label || props.busy) return;
    await props.onCheckpoint(label);
    checkpointDraft.set("");
  };

  return (
    <EditorialSheet
      testID={props.testID ?? "slide-history-drawer"}
      open={props.open}
      side={props.compact ? "bottom" : "right"}
      width={props.compact ? "100%" : 380}
      height={props.compact ? "72%" : "100%"}
      hideHeader={true}
      padding={SPACE.lg}
      onClose={props.onClose}
    >
      <View style={{ flex: 1, minHeight: 0, gap: SPACE.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0, flex: 1 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>{st("history.title")}</Text>
            <If when={Boolean(props.headRevId)}>
              <MetaTag testID="slide-history-head-badge" tone="accent">{props.headRevId}</MetaTag>
            </If>
          </View>
          <CloseButton testID="slide-history-close-btn" accessibilityLabel={st("history.close")} onPress={props.onClose} />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingBottom: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border }}>
          <Input
            testID="slide-history-checkpoint-input"
            value={checkpointDraft()}
            placeholder={st("history.checkpointPlaceholder")}
            onChange={(e) => checkpointDraft.set(e.value)}
            style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 0 }}
            focusVisibleStyle={inputFocusStyle()}
            focusStyle={inputFocusStyle()}
          />
          <V2Button
            testID="slide-history-checkpoint-btn"
            variant="secondary"
            size="xs"
            icon="bookmark"
            disabled={props.busy || checkpointDraft().trim().length === 0}
            onPress={() => void handleSaveCheckpoint()}
          >
            {st("history.checkpointSave")}
          </V2Button>
        </View>

        <ScrollArea testID="slide-history-scroll" style={{ flex: 1, minHeight: 0 }} contentStyle={{ paddingRight: SCROLL_AREA_BAR.gutterRight }}>
          <If when={orderedRevisions().length > 0} else={<EmptyState testID="slide-history-empty" title={st("history.empty")} />}>
            <View style={{ gap: SPACE.sm, paddingBottom: SPACE.md }}>
              <Each of={orderedRevisions()} key={(r) => r.revId}>
                {(rev) => {
                  const isHead = () => rev().revId === props.headRevId;
                  const isExpanded = () => expandedRevId() === rev().revId;
                  const actor = () => actorBadgeProps(rev().actor);
                  const diff = (): SlideRevisionDiffResult | null => {
                    const p = rev().parentRevId;
                    return p ? (props.diffs[diffCacheKey(p, rev().revId)] ?? null) : null;
                  };
                  const hasDiffContent = () => {
                    const d = diff();
                    return Boolean(d && (d.addedSlides.length > 0 || d.removedSlides.length > 0 || d.changedSlides.length > 0));
                  };

                  return (
                    <View testID={`slide-history-item-${rev().revId}`} style={{ borderBottomWidth: 1, borderBottomColor: palette().border, paddingBottom: SPACE.sm, gap: SPACE.xs }}>
                      <PressableRow
                        testID={`slide-history-row-${rev().revId}`}
                        selected={isExpanded()}
                        onPress={() => toggleExpand(rev())}
                        style={{ paddingHorizontal: SPACE.sm, paddingVertical: SPACE.sm, borderRadius: RADIUS.control }}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
                          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.xs }}>
                            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs }}>
                              <MetaTag testID={`slide-history-actor-${rev().revId}`} tone={actor().tone}>{actor().label}</MetaTag>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkMuted }}>
                                {rev().revId}
                              </Text>
                              <If when={isHead()}>
                                <MetaTag testID={`slide-history-head-${rev().revId}`} tone="accent">{st("history.head")}</MetaTag>
                              </If>
                              <If when={Boolean(rev().checkpointLabel)}>
                                <MetaTag testID={`slide-history-milestone-${rev().revId}`} tone="warn">{rev().checkpointLabel ?? ""}</MetaTag>
                              </If>
                            </View>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                              {formatRevisionTime(rev().createdAt)}
                            </Text>
                          </View>

                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink }}>{rev().summary}</Text>

                          <If when={rev().touchedSlides.length > 0}>
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                              <Each of={rev().touchedSlides} key={(s) => s}>{(slideId) => <MetaTag>{slideId()}</MetaTag>}</Each>
                            </View>
                          </If>
                        </View>
                      </PressableRow>

                      <If when={isExpanded()}>
                        <View testID={`slide-history-detail-${rev().revId}`} style={{ marginHorizontal: SPACE.sm, padding: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.sm }}>
                          <If when={!rev().parentRevId}>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("history.diffBaseline")}</Text>
                          </If>
                          <If when={Boolean(rev().parentRevId) && props.diffLoadingRev === rev().revId}>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("history.diffLoading")}</Text>
                          </If>
                          <If when={Boolean(diff()) && !hasDiffContent()}>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("history.diffEmpty")}</Text>
                          </If>
                          <If when={hasDiffContent()}>
                            <View style={{ gap: SPACE.xs }}>
                              <If when={(diff()?.addedSlides.length ?? 0) > 0}>
                                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok }}>
                                  {st("history.diffAdded", { slides: (diff()?.addedSlides ?? []).join(", ") })}
                                </Text>
                              </If>
                              <If when={(diff()?.removedSlides.length ?? 0) > 0}>
                                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>
                                  {st("history.diffRemoved", { slides: (diff()?.removedSlides ?? []).join(", ") })}
                                </Text>
                              </If>
                              <Each of={diff()?.changedSlides ?? []} key={(c) => c.slideId}>
                                {(ch) => (
                                  <View style={{ gap: SPACE.xxs }}>
                                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().ink }}>
                                      {st("history.diffChanged", { slide: ch().slideId, count: ch().elementDiffs.length })}
                                      {ch().notesChanged ? ` · ${st("history.diffNotes")}` : ""}
                                    </Text>
                                    <Each of={ch().elementDiffs.slice(0, 6)} key={(e) => `${e.id}:${e.change}`}>
                                      {(ed) => (
                                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkMuted }}>
                                          {`${ed().id} (${formatSlideElementChangeLabel(ed().change)})`}
                                        </Text>
                                      )}
                                    </Each>
                                  </View>
                                )}
                              </Each>
                            </View>
                          </If>

                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
                            <V2Button testID={`slide-history-rollback-slide-${rev().revId}`} variant="secondary" size="xs" disabled={props.busy || isHead()} onPress={() => props.onRollback(rev().revId, "slide")}>
                              {st("history.rollbackSlide")}
                            </V2Button>
                            <V2Button testID={`slide-history-rollback-deck-${rev().revId}`} variant="ghost" size="xs" disabled={props.busy || isHead()} onPress={() => props.onRollback(rev().revId, "deck")}>
                              {st("history.rollbackDeck")}
                            </V2Button>
                          </View>
                        </View>
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </ScrollArea>
      </View>
    </EditorialSheet>
  );
}
