import { mount, signal, Text, View } from "nsh";
import { DiffPreviewCard } from "../../../../src/screens/knowledge/DiffPreviewCard";

const BEFORE_RICH = [
  "# scVI Integration Protocol",
  "",
  "- **Latent dims**: `n_latent = 20`",
  "",
  "```python",
  "model = SCVI(adata)",
  "patience = 10",
  "model.train()",
  "```",
  "",
  "| Metric | Threshold |",
  "| --- | --- |",
  "| Recall | 85% |",
].join("\n");

const AFTER_RICH = [
  "# scVI Integration Protocol",
  "",
  "- **Latent dims**: `n_latent = 30`",
  "- **Batch key**: `donor_id`",
  "",
  "```python",
  "model = SCVI(adata)",
  "patience = 20",
  "model.train()",
  "```",
  "",
  "| Metric | Threshold |",
  "| --- | --- |",
  "| Recall | 92% |",
].join("\n");

const UNIFIED_DIFF_SAMPLE = [
  "--- a/protocols/scvi.md",
  "+++ b/protocols/scvi.md",
  "@@ -1,6 +1,7 @@ ## Parameters",
  " # scVI Integration",
  " ",
  "-Use `patience = 10` for baseline.",
  "+Use `patience = 20` for **stable convergence**.",
  "+- Added `batch_key = donor_id`",
  "@@ -18,4 +19,4 @@ ## Code",
  " ```python",
  "-early_stopping_patience = 10",
  "+early_stopping_patience = 20",
  " ```",
].join("\n");

const NEW_DOC_MD = [
  "# Spatial Spot QC",
  "",
  "Filter spots with **n_counts >= 500**.",
  "",
  "- Mitochondrial fraction `< 15%`",
  "- Keep tissue-covered spots only",
].join("\n");

const HUGE_BEFORE = Array.from({ length: 450 }, (_, i) => `line ${i + 1} original`).join("\n");
const HUGE_AFTER = Array.from({ length: 450 }, (_, i) =>
  i % 50 === 0 ? `line ${i + 1} updated` : `line ${i + 1} original`,
).join("\n");

function Harness() {
  const scenario = signal<"rich" | "unified" | "newdoc" | "huge" | "empty">("rich");
  const applied = signal(0);

  const pair = () => {
    switch (scenario()) {
      case "rich":
        return { path: "protocols/scvi.md", before: BEFORE_RICH, after: AFTER_RICH };
      case "unified":
        return { path: "protocols/scvi.md", before: "", after: UNIFIED_DIFF_SAMPLE };
      case "newdoc":
        return { path: "protocols/spatial-qc.md", before: "", after: NEW_DOC_MD };
      case "huge":
        return { path: "protocols/huge.md", before: HUGE_BEFORE, after: HUGE_AFTER };
      case "empty":
        return { path: "protocols/same.md", before: "# Same", after: "# Same" };
    }
  };

  return (
    <View testID="i669-harness" style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Text testID="sc-rich" onPress={() => scenario.set("rich")}>rich</Text>
        <Text testID="sc-unified" onPress={() => scenario.set("unified")}>unified</Text>
        <Text testID="sc-newdoc" onPress={() => scenario.set("newdoc")}>newdoc</Text>
        <Text testID="sc-huge" onPress={() => scenario.set("huge")}>huge</Text>
        <Text testID="sc-empty" onPress={() => scenario.set("empty")}>empty</Text>
        <Text testID="sc-applied">{String(applied())}</Text>
      </View>
      <View style={{ flex: 1, minHeight: 320 }}>
        <DiffPreviewCard
          testID="i669-diff-card"
          path={pair().path}
          before={pair().before}
          after={pair().after}
          onApply={() => applied.set(applied() + 1)}
          onReset={() => undefined}
        />
      </View>
    </View>
  );
}

mount(Harness);
