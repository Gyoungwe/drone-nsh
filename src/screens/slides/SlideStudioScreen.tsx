import { cleanup, effect, signal, View, type MouseEvent, type PressEvent } from "nsh";
import {
  consumePendingSlideDraft,
  pendingSlideDraft,
  registerSlideStudioNavigator,
  type PendingSlideDraft,
} from "../../app/slide-studio-linkage";
import type { DroneClient, ModelInfo, ProjectSpace, SessionSummary } from "../../client";
import type { InsectId } from "../../theme";
import { palette } from "../../theme";
import { ConversationScreen, type AttachmentChipItem } from "../conversation";
import { SlideCanvasStage } from "./SlideCanvasStage";
import { SlideDeckGallery } from "./SlideDeckGallery";
import { SlideNewDeckModal } from "./SlideNewDeckModal";
import { SlideNotesDrawer } from "./SlideNotesDrawer";
import { SlideOnboardingView } from "./SlideOnboardingView";
import { SlideThumbnailRail } from "./SlideThumbnailRail";
import { createSlideDeckState } from "./use-slide-deck-state";

export interface SlideStudioScreenProps {
  readonly client: DroneClient;
  readonly active: boolean;
  readonly stageWidth?: number;
  readonly projects?: readonly ProjectSpace[];
  readonly sessions?: readonly SessionSummary[];
  readonly activeProject?: ProjectSpace | null;
  readonly activeSessionId?: string | null;
  readonly models?: readonly ModelInfo[];
  readonly selectedModelId?: string;
  readonly onSelectModel?: (modelId: string) => void;
  readonly selectedBot?: InsectId;
  readonly onSelectBot?: (botId: InsectId) => void;
  readonly onOpenAttachment?: (attachment: AttachmentChipItem) => void;
  readonly onOpenSlidesRoute?: () => void;
  readonly testID?: string;
}

const MIN_CHAT_WIDTH = 320;
const MAX_CHAT_WIDTH = 520;
const DEFAULT_CHAT_WIDTH = 380;

/**
 * Top-level Slide Studio screen orchestrating:
 * - State A: SlideOnboardingView (engine not installed)
 * - State B: SlideDeckGallery + SlideNewDeckModal (deck list & creation)
 * - State C: Three-pane studio (ThumbnailRail + CanvasStage/NotesDrawer + ConversationScreen)
 */
export function SlideStudioScreen(props: SlideStudioScreenProps) {
  const state = createSlideDeckState({
    client: () => props.client,
    active: () => props.active,
  });

  const newDeckModalOpen = signal(false);
  const modalDraft = signal<PendingSlideDraft | null>(null);
  const chatWidth = signal(DEFAULT_CHAT_WIDTH);

  let resizeStartX: number | null = null;
  let resizeStartWidth = DEFAULT_CHAT_WIDTH;

  effect(() => {
    if (!props.onOpenSlidesRoute) return;
    const unregister = registerSlideStudioNavigator({
      openSlidesRoute: props.onOpenSlidesRoute,
      getActiveContext: () => {
        const sid = props.activeSessionId ?? null;
        const sess = sid ? props.sessions?.find((s) => s.id === sid) : undefined;
        return {
          projectId: props.activeProject?.id,
          projectName: props.activeProject?.name,
          projectCwd: props.activeProject?.cwd ?? sess?.cwd,
          sessionId: sid,
          sessionTitle: sess?.title,
        };
      },
    });
    cleanup(unregister);
  });

  // Consume PendingSlideDraft once engine is installed; hold it on State A while installing.
  effect(() => {
    const draft = pendingSlideDraft();
    const rt = state.runtime();
    if (!props.active || !draft || !rt?.installed) return;
    const consumed = consumePendingSlideDraft(draft.seq);
    if (!consumed) return;
    modalDraft.set(consumed);
    if (state.activeDeckId()) state.closeDeck();
    newDeckModalOpen.set(true);
  });

  const isNarrow = () => (props.stageWidth ?? 1280) < 1080;

  const handleResizeDown = (ev: PressEvent) => {
    resizeStartX = ev.pagePosition.x;
    resizeStartWidth = chatWidth();
  };

  const handleResizeMove = (ev: MouseEvent) => {
    if (resizeStartX === null) return;
    const delta = resizeStartX - ev.pagePosition.x;
    chatWidth.set(Math.max(MIN_CHAT_WIDTH, Math.min(MAX_CHAT_WIDTH, Math.round(resizeStartWidth + delta))));
  };

  const handleResizeUp = () => {
    resizeStartX = null;
  };

  const isInstalled = () => Boolean(state.runtime()?.installed);
  const activeSnap = () => state.snapshot();

  return (
    <View testID={props.testID ?? "screen-slides"} style={{ flex: 1, minHeight: 0, backgroundColor: palette().canvas }}>
      <If when={state.runtime() !== null && !isInstalled()}>
        <SlideOnboardingView
          installing={state.installing()}
          progress={state.progress()}
          error={state.error()}
          pendingDraft={pendingSlideDraft()}
          onInstall={() => void state.installRuntime()}
        />
      </If>

      <If when={isInstalled() && !state.activeDeckId()}>
        <SlideDeckGallery
          decks={state.decks()}
          coverUrls={state.coverUrls()}
          pageCounts={state.pageCounts()}
          runtime={state.runtime()}
          templates={state.templates()}
          upgrading={state.upgrading()}
          error={state.error()}
          stageWidth={props.stageWidth}
          onOpenDeck={(id) => void state.openDeck(id)}
          onOpenNewDeck={() => {
            modalDraft.set(null);
            newDeckModalOpen.set(true);
          }}
          onRenameDeck={(id, title) => state.renameDeck(id, title)}
          onRevealDeck={(id) => void state.openPptx(true, id)}
          onArchiveDeck={(id) => state.archiveDeck(id)}
          onCheckUpdates={() => void state.loadRuntimeAndCatalog()}
          onUpgradeRuntime={() => void state.upgradeRuntime()}
          onImportTemplate={() => void state.importTemplate()}
        />
      </If>

      <If when={isInstalled() && Boolean(state.activeDeckId()) && activeSnap() !== null}>
        <View
          testID="slide-studio-workbench"
          style={{
            flex: 1,
            minHeight: 0,
            flexDirection: isNarrow() ? "column" : "row",
          }}
        >
          <SlideThumbnailRail
            slides={activeSnap()!.slides}
            currentIndex={state.currentIndex()}
            thumbnails={state.thumbnails()}
            compact={isNarrow()}
            onSelectSlide={state.selectSlide}
          />

          <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <SlideCanvasStage
              client={props.client}
              snapshot={activeSnap()!}
              preview={state.preview()}
              currentIndex={state.currentIndex()}
              active={props.active}
              exporting={state.exporting()}
              onBack={state.closeDeck}
              onStepSlide={state.stepSlide}
              onExportPptx={() => void state.exportPptx()}
              onOpenPptx={(revealOnly) => void state.openPptx(Boolean(revealOnly))}
            />

            <If when={activeSnap()!.slides.length > 0}>
              <SlideNotesDrawer
                slideIndex={state.currentIndex()}
                value={state.noteDraft()}
                saving={state.noteSaving()}
                saved={state.noteSaved()}
                onChange={(v) => {
                  state.noteDraft.set(v);
                  state.noteSaved.set(false);
                }}
                onSave={() => void state.saveSlideNote()}
              />
            </If>
          </View>

          <If when={!isNarrow()}>
            <View
              testID="slide-chat-resize-handle"
              onPressDown={handleResizeDown}
              onMouseMove={handleResizeMove}
              onMouseUp={handleResizeUp}
              style={{
                width: 4,
                flexShrink: 0,
                backgroundColor: palette().border,
              }}
            />
          </If>

          <View
            testID="slide-studio-chat-pane"
            style={
              isNarrow()
                ? {
                    height: 300,
                    borderTopWidth: 1,
                    borderTopColor: palette().border,
                  }
                : {
                    width: chatWidth(),
                    flexShrink: 0,
                    minHeight: 0,
                  }
            }
          >
            <ConversationScreen
              testID="slide-studio-conversation"
              client={props.client}
              sessionId={activeSnap()!.deck.sessionId}
              project={activeSnap()!.deck.projectName ?? activeSnap()!.deck.title}
              workspacePath={activeSnap()!.deck.workspaceCwd}
              active={props.active}
              focused={props.active}
              models={props.models}
              selectedModelId={props.selectedModelId}
              onSelectModel={props.onSelectModel}
              selectedBot={props.selectedBot}
              onSelectBot={props.onSelectBot}
              onOpenAttachment={props.onOpenAttachment}
            />
          </View>
        </View>
      </If>

      <SlideNewDeckModal
        open={newDeckModalOpen()}
        client={props.client}
        projects={props.projects ?? []}
        templates={state.templates()}
        pendingDraft={modalDraft()}
        creating={state.creatingDeck()}
        onClose={() => {
          newDeckModalOpen.set(false);
          modalDraft.set(null);
        }}
        onImportTemplate={() => state.importTemplate()}
        onCreate={async (input) => {
          const created = await state.createDeck(input);
          if (created) {
            newDeckModalOpen.set(false);
            modalDraft.set(null);
          }
        }}
      />
    </View>
  );
}
