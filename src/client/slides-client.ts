import type {
  CreateSlideDeckInput,
  SlideActionKind,
  SlideDeckRecord,
  SlideDeckSnapshot,
  SlideDeckUpdatedEvent,
  SlideImportTemplateInput,
  SlidePagePreviewResult,
  SlideRuntimeInstallInput,
  SlideRuntimeProgressEvent,
  SlideRuntimeStatus,
  SlideTemplateInfo,
} from "./protocol.generated";
import type { DroneClient, DroneEvent } from "./types";

export interface DroneSlidesClient {
  getRuntimeStatus(): Promise<SlideRuntimeStatus>;
  installRuntime(input?: SlideRuntimeInstallInput): Promise<SlideRuntimeStatus>;
  upgradeRuntime(input?: SlideRuntimeInstallInput): Promise<SlideRuntimeStatus>;
  listTemplates(): Promise<SlideTemplateInfo[]>;
  importTemplate(input?: SlideImportTemplateInput): Promise<SlideTemplateInfo>;
  listDecks(input?: { readonly projectCwd?: string; readonly includeArchived?: boolean }): Promise<SlideDeckRecord[]>;
  createDeck(input: CreateSlideDeckInput): Promise<{ readonly deck: SlideDeckRecord; readonly initialPrompt?: string }>;
  updateDeck(input: { readonly deckId: string; readonly title?: string; readonly archived?: boolean; readonly templateId?: string }): Promise<SlideDeckRecord>;
  getDeckSnapshot(input: { readonly deckId: string; readonly watch?: boolean }): Promise<SlideDeckSnapshot>;
  unwatchDeck(input?: { readonly deckId?: string }): Promise<{ readonly ok: true }>;
  readSlidePreview(input: { readonly deckId: string; readonly index: number }): Promise<SlidePagePreviewResult>;
  readSlideThumbnail(input: { readonly deckId: string; readonly index: number }): Promise<{ readonly dataUrl: string | null; readonly fallbackTitle: string }>;
  saveSlideNote(input: { readonly deckId: string; readonly index: number; readonly content: string }): Promise<{ readonly saved: true; readonly relativePath: string }>;
  openPptx(input: { readonly deckId: string; readonly relativePath?: string; readonly revealOnly?: boolean }): Promise<{ readonly ok: true; readonly path: string }>;
  buildActionPrompt(input: { readonly deckId: string; readonly action: SlideActionKind; readonly slideIndex?: number; readonly templateId?: string }): Promise<{ readonly prompt: string }>;
}

function assertNonEmptyId(value: string, label: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw new Error(`Invalid ${label}`);
  return trimmed;
}

function assertSlideIndex(index: number): number {
  if (!Number.isInteger(index) || index < 1) throw new Error("Invalid slide index");
  return index;
}

/** Remove internal transport/runtime jargon before showing errors in Slide Studio UI. */
export function sanitizeSlideError(error: unknown, fallback = "操作未能完成，请稍后重试"): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (!firstLine) return fallback;
  const cleaned = firstLine
    .replace(/\b(?:nsh|nshm|stdio|rpc|sqlite|flask|venv|uv|ast|pi-fastbrain|node)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}

export function createSlidesRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): DroneSlidesClient {
  const call = <T>(method: string, args: unknown[]): Promise<T> =>
    invoke<T>(method, args).catch((err) => {
      throw new Error(sanitizeSlideError(err));
    });
  return {
    getRuntimeStatus: () => call("slides.getRuntimeStatus", []),
    installRuntime: (input) => call("slides.installRuntime", input ? [input] : []),
    upgradeRuntime: (input) => call("slides.upgradeRuntime", input ? [input] : []),
    listTemplates: () => call("slides.listTemplates", []),
    importTemplate: (input) => call("slides.importTemplate", input ? [input] : []),
    listDecks: (input) => call("slides.listDecks", input ? [input] : []),
    createDeck: (input) => {
      const title = assertNonEmptyId(input.title, "deck title");
      return call("slides.createDeck", [{ ...input, title }]);
    },
    updateDeck: (input) => call("slides.updateDeck", [{ ...input, deckId: assertNonEmptyId(input.deckId, "deckId") }]),
    getDeckSnapshot: (input) => call("slides.getDeckSnapshot", [{ ...input, deckId: assertNonEmptyId(input.deckId, "deckId") }]),
    unwatchDeck: (input) => call("slides.unwatchDeck", input ? [input] : []),
    readSlidePreview: (input) => call("slides.readSlidePreview", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), index: assertSlideIndex(input.index) }]),
    readSlideThumbnail: (input) => call("slides.readSlideThumbnail", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), index: assertSlideIndex(input.index) }]),
    saveSlideNote: (input) => call("slides.saveSlideNote", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), index: assertSlideIndex(input.index), content: String(input.content ?? "") }]),
    openPptx: (input) => call("slides.openPptx", [{ ...input, deckId: assertNonEmptyId(input.deckId, "deckId") }]),
    buildActionPrompt: (input) => call("slides.buildActionPrompt", [{ ...input, deckId: assertNonEmptyId(input.deckId, "deckId") }]),
  };
}

export function isSlideDeckUpdatedEvent(event: DroneEvent): event is SlideDeckUpdatedEvent {
  return event.type === "slide_deck_updated";
}

export function isSlideRuntimeProgressEvent(event: DroneEvent): event is SlideRuntimeProgressEvent {
  return event.type === "slide_runtime_progress";
}

export function subscribeSlideDeckUpdated(
  client: DroneClient,
  listener: (event: SlideDeckUpdatedEvent) => void,
): () => void {
  return client.events.subscribe((event) => {
    if (isSlideDeckUpdatedEvent(event)) listener(event);
  });
}

export function subscribeSlideRuntimeProgress(
  client: DroneClient,
  listener: (event: SlideRuntimeProgressEvent) => void,
): () => void {
  return client.events.subscribe((event) => {
    if (isSlideRuntimeProgressEvent(event)) listener(event);
  });
}
