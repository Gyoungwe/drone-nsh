import { host, mount, Scroll, signal, Text, View } from "nsh";
import type { SkillCatalogEntry } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { ExtensionsSettingsScreen } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { SkillsExtensionsSection } from "../../../../src/screens/settings/SkillsExtensionsSection";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

type TranslateHarnessMode = "batch-two" | "error" | "stop" | "stalled" | "models";

function buildSkills(): SkillCatalogEntry[] {
  return [
    {
      id: "sk-1",
      name: "bulk-rnaseq",
      repo: "K-Dense-AI/scientific-agent-skills",
      version: "1.0.0",
      summaryZh: "Differential gene expression analysis with DESeq2.",
      summaryEn: "Differential gene expression analysis with DESeq2.",
      summarySource: "original",
      usageCount: 7,
      lastUsedAt: "2026-12-14T10:00:00.000Z",
      detailMarkdown: "# bulk-rnaseq\n\nOriginal English SKILL.md guide for DESeq2 workflows.",
      source: "user",
      removable: true,
    },
    {
      id: "sk-2",
      name: "single-cell-qc",
      repo: "K-Dense-AI/scientific-agent-skills",
      version: "1.1.0",
      summaryZh: "Quality control and doublet filtering for scRNA-seq.",
      summaryEn: "Quality control and doublet filtering for scRNA-seq.",
      summarySource: "original",
      detailMarkdown: "# single-cell-qc\n\nOriginal scRNA-seq QC guide.",
      source: "user",
      removable: true,
    },
    {
      id: "sk-3",
      name: "protein-fold",
      repo: "K-Dense-AI/scientific-agent-skills",
      version: "1.2.0",
      summaryZh: "Structure prediction and pLDDT confidence inspection.",
      summaryEn: "Structure prediction and pLDDT confidence inspection.",
      summarySource: "original",
      detailMarkdown: "# protein-fold\n\nOriginal AlphaFold guide.",
      source: "user",
      removable: true,
    },
    {
      id: "sk-zh",
      name: "already-zh",
      repo: "K-Dense-AI/scientific-agent-skills",
      version: "2.0.0",
      summaryZh: "已是中文原生简介的技能。",
      summaryEn: "Already has a native Chinese summary.",
      summarySource: "zh",
      detailMarkdown: "# already-zh\n\n中文原生文档。",
      source: "builtin",
      removable: false,
    },
  ];
}

export default function SkillsTranslateHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    mode?: TranslateHarnessMode;
    language?: Language;
  };
  const mode: TranslateHarnessMode = params.mode ?? "batch-two";
  setLanguage(params.language ?? "zh");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  if (mode === "models") {
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <ExtensionsSettingsScreen client={client} connectionState="connected" />
      </View>
    );
  }

  const skills = signal<SkillCatalogEntry[]>(buildSkills());
  const callCount = signal(0);
  const translatedZhMap: Record<string, string> = {
    "sk-1": "使用 DESeq2 进行转录组差异表达分析。",
    "sk-2": "单细胞 RNA-seq 质控与双细胞过滤。",
    "sk-3": "蛋白质结构预测与 pLDDT 置信度评估。",
  };

  let pendingQueue = skills().filter((s) => s.summarySource === "original");

  client.settings.translateSkills = async () => {
    const nextCall = callCount() + 1;
    callCount.set(nextCall);

    if (mode === "error") {
      return {
        translatedCount: 0,
        remainingCount: pendingQueue.length,
        totalPendingBefore: pendingQueue.length,
        modelRef: null,
        error: "未配置翻译与轻量摘要模型，请先前往「模型与供应商」选择模型",
        updatedSkills: [],
      };
    }

    if (mode === "stalled") {
      return {
        translatedCount: 1,
        remainingCount: pendingQueue.length,
        totalPendingBefore: pendingQueue.length,
        modelRef: "anthropic/claude-haiku-4-5",
        updatedSkills: [],
      };
    }

    if (mode === "stop") {
      await new Promise((resolve) => setTimeout(resolve, 140));
      const before = pendingQueue.length;
      const batch = pendingQueue.slice(0, 1);
      pendingQueue = pendingQueue.slice(1);
      const updated = batch.map((s) => ({
        ...s,
        summaryZh: translatedZhMap[s.id] ?? s.summaryZh,
        summarySource: "generated" as const,
      }));
      return {
        translatedCount: updated.length,
        remainingCount: pendingQueue.length,
        totalPendingBefore: before,
        modelRef: "anthropic/claude-haiku-4-5",
        updatedSkills: updated,
      };
    }

    // mode === "batch-two": batch 1 translates 2 items, batch 2 translates 1 item
    await new Promise((resolve) => setTimeout(resolve, 30));
    const before = pendingQueue.length;
    const take = nextCall === 1 ? 2 : 1;
    const batch = pendingQueue.slice(0, take);
    pendingQueue = pendingQueue.slice(take);
    const updated = batch.map((s) => {
      const { usageCount: _u, lastUsedAt: _l, ...rest } = s;
      return {
        ...rest,
        summaryZh: translatedZhMap[s.id] ?? s.summaryZh,
        summarySource: "generated" as const,
      };
    });
    return {
      translatedCount: updated.length,
      remainingCount: pendingQueue.length,
      totalPendingBefore: before,
      modelRef: "anthropic/claude-haiku-4-5",
      updatedSkills: updated,
    };
  };

  return (
    <Scroll style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View style={{ padding: 16, gap: 8 }}>
        <Text testID="harness-translate-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`calls:${callCount()}`}
        </Text>
        <SkillsExtensionsSection
          client={client}
          skills={skills()}
          builtinExtensions={[]}
          localExtensions={[]}
          searchQuery=""
          initialExpandedRepos={["K-Dense-AI/scientific-agent-skills"]}
          onSkillsChange={(next) => skills.set(next)}
          onBuiltinExtensionsChange={() => {}}
          onLocalExtensionsChange={() => {}}
        />
      </View>
    </Scroll>
  );
}

mount(() => <SkillsTranslateHarness />);
