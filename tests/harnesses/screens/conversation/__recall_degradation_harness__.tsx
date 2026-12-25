import { host, mount, signal, View } from "nsh";
import type { ContextRecallSummary, ProcessTraceStep } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { MessageProcessCard } from "../../../../src/screens/conversation/MessageProcessCard";
import { applyDroneTheme, palette } from "../../../../src/theme";

const BASE_STEPS: readonly ProcessTraceStep[] = [
  {
    id: "memory",
    kind: "memory",
    label: "召回记忆",
    status: "done",
    sourceCount: 2,
    sources: [
      { title: "单细胞批次校正参数", scope: "project" },
      { title: "图表 300 DPI 导出规范", scope: "global" },
    ],
  },
];

export default function RecallDegradationHarness() {
  applyDroneTheme();
  const params = (host.params ?? {}) as {
    mode?: "degraded-with-reason" | "degraded-default-guide" | "hybrid-normal" | "legacy-payload";
    language?: Language;
    initialOpen?: boolean;
  };
  setLanguage(params.language ?? "zh");
  const open = signal(Boolean(params.initialOpen));

  let contextRecall: ContextRecallSummary | undefined;
  if (params.mode === "degraded-with-reason") {
    contextRecall = {
      durableCount: 2,
      observationCount: 0,
      knowledgeCount: 0,
      degradedToLexical: true,
      embeddingUnavailableReason: "\u001b[31m模型下载中断\u001b[0m\r\n\t\x00请稍后重试",
    };
  } else if (params.mode === "degraded-default-guide") {
    contextRecall = {
      durableCount: 2,
      observationCount: 0,
      knowledgeCount: 0,
      degradedToLexical: true,
    };
  } else if (params.mode === "hybrid-normal") {
    contextRecall = {
      durableCount: 2,
      observationCount: 0,
      knowledgeCount: 0,
      degradedToLexical: false,
    };
  }

  return (
    <View testID="recall-degradation-root" style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
      <MessageProcessCard
        messageId="msg-pm474"
        steps={BASE_STEPS}
        bot="bee"
        isRunning={false}
        hasError={false}
        composing={false}
        open={open()}
        onToggle={(next) => open.set(next)}
        contextRecall={contextRecall}
      />
    </View>
  );
}

mount(() => <RecallDegradationHarness />);
