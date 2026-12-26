import type {
  CreateSlideDeckInput,
  SlideActionKind,
  SlideAssetRefInput,
  SlideDeckRecord,
  SlideDeckSnapshot,
  SlideDeckUpdatedEvent,
  SlideExportNativeParams,
  SlideExportNativeResult,
  SlideImportTemplateInput,
  SlideInspectResult,
  SlideManageSlidesParams,
  SlideMutationResult,
  SlidePagePreviewResult,
  SlidePatchElementsParams,
  SlideRevisionActor,
  SlideRevisionDiffResult,
  SlideRevisionManifest,
  SlideRevisionSummary,
  SlideRollbackParams,
  SlideRuntimeInstallInput,
  SlideRuntimeProgressEvent,
  SlideRuntimeStatus,
  SlideSetLockParams,
  SlideTemplateInfo,
} from "./protocol.generated";
import type { DroneClient, DroneEvent } from "./types";

export interface SlideHistoryListResult {
  readonly headRevId: string;
  readonly undoCursorRevId: string;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly revisions: readonly SlideRevisionSummary[];
  readonly userEditGuards: SlideRevisionManifest["userEditGuards"];
}

export interface SlideLockResult {
  readonly deckId: string;
  readonly slideId: string;
  readonly locked: boolean;
}

export type SlideStructuredErrorCode =
  | "REVISION_CONFLICT"
  | "USER_EDIT_PROTECTED"
  | "SLIDE_LOCKED_BY_USER";

export interface SlideRpcError extends Error {
  readonly code?: SlideStructuredErrorCode;
}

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
  inspectSlide(input: { readonly deckId: string; readonly slideIndex: number }): Promise<SlideInspectResult>;
  listHistory(input: { readonly deckId: string; readonly limit?: number; readonly slideId?: string }): Promise<SlideHistoryListResult>;
  diffRevisions(input: { readonly deckId: string; readonly fromRev: string; readonly toRev: string; readonly slideId?: string }): Promise<SlideRevisionDiffResult>;
  patchElements(input: SlidePatchElementsParams): Promise<SlideMutationResult>;
  manageSlides(input: SlideManageSlidesParams): Promise<SlideMutationResult>;
  undo(input: { readonly deckId: string; readonly expectedHeadRev?: string }): Promise<SlideMutationResult>;
  redo(input: { readonly deckId: string; readonly expectedHeadRev?: string }): Promise<SlideMutationResult>;
  rollback(input: SlideRollbackParams): Promise<SlideMutationResult>;
  checkpoint(input: { readonly deckId: string; readonly label: string; readonly expectedHeadRev?: string; readonly actor?: SlideRevisionActor }): Promise<SlideMutationResult>;
  setSlideLock(input: SlideSetLockParams): Promise<SlideLockResult>;
  exportPptx(input: SlideExportNativeParams): Promise<SlideExportNativeResult>;
}

const STRUCTURED_CODES: readonly SlideStructuredErrorCode[] = [
  "REVISION_CONFLICT",
  "USER_EDIT_PROTECTED",
  "SLIDE_LOCKED_BY_USER",
];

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

/** Extracts a known structured Slide Studio conflict/guard error code if present. */
export function extractSlideErrorCode(error: unknown): SlideStructuredErrorCode | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && (STRUCTURED_CODES as readonly string[]).includes(code)) {
      return code as SlideStructuredErrorCode;
    }
  }
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  for (const code of STRUCTURED_CODES) {
    if (raw.includes(code)) return code;
  }
  return undefined;
}

/** Remove internal transport/runtime jargon before showing errors or progress text in Slide Studio UI. */
export function sanitizeSlideError(error: unknown, fallback = "操作未能完成，请稍后重试"): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return fallback;
  const chosen =
    lines.find((line) => /^(?:Error|SvgNativeConversionError|RuntimeError|ValueError)\s*:/i.test(line))
    ?? lines.find((line) => /\bSvgNativeConversionError\b/i.test(line))
    ?? lines.find((line) => !/^Warning\s*:/i.test(line))
    ?? lines[0]!;
  const cleaned = chosen
    .replace(/\b(?:nsh|nshm|stdio|rpc|sqlite|flask|venv|uv|ast|pi-fastbrain|node)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}

function toSlideRpcError(error: unknown): SlideRpcError {
  const code = extractSlideErrorCode(error);
  const next = new Error(sanitizeSlideError(error)) as SlideRpcError & { code?: SlideStructuredErrorCode };
  if (code) next.code = code;
  return next;
}

export function createSlidesRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): DroneSlidesClient {
  const call = <T>(method: string, args: unknown[]): Promise<T> =>
    invoke<T>(method, args).catch((err) => { throw toSlideRpcError(err); });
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
    inspectSlide: (input) => call("slides.inspectSlide", [{ deckId: assertNonEmptyId(input.deckId, "deckId"), slideIndex: assertSlideIndex(input.slideIndex) }]),
    listHistory: (input) => call("slides.listHistory", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), limit: input.limit, slideId: input.slideId })]),
    diffRevisions: (input) => call("slides.diffRevisions", [pickDefined({
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      fromRev: assertNonEmptyId(input.fromRev, "fromRev"),
      toRev: assertNonEmptyId(input.toRev, "toRev"),
      slideId: input.slideId,
    })]),
    patchElements: (input) => call("slides.patchElements", [pickDefined({
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      slideIndex: assertSlideIndex(input.slideIndex),
      ops: input.ops,
      expectedHeadRev: input.expectedHeadRev,
      acknowledgeUserEditRev: input.acknowledgeUserEditRev,
      summary: input.summary,
      actor: input.actor,
      source: input.source,
    })]),
    manageSlides: (input) => call("slides.manageSlides", [pickDefined({
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      action: input.action,
      expectedHeadRev: input.expectedHeadRev,
      acknowledgeUserEditRev: input.acknowledgeUserEditRev,
      summary: input.summary,
      actor: input.actor,
    })]),
    undo: (input) => call("slides.undo", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), expectedHeadRev: input.expectedHeadRev })]),
    redo: (input) => call("slides.redo", [pickDefined({ deckId: assertNonEmptyId(input.deckId, "deckId"), expectedHeadRev: input.expectedHeadRev })]),
    rollback: (input) => call("slides.rollback", [pickDefined({
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      targetRev: assertNonEmptyId(input.targetRev, "targetRev"),
      scope: input.scope,
      slideIndex: input.slideIndex,
      expectedHeadRev: input.expectedHeadRev,
      acknowledgeUserEditRev: input.acknowledgeUserEditRev,
      summary: input.summary,
      actor: input.actor,
    })]),
    checkpoint: (input) => call("slides.checkpoint", [pickDefined({
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      label: assertNonEmptyId(input.label, "checkpoint label"),
      expectedHeadRev: input.expectedHeadRev,
      actor: input.actor,
    })]),
    setSlideLock: (input) => call("slides.setSlideLock", [{
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      slideIndex: assertSlideIndex(input.slideIndex),
      locked: Boolean(input.locked),
    }]),
    exportPptx: (input) => call("slides.exportPptx", [pickDefined({
      deckId: assertNonEmptyId(input.deckId, "deckId"),
      mode: input.mode,
      nativeChartsAndTables: input.nativeChartsAndTables,
      pptxStructure: input.pptxStructure,
      outputName: input.outputName,
    })]),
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
