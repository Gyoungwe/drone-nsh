import type { LiteratureRecord } from "../../client";
import type { LiteratureDragPayload } from "../../lib/literature-drag";
import { hasValidPaperYear } from "./bibtex";
import { cleanLiteratureTitle } from "./text-clean";

/** Maps a LiteratureRecord into a normalized drag payload for in-app drag-to-composer. */
export function toLiteratureDragPayload(rec: LiteratureRecord): LiteratureDragPayload {
  const title = cleanLiteratureTitle(rec.title) || rec.title.trim() || rec.id;
  const pdfPath = rec.managedPath || rec.previewPath || rec.sourcePath || undefined;
  return {
    id: rec.id,
    title,
    ...(rec.authors?.trim() ? { authors: rec.authors.trim() } : {}),
    ...(hasValidPaperYear(rec.year) ? { year: rec.year } : {}),
    ...(rec.doi?.trim() ? { doi: rec.doi.trim() } : {}),
    ...(pdfPath?.trim() ? { pdfPath: pdfPath.trim() } : {}),
  };
}
