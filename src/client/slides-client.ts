import type {
  CreateSlideDeckInput,
  SlideActionKind,
  SlideAssetRefInput,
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

function pickDefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out as Partial<T>;
}

function pickAssets(assets?: readonly SlideAssetRefInput[]): SlideAssetRefInput[] | undefined {
  return Array.isArray(assets) ? assets.map((a) => ({ kind: a.kind, label: String(a.label ?? ""), pathOrId: String(a.pathOrId ?? "") })) : undefined;
}

/** Remove internal transport/runtime jargon before showing errors or progress text in Slide Studio UI. */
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
    invoke<T>(method, args).catch((err) => { throw new Error(sanitizeSlideError(err)); });
  return {
    getRuntimeStatus: () => call("slides.getRuntimeStatus", []),
    installRuntime: (input) => call("slides.installRuntime", input ? [pickDefined({ ref: input.ref })] : []),
    upgradeRuntime: (input) => call("slides.upgradeRuntime", input ? [pickDefined({ ref: input.ref })] : []),
    listTemplates: () => call("slides.listTemplates", []),
    importTemplate: (input) => call("slides.importTemplate", input ? [pickDefined({ sourcePath: input.sourcePath })] : []),
    listDecks: (input) => call("slides.listDecks", input ? [pickDefined({ projectCwd: input.projectCwd, includeArchived: input.includeArchived })] : []),
    createDeck: (input) => call("slides.createDeck", [pickDefined({
      title: assertNonEmptyId(input.title, "deck title"),
      prompt: input.prompt,
      bindingMode: input.bindingMode,
      projectId: input.projectId,
      projectCwd: input.projectCwd,
      customDir: input.customDir,
      sourceSessionId: input.sourceSessionId,
      reuseSourceSession: input.reuseSourceSession,
      aspectRatio: input.aspectRatio,
      generationMode: input.generationMode,
      templateId: input.templateId,
      assets: pickAssets(input.assets),
    })]),
    updateDeck: (input) => call("slides.updateDeck", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), title: input.title, archived: input.archived, templateId: input.templateId })]),
    getDeckSnapshot: (input) => call("slides.getDeckSnapshot", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), watch: input.watch })]),
    unwatchDeck: (input) => call("slides.unwatchDeck", input ? [pickDefined({ deckId: input.deckId })] : []),
    readSlidePreview: (input) => call("slides.readSlidePreview", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), index: assertSlideIndex(input.index) }]),
    readSlideThumbnail: (input) => call("slides.readSlideThumbnail", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), index: assertSlideIndex(input.index) }]),
    saveSlideNote: (input) => call("slides.saveSlideNote", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), index: assertSlideIndex(input.index), content: String(input.content ?? "") }]),
    openPptx: (input) => call("slides.openPptx", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), relativePath: input.relativePath, revealOnly: input.revealOnly })]),
    buildActionPrompt: (input) => call("slides.buildActionPrompt", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), action: input.action, slideIndex: input.slideIndex, templateId: input.templateId })]),
  };
}

export function isSlideDeckUpdatedEvent(event: DroneEvent): event is SlideDeckUpdatedEvent {
  return event.type === "slide_deck_updated";
}

export function isSlideRuntimeProgressEvent(event: DroneEvent): event is SlideRuntimeProgressEvent {
  return event.type === "slide_runtime_progress";
}

export function subscribeSlideDeckUpdated(client: DroneClient, listener: (event: SlideDeckUpdatedEvent) => void): () => void {
  return client.events.subscribe((event) => { if (isSlideDeckUpdatedEvent(event)) listener(event); });
}

export function subscribeSlideRuntimeProgress(client: DroneClient, listener: (event: SlideRuntimeProgressEvent) => void): () => void {
  return client.events.subscribe((event) => { if (isSlideRuntimeProgressEvent(event)) listener(event); });
}
