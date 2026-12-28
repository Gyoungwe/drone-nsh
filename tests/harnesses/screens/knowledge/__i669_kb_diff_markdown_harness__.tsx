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

const XSS_AFTER = [
  "# Security Check",
  "",
  "<script>alert('xss')</script>",
  "<iframe src=\"https://evil.example.com\"></iframe>",
  "[BadJS](javascript:alert(1)) and [BadData](data:text/html,hi)",
  "![SpyPixel](https://evil.example.com/pixel.png)",
  "[SafeDocs](https://example.org/docs)",
].join("\n");

const WIDE_BEFORE = [
  "| SampleID | TissueType | Platform | BatchKey | CellsTotal | MedianGenes | MitochondrialCap |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| LUNG_001 | LungParenchyma | 10x_Chromium_v3 | donor_alpha_01 | 18420 | 2410 | 15% |",
  "",
  "```python",
  "very_long_pipeline_command = run_single_cell_integration(dataset_path='/research/lung-gut-atlas/cohort_v4/adata.h5ad', batch_key='donor_alpha_01', n_latent=20)",
  "```",
].join("\n");

const WIDE_AFTER = [
  "| SampleID | TissueType | Platform | BatchKey | CellsTotal | MedianGenes | MitochondrialCap |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| LUNG_001 | LungParenchyma | 10x_Chromium_v3 | donor_alpha_01 | 19105 | 2580 | 12% |",
  "",
  "```python",
  "very_long_pipeline_command = run_single_cell_integration(dataset_path='/research/lung-gut-atlas/cohort_v4/adata.h5ad', batch_key='donor_alpha_01', n_latent=30)",
  "```",
].join("\n");

function Harness() {
  const scenario = signal<"rich" | "unified" | "newdoc" | "huge" | "empty" | "xss" | "wide" | "whitespace">("rich");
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
      case "xss":
        return { path: "protocols/xss.md", before: "# Security Check", after: XSS_AFTER };
      case "wide":
        return { path: "protocols/wide.md", before: WIDE_BEFORE, after: WIDE_AFTER };
      case "whitespace":
        return { path: "protocols/ws.md", before: "\n", after: "\n\n\n" };
    }
  };

  return (
    <View testID="i669-harness" style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Text testID="sc-rich" onPress={() => scenario.set("rich")}>rich</Text>
        <Text testID="sc-unified" onPress={() => scenario.set("unified")}>unified</Text>
        <Text testID="sc-newdoc" onPress={() => scenario.set("newdoc")}>newdoc</Text>
        <Text testID="sc-huge" onPress={() => scenario.set("huge")}>huge</Text>
        <Text testID="sc-empty" onPress={() => scenario.set("empty")}>empty</Text>
        <Text testID="sc-xss" onPress={() => scenario.set("xss")}>xss</Text>
        <Text testID="sc-wide" onPress={() => scenario.set("wide")}>wide</Text>
        <Text testID="sc-whitespace" onPress={() => scenario.set("whitespace")}>whitespace</Text>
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
