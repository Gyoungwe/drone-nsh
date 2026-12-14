import { mount, View } from "nsh";
import type { ProcessTraceStep } from "../../../../src/client";
import { Fold, StatusChip } from "../../../../src/primitives";
import { applyDroneTheme } from "../../../../src/theme";
import { RouteBadges } from "../../../../src/screens/conversation/RouteBadges";

applyDroneTheme();

const MANY_STEPS: readonly ProcessTraceStep[] = [
  { id: "s0", kind: "tool", label: "查找工具", status: "done" },
  { id: "s1", kind: "tool", label: "tool_search", status: "done", capability: { kind: "extension-tool", name: "tool_search", source: "core", count: 2 } },
  { id: "s2", kind: "tool", label: "pubmed", status: "done", capability: { kind: "mcp", name: "search_articles", source: "pubmed", count: 3 } },
  { id: "s3", kind: "tool", label: "uniprot", status: "done", capability: { kind: "mcp", name: "fetch_protein", source: "uniprot", count: 1 } },
  { id: "s4", kind: "tool", label: "ensembl", status: "done", capability: { kind: "mcp", name: "gene_lookup", source: "ensembl", count: 2 } },
  { id: "s5", kind: "tool", label: "alphafold", status: "done", capability: { kind: "mcp", name: "predict_structure", source: "alphafold", count: 1 } },
  { id: "s6", kind: "tool", label: "review", status: "done", capability: { kind: "skill", name: "nature-reviewer", source: "skills", count: 1 } },
  { id: "s7", kind: "tool", label: "stats", status: "done", capability: { kind: "skill", name: "nature-statistics", source: "skills", count: 1 } },
  { id: "s8", kind: "memory", label: "回忆", status: "done" },
];

mount(() => (
  <View style={{ width: 520, padding: 12 }}>
    <Fold
      testID="fold-route-test"
      leading={<RouteBadges steps={MANY_STEPS} bot="bee" />}
      summary="调用 8 工具 · 2.4s"
      trailing={<StatusChip testID="fold-trailing-status" tone="ok">已完成</StatusChip>}
    />
  </View>
));
