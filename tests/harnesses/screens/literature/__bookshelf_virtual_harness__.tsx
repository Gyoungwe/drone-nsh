import { mount, signal, Text, View } from "nsh";
import type { LiteratureRecord } from "../../../../src/client";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { LiteratureBookshelf } from "../../../../src/screens/literature/LiteratureBookshelf";

function makePaper(index: number): LiteratureRecord {
  const num = String(index + 1).padStart(3, "0");
  return {
    id: `zotero-${num}`,
    title: `Zotero Study ${num}: Spatial Transcriptomics Atlas`,
    authors: `Author ${num} et al.`,
    journal: index % 2 === 0 ? "Nature" : "Cell",
    year: 2020 + (index % 7),
    doi: `10.1038/s41586-026-${num}`,
    verification: index % 3 === 0 ? "verified" : "pending",
    category: "单细胞与空间转录组",
    abstractZh: "",
    abstractEn: `High-resolution profiling for sample ${num}.`,
    previewKind: "html",
    previewPath: `https://doi.org/10.1038/s41586-026-${num}`,
    pageCount: 14,
    lastPage: (index % 14) + 1,
  };
}

const PAPERS_513: LiteratureRecord[] = Array.from({ length: 513 }, (_, i) => makePaper(i));

export default function BookshelfVirtualHarness() {
  applyDroneTheme();
  const selectedId = signal<string | null>(null);
  const checkedIds = signal<ReadonlySet<string>>(new Set());
  const previewedId = signal<string>("");
  const askedId = signal<string>("");

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 12, gap: 8 }}>
      <Text testID="harness-status">
        {`selected:${selectedId() ?? "none"}|preview:${previewedId()}|ask:${askedId()}|checked:${checkedIds().size}`}
      </Text>
      <LiteratureBookshelf
        records={PAPERS_513}
        selectedId={selectedId()}
        checkedIds={checkedIds()}
        stageWidth={1080}
        onSelect={(rec) => selectedId.set(rec.id)}
        onToggleCheck={(id) => {
          const next = new Set(checkedIds());
          if (next.has(id)) next.delete(id);
          else next.add(id);
          checkedIds.set(next);
        }}
        onOpenPreview={(rec) => previewedId.set(rec.id)}
        onOpenAsk={(rec) => askedId.set(rec.id)}
      />
    </View>
  );
}

mount(BookshelfVirtualHarness);
