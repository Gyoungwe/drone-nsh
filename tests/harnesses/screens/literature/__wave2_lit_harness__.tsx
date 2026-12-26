import { host, mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import type { LiteratureAnnotation, LiteratureRecord } from "../../../../src/client";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { LiteratureAnnotationsTab } from "../../../../src/screens/literature/LiteratureAnnotationsTab";
import { type AskDronePaperContext } from "../../../../src/screens/literature/LiteratureDetailPane";
import { LiteratureScreen } from "../../../../src/screens/literature/LiteratureScreen";

applyDroneTheme();

const SAMPLE_PAPER: LiteratureRecord = {
  id: "lit-001",
  title: "Probabilistic harmonization and annotation of single-cell transcriptomics data",
  authors: "Xu, Lopez, Mehlman, Regier, Jordan, Yosef",
  journal: "Molecular Systems Biology",
  year: 2021,
  doi: "10.15252/msb.20209620",
  verification: "verified",
  abstractZh: "利用深度生成模型进行单细胞转录组跨批次整合。",
  abstractEn: "Deep generative models for cross-batch single-cell harmonization.",
  previewKind: "pdf",
  previewPath: "/research/papers/scanvi-2021.pdf",
  pageCount: 18,
  lastPage: 4,
};

const SAMPLE_ANNOTATIONS: readonly LiteratureAnnotation[] = [
  {
    id: "ann-1",
    paperId: "lit-001",
    page: 4,
    kind: "highlight",
    color: "yellow",
    sortIndex: "00004|00000|00000",
    quote: "scANVI leverages semi-supervised cell-type labels during integration.",
    note: "半监督标签显著降低过校正",
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "ann-2",
    paperId: "lit-001",
    page: 9,
    kind: "note",
    color: "green",
    sortIndex: "00009|00000|00000",
    quote: "Benchmarked across 12 tissue atlases.",
    createdAt: 2,
    updatedAt: 2,
  },
];

function Wave2LiteratureHarness() {
  const params = (host.params ?? {}) as {
    mode?: "screen" | "annotations";
    failVaultCode?: string;
  };

  const baseClient = createMockFixtureDriver({ streamChunkDelayMs: 1 });
  const vaultCalls = signal(0);
  const askLog = signal("");
  const openKnowledgeLog = signal("");
  const notifyLog = signal("");
  const screenActive = signal(true);

  const client = {
    ...baseClient,
    literature: {
      ...baseClient.literature,
      annotations: baseClient.literature.annotations
        ? {
            ...baseClient.literature.annotations,
            async exportToVault(paperId: string) {
              vaultCalls.set(vaultCalls() + 1);
              if (params.failVaultCode) {
                throw Object.assign(new Error("Vault unavailable"), { code: params.failVaultCode });
              }
              return { path: `literature/${paperId}-note.md`, title: `${paperId} · Notes` };
            },
          }
        : undefined,
      async saveExcerptToVault(
        paperId: string,
        payload: Parameters<NonNullable<typeof baseClient.literature.saveExcerptToVault>>[1],
      ) {
        vaultCalls.set(vaultCalls() + 1);
        if (params.failVaultCode) {
          throw Object.assign(new Error("Vault unavailable"), { code: params.failVaultCode });
        }
        return {
          path: `literature/${paperId}-note.md`,
          title: payload.title,
        };
      },
    },
  };

  const recordAsk = (paper: LiteratureRecord, ctx?: AskDronePaperContext) => {
    askLog.set(
      [
        ctx?.mode ?? "none",
        paper.id,
        ctx?.doi ?? "",
        ctx?.pdfPath ?? "",
        String(ctx?.annotations?.length ?? 0),
      ].join("|"),
    );
  };

  if (params.mode === "annotations") {
    return (
      <View style={{ flex: 1, padding: 14, gap: 8, backgroundColor: palette().canvas }}>
        <Text testID="diag-ask" style={{ fontSize: 11, color: palette().inkSubtle }}>{`ask:${askLog()}`}</Text>
        <Text testID="diag-vault-calls" style={{ fontSize: 11, color: palette().inkSubtle }}>{`vaultCalls:${vaultCalls()}`}</Text>
        <Text testID="diag-open-kb" style={{ fontSize: 11, color: palette().inkSubtle }}>{`openKb:${openKnowledgeLog()}`}</Text>
        <Text testID="diag-notify" style={{ fontSize: 11, color: palette().inkSubtle }}>{`notify:${notifyLog()}`}</Text>
        <LiteratureAnnotationsTab
          annotations={SAMPLE_ANNOTATIONS}
          currentPage={4}
          paper={SAMPLE_PAPER}
          client={client}
          onJumpToPage={() => {}}
          onUpdateNote={() => {}}
          onDelete={() => {}}
          onAddBookmark={() => {}}
          onAskDroneAboutPaper={recordAsk}
          onOpenInKnowledge={(path) => openKnowledgeLog.set(path)}
          onNotify={(n) => notifyLog.set(`${n.tone}:${n.notePath ?? n.message}`)}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 4, alignItems: "center" }}>
        <Text testID="diag-ask" style={{ fontSize: 10, color: palette().inkSubtle }}>{`ask:${askLog()}`}</Text>
        <Text testID="diag-vault-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>{`vaultCalls:${vaultCalls()}`}</Text>
        <Text testID="diag-open-kb" style={{ fontSize: 10, color: palette().inkSubtle }}>{`openKb:${openKnowledgeLog()}`}</Text>
        <Text testID="diag-notify" style={{ fontSize: 10, color: palette().inkSubtle }}>{`notify:${notifyLog()}`}</Text>
        <V2Button
          testID="harness-toggle-active"
          variant="ghost"
          size="xs"
          onPress={() => screenActive.set(!screenActive())}
        >
          {screenActive() ? "Deactivate" : "Activate"}
        </V2Button>
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>
        <LiteratureScreen
          client={client}
          active={screenActive()}
          onAskDroneAboutPaper={recordAsk}
          onOpenInKnowledge={(path) => openKnowledgeLog.set(path)}
          onNotify={(n) => notifyLog.set(`${n.tone}:${n.notePath ?? n.message}`)}
        />
      </View>
    </View>
  );
}

mount(Wave2LiteratureHarness);
export default Wave2LiteratureHarness;
