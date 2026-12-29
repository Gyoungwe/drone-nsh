import { Image, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { SlideDeckRecord, SlideRuntimeStatus, SlideTemplateInfo } from "../../client/protocol.generated";
import { language } from "../../i18n";
import {
  EditorialModal,
  EmptyState,
  fieldStyle,
  FilterPillGroup,
  InlineBanner,
  inputFocusStyle,
  MetaTag,
  PressableRow,
  UiIcon,
  V2Button,
} from "../../primitives";
import { editorialTitleStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { SlideEngineSettingsModal } from "./SlideEngineSettingsModal";
import { st } from "./slide-strings";

export type SlideGalleryFilter = "all" | "project-bound" | "standalone";

export interface SlideDeckGalleryProps {
  readonly decks: readonly SlideDeckRecord[];
  readonly coverUrls?: Readonly<Record<string, string | null>>;
  readonly pageCounts?: Readonly<Record<string, number>>;
  readonly runtime: SlideRuntimeStatus | null;
  readonly templates: readonly SlideTemplateInfo[];
  readonly upgrading: boolean;
  readonly error: string | null;
  readonly stageWidth?: number;
  readonly onOpenDeck: (deckId: string) => void;
  readonly onOpenNewDeck: () => void;
  readonly onRenameDeck: (deckId: string, title: string) => Promise<void> | void;
  readonly onRevealDeck: (deckId: string) => void;
  readonly onArchiveDeck: (deckId: string) => Promise<void> | void;
  readonly onCheckUpdates: () => void;
  readonly onUpgradeRuntime: () => void;
  readonly onImportTemplate: () => void;
  readonly testID?: string;
}

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  const zh = language() === "zh";
  if (diffMin < 1) return zh ? "刚刚" : "Just now";
  if (diffMin < 60) return zh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return zh ? `${diffHr} 小时前` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return zh ? `${diffDay} 天前` : `${diffDay}d ago`;
}

/**
 * State B: Slide Studio deck gallery with binding filter pills, engine settings modal,
 * and adaptive 2-3 column Warm Alabaster deck cards.
 */
export function SlideDeckGallery(props: SlideDeckGalleryProps) {
  const filter = signal<SlideGalleryFilter>("all");
  const settingsOpen = signal(false);
  const renameTarget = signal<SlideDeckRecord | null>(null);
  const renameDraft = signal("");

  const filteredDecks = () => {
    const mode = filter();
    return props.decks.filter((d) => !d.archived && (mode === "all" || d.bindingMode === mode));
  };

  const columns = () => {
    const w = props.stageWidth ?? 1100;
    if (w >= 1120) return 3;
    if (w >= 680) return 2;
    return 1;
  };

  const cardWidthPercent = (): `${number}%` => {
    const cols = columns();
    if (cols === 3) return "31.5%";
    if (cols === 2) return "48%";
    return "100%";
  };

  const handleConfirmRename = async () => {
    const target = renameTarget();
    const next = renameDraft().trim();
    if (!target || !next) return;
    await props.onRenameDeck(target.id, next);
    renameTarget.set(null);
    renameDraft.set("");
  };

  return (
    <View testID={props.testID ?? "slide-deck-gallery"} style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.md,
          paddingHorizontal: SPACE.xxl,
          paddingTop: SPACE.xl,
          paddingBottom: SPACE.lg,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.md }}>
          <Text testID="slide-gallery-title" style={{ ...editorialTitleStyle("title"), color: palette().ink }}>
            {st("studio.title")}
          </Text>
          <FilterPillGroup
            testID="slide-gallery-filter"
            ariaLabel={st("studio.title")}
            onToggle={(v) => filter.set(v as SlideGalleryFilter)}
            items={[
              { id: "all", testID: "slide-gallery-filter-all", label: st("gallery.filter.all"), count: props.decks.filter((d) => !d.archived).length, active: filter() === "all" },
              { id: "project-bound", testID: "slide-gallery-filter-project-bound", label: st("gallery.filter.project"), count: props.decks.filter((d) => !d.archived && d.bindingMode === "project-bound").length, active: filter() === "project-bound" },
              { id: "standalone", testID: "slide-gallery-filter-standalone", label: st("gallery.filter.standalone"), count: props.decks.filter((d) => !d.archived && d.bindingMode === "standalone").length, active: filter() === "standalone" },
            ]}
          />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="slide-engine-settings-btn"
            variant="ghost"
            size="sm"
            icon="sliders"
            onPress={() => settingsOpen.set(true)}
          >
            {st("gallery.engineSettings")}
          </V2Button>
          <V2Button testID="slide-new-deck-btn" variant="primary" size="sm" onPress={props.onOpenNewDeck}>
            {st("gallery.newDeck")}
          </V2Button>
        </View>
      </View>

      <Scroll
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: 24, paddingVertical: 20, gap: 16 }}
      >
        <If when={Boolean(props.error)}>
          <InlineBanner testID="slide-gallery-error" tone="err" title={props.error ?? ""} />
        </If>

        <If
          when={filteredDecks().length > 0}
          else={
            <EmptyState
              testID="slide-gallery-empty"
              title={st("gallery.emptyTitle")}
              hint={st("gallery.emptyHint")}
              action={
                <View style={{ marginTop: 8 }}>
                  <V2Button testID="slide-empty-new-btn" variant="primary" size="sm" onPress={props.onOpenNewDeck}>
                    {st("gallery.newDeck")}
                  </V2Button>
                </View>
              }
            />
          }
        >
          <View
            testID="slide-gallery-grid"
            style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "stretch" }}
          >
            <Each of={filteredDecks()} key={(d) => d.id}>
              {(deck) => {
                const cover = () => props.coverUrls?.[deck().id] ?? null;
                const count = () => props.pageCounts?.[deck().id];
                const badgeText = () =>
                  deck().bindingMode === "project-bound"
                    ? st("gallery.badge.project", { name: deck().projectName || deck().slug })
                    : st("gallery.badge.standalone");
                return (
                  <View
                    testID={`slide-deck-card-${deck().id}`}
                    style={{
                      width: cardWidthPercent(),
                      minWidth: 240,
                      backgroundColor: palette().surface,
                      borderWidth: 1,
                      borderColor: palette().border,
                      borderRadius: RADIUS.panel,
                      overflow: "hidden",
                      justifyContent: "space-between",
                    }}
                  >
                    <PressableRow
                      testID={`slide-deck-open-${deck().id}`}
                      onPress={() => props.onOpenDeck(deck().id)}
                      style={{ padding: 0, borderRadius: 0, flexDirection: "column", alignItems: "stretch", flexGrow: 1 }}
                    >
                      <View
                        style={{
                          width: "100%",
                          height: 144,
                          backgroundColor: cover() ? palette().canvas : palette().surfaceSubtle,
                          borderBottomWidth: 1,
                          borderBottomColor: palette().border,
                          alignItems: "center",
                          justifyContent: "center",
                          overflow: "hidden",
                        }}
                      >
                        <If
                          when={Boolean(cover())}
                          else={
                            <View style={{ alignItems: "center", gap: SPACE.smOptical }}>
                              <UiIcon name="presentation" size={24} color={palette().inkSubtle} strokeWidth={1.5} />
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.xs,
                                  fontFamily: "monospace",
                                  color: palette().inkSubtle,
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                }}
                              >
                                {deck().aspectRatio}
                              </Text>
                            </View>
                          }
                        >
                          <Image
                            testID={`slide-deck-cover-${deck().id}`}
                            src={cover() ?? ""}
                            style={{ width: "100%", height: "100%", objectFit: "contain" }}
                          />
                        </If>
                      </View>

                      <View style={{ padding: SPACE.md, gap: SPACE.sm }}>
                        {/* Band 1: micro category icon + aspect ratio | quiet RADIUS.tag binding tag */}
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                            <UiIcon name="presentation" size={12} color={palette().inkSubtle} strokeWidth={1.6} />
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.dense,
                                fontFamily: "monospace",
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {deck().aspectRatio}
                            </Text>
                          </View>
                          <MetaTag truncate tone={deck().bindingMode === "project-bound" ? "accent" : "default"}>
                            {badgeText()}
                          </MetaTag>
                        </View>

                        {/* Band 2: crisp deck title */}
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.md,
                            lineHeight: 20,
                            fontWeight: "600",
                            color: palette().ink,
                            numberOfLines: 2,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {deck().title}
                        </Text>
                      </View>
                    </PressableRow>

                    {/* Band 3: bottom 1px hairline + tabular page count & timestamp | quick actions */}
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: SPACE.sm,
                        paddingHorizontal: SPACE.md,
                        paddingVertical: SPACE.sm,
                        borderTopWidth: 1,
                        borderTopColor: palette().border,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                        <If when={typeof count() === "number"}>
                          <Text
                            testID={`slide-deck-pages-${deck().id}`}
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.dense,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              flexShrink: 0,
                            }}
                          >
                            {st("gallery.pagesCount", { count: count() ?? 0 })}
                          </Text>
                        </If>
                        <Text
                          testID={`slide-deck-updated-${deck().id}`}
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.dense,
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                            flexShrink: 1,
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {formatRelativeTime(deck().updatedAt)}
                        </Text>
                      </View>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                        <V2Button
                          testID={`slide-deck-rename-${deck().id}`}
                          variant="ghost"
                          size="xs"
                          iconOnly
                          accessibilityLabel={st("gallery.rename")}
                          onPress={() => {
                            renameDraft.set(deck().title);
                            renameTarget.set(deck());
                          }}
                        >
                          <UiIcon name="pencil" size={13} color={palette().inkMuted} />
                        </V2Button>
                        <V2Button
                          testID={`slide-deck-reveal-${deck().id}`}
                          variant="ghost"
                          size="xs"
                          iconOnly
                          accessibilityLabel={st("gallery.reveal")}
                          onPress={() => props.onRevealDeck(deck().id)}
                        >
                          <UiIcon name="folder-open" size={13} color={palette().inkMuted} />
                        </V2Button>
                        <V2Button
                          testID={`slide-deck-archive-${deck().id}`}
                          variant="ghost"
                          size="xs"
                          iconOnly
                          accessibilityLabel={st("gallery.delete")}
                          onPress={() => void props.onArchiveDeck(deck().id)}
                        >
                          <UiIcon name="archive" size={13} color={palette().inkMuted} />
                        </V2Button>
                      </View>
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </Scroll>

      <SlideEngineSettingsModal
        open={settingsOpen()}
        runtime={props.runtime}
        templates={props.templates}
        upgrading={props.upgrading}
        onClose={() => settingsOpen.set(false)}
        onCheckUpdates={props.onCheckUpdates}
        onUpgradeRuntime={props.onUpgradeRuntime}
        onImportTemplate={props.onImportTemplate}
      />

      <EditorialModal
        testID="slide-rename-deck-modal"
        open={renameTarget() !== null}
        title={st("gallery.renameTitle")}
        size="sm"
        onClose={() => renameTarget.set(null)}
        actions={[
          { id: "cancel", label: st("gallery.cancel"), variant: "ghost", onPress: () => renameTarget.set(null) },
          { id: "save", label: st("gallery.save"), variant: "primary", onPress: () => void handleConfirmRename() },
        ]}
      >
        <Input
          testID="slide-rename-deck-input"
          value={renameDraft()}
          placeholder={st("gallery.renamePlaceholder")}
          onChange={(e) => renameDraft.set(e.value)}
          onSubmit={() => void handleConfirmRename()}
          focusVisibleStyle={inputFocusStyle()}
          style={fieldStyle({ density: "normal", tone: "surface" })}
        />
      </EditorialModal>
    </View>
  );
}
