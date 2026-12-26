import { Storage } from "nsh";
import type {
  CreateLiteratureAnnotationInput,
  DroneClient,
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureExportAnnotationsOptions,
  LiteratureRecord,
  LiteratureSaveExcerptResult,
  UpdateLiteratureAnnotationPatch,
} from "../../client";
import { LITERATURE_ANNOTATION_STYLES } from "../../theme";
import { computeAnnotationSortIndex } from "./reader-webview-annotations";

export const ANNOTATION_COLORS: readonly LiteratureAnnotationColor[] = [
  "yellow",
  "green",
  "blue",
  "pink",
  "purple",
] as const;

export const ANNOTATION_COLOR_STYLE: Record<
  LiteratureAnnotationColor,
  {
    readonly dot: string;
    readonly fill: string;
    readonly softBg: string;
    readonly underline: string;
    readonly border: string;
  }
> = LITERATURE_ANNOTATION_STYLES;

const STORAGE_PREFIX = "drone.literature.annotations.";

function storageKey(paperId: string): string {
  return `${STORAGE_PREFIX}${paperId}`;
}

function normalizeAnnotation(raw: LiteratureAnnotation): LiteratureAnnotation {
  const comment = raw.comment ?? raw.note;
  return {
    ...raw,
    sortIndex: raw.sortIndex || computeAnnotationSortIndex(raw.page, raw.rects),
    ...(comment !== undefined ? { comment, note: comment } : {}),
  };
}

export function sortAnnotations(list: readonly LiteratureAnnotation[]): LiteratureAnnotation[] {
  return list
    .map(normalizeAnnotation)
    .sort(
      (a, b) =>
        a.sortIndex.localeCompare(b.sortIndex) ||
        a.page - b.page ||
        a.createdAt - b.createdAt,
    );
}

async function readOrphanLocalAnnotations(paperId: string): Promise<LiteratureAnnotation[]> {
  try {
    const raw = await Storage.getItem(storageKey(paperId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is LiteratureAnnotation =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as LiteratureAnnotation).id === "string" &&
          (item as LiteratureAnnotation).id.startsWith("ann-local-") &&
          typeof (item as LiteratureAnnotation).page === "number",
      )
      .map(normalizeAnnotation);
  } catch {
    return [];
  }
}

async function clearLocalAnnotationsKey(paperId: string): Promise<void> {
  try {
    await Storage.removeItem(storageKey(paperId));
  } catch {
    try {
      await Storage.setItem(storageKey(paperId), "[]");
    } catch {
      // Ignore storage cleanup error
    }
  }
}

/**
 * Loads annotations from backend as single source of truth.
 * If legacy orphan `ann-local-*` records exist in local Storage, migrates them
 * once to the backend and clears the local key ONLY after successful migration.
 */
export async function loadPaperAnnotations(
  client: DroneClient,
  paperId: string,
): Promise<LiteratureAnnotation[]> {
  const listFn = client.literature.annotations?.list ?? client.literature.listAnnotations;
  if (!listFn) return [];
  const remote = sortAnnotations(await listFn(paperId));

  const orphans = await readOrphanLocalAnnotations(paperId);
  if (orphans.length === 0) return remote;

  const merged = [...remote];
  let allMigrated = true;
  for (const orphan of orphans) {
    const duplicate = merged.some(
      (item) =>
        item.page === orphan.page &&
        item.kind === orphan.kind &&
        item.quote === orphan.quote &&
        (item.comment ?? item.note ?? "") === (orphan.comment ?? orphan.note ?? ""),
    );
    if (duplicate) continue;
    try {
      const saved = await createPaperAnnotation(client, paperId, {
        page: orphan.page,
        kind: orphan.kind,
        color: orphan.color,
        ...(orphan.rects ? { rects: orphan.rects } : {}),
        quote: orphan.quote,
        ...(orphan.comment ?? orphan.note ? { comment: orphan.comment ?? orphan.note } : {}),
      });
      merged.push(saved);
    } catch {
      allMigrated = false;
    }
  }
  if (allMigrated) {
    await clearLocalAnnotationsKey(paperId);
  }
  return sortAnnotations(merged);
}

/**
 * Creates an annotation on the backend (throws on failure; never silently swallows).
 */
export async function createPaperAnnotation(
  client: DroneClient,
  paperId: string,
  input: CreateLiteratureAnnotationInput,
): Promise<LiteratureAnnotation> {
  if (client.literature.annotations?.create) {
    const saved = await client.literature.annotations.create(paperId, input);
    return normalizeAnnotation(saved);
  }
  if (client.literature.saveAnnotation) {
    const saved = await client.literature.saveAnnotation(paperId, {
      paperId,
      page: input.page,
      kind: input.kind,
      color: input.color,
      ...(input.rects ? { rects: input.rects } : {}),
      quote: input.quote ?? "",
      ...(input.comment !== undefined ? { comment: input.comment, note: input.comment } : input.note !== undefined ? { comment: input.note, note: input.note } : {}),
    });
    return normalizeAnnotation(saved);
  }
  throw new Error("Annotations backend API is unavailable");
}

/**
 * Updates an annotation on the backend (throws on failure; never silently swallows).
 */
export async function updatePaperAnnotation(
  client: DroneClient,
  paperId: string,
  existing: LiteratureAnnotation,
  patch: UpdateLiteratureAnnotationPatch,
): Promise<LiteratureAnnotation> {
  if (client.literature.annotations?.update) {
    const saved = await client.literature.annotations.update(paperId, existing.id, patch);
    return normalizeAnnotation(saved);
  }
  if (client.literature.saveAnnotation) {
    const comment = patch.comment !== undefined ? patch.comment : patch.note !== undefined ? patch.note : (existing.comment ?? existing.note);
    const saved = await client.literature.saveAnnotation(paperId, {
      id: existing.id,
      paperId,
      page: patch.page ?? existing.page,
      kind: patch.kind ?? existing.kind,
      color: patch.color ?? existing.color,
      ...(patch.rects !== undefined ? { rects: patch.rects } : existing.rects ? { rects: existing.rects } : {}),
      quote: patch.quote ?? existing.quote,
      ...(comment !== undefined ? { comment, note: comment } : {}),
    });
    return normalizeAnnotation(saved);
  }
  throw new Error("Annotations backend API is unavailable");
}

/**
 * Deletes an annotation on the backend (throws on failure).
 */
export async function deletePaperAnnotation(
  client: DroneClient,
  paperId: string,
  annotationId: string,
): Promise<void> {
  if (client.literature.annotations?.delete) {
    await client.literature.annotations.delete(paperId, annotationId);
    return;
  }
  if (client.literature.deleteAnnotation) {
    await client.literature.deleteAnnotation(paperId, annotationId);
    return;
  }
  throw new Error("Annotations backend API is unavailable");
}

/**
 * Exports annotations to Knowledge Vault via `literature.annotations.exportToVault`
 * (falling back to `saveExcerptToVault`).
 */
export async function exportPaperAnnotationsToVault(
  client: DroneClient,
  paper: LiteratureRecord,
  annotations: readonly LiteratureAnnotation[],
  options?: LiteratureExportAnnotationsOptions,
): Promise<LiteratureSaveExcerptResult> {
  if (client.literature.annotations?.exportToVault) {
    return client.literature.annotations.exportToVault(paper.id, options);
  }
  if (client.literature.saveExcerptToVault) {
    return client.literature.saveExcerptToVault(paper.id, {
      title: `${paper.title} · Notes`,
      page: paper.lastPage ?? 1,
      qaSummary: formatAnnotationsMarkdown(paper, annotations),
      tags: ["literature", "annotations", ...(paper.category ? [paper.category] : [])],
    });
  }
  throw new Error("Knowledge Vault export is unavailable");
}

export function formatAnnotationsMarkdown(
  paper: LiteratureRecord,
  annotations: readonly LiteratureAnnotation[],
): string {
  const sorted = sortAnnotations(annotations);
  const lines: string[] = [`# ${paper.title} · Reading Notes`, ""];
  for (const ann of sorted) {
    const kindLabel =
      ann.kind === "highlight"
        ? "Highlight"
        : ann.kind === "area"
          ? "Area"
          : ann.kind === "underline"
            ? "Underline"
            : ann.kind === "note"
              ? "Note"
              : "Bookmark";
    lines.push(`### p.${ann.page} · ${kindLabel} (${ann.color})`);
    if (ann.quote.trim()) lines.push(`> ${ann.quote.trim()}`);
    const body = (ann.comment ?? ann.note ?? "").trim();
    if (body) {
      lines.push("");
      lines.push(body);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}
