import type { LiteratureRecord } from "../../client";

export type BookshelfColumnCount = 1 | 2 | 3;

export interface PaperShelfRow {
  readonly key: string;
  readonly columns: BookshelfColumnCount;
  readonly items: readonly LiteratureRecord[];
  readonly trailingSpacers: number;
}

/**
 * Resolve responsive bookshelf grid columns from available stage width.
 */
export function resolveBookshelfColumns(stageWidth: number): BookshelfColumnCount {
  if (stageWidth >= 960) return 3;
  if (stageWidth >= 560) return 2;
  return 1;
}

/**
 * Chunk a flat list of literature records into fixed-column virtualized `<List>` rows
 * with deterministic keys and trailing spacer counts for left-aligned final rows.
 */
export function chunkBookshelfRows(
  records: readonly LiteratureRecord[],
  columns: BookshelfColumnCount,
): PaperShelfRow[] {
  if (records.length === 0) return [];
  const rows: PaperShelfRow[] = [];
  for (let i = 0; i < records.length; i += columns) {
    const items = records.slice(i, i + columns);
    rows.push({
      key: `${columns}:${items.map((r) => r.id).join("|")}`,
      columns,
      items,
      trailingSpacers: Math.max(0, columns - items.length),
    });
  }
  return rows;
}
