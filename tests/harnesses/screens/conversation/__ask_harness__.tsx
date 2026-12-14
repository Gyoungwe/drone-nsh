import { mount, signal, Text, View } from "nsh";
import type { AskRequest } from "../../../../src/client";
import { applyDroneTheme } from "../../../../src/theme";
import { InlineAskCard } from "../../../../src/screens/conversation/InlineAskCard";

applyDroneTheme();

const LONG_ASK_REQUEST: AskRequest = {
  requestId: "ask-mcp-long",
  sessionId: "sess-ask-test",
  title: "请确认本会话要启用的外部生物信息 MCP 服务与数据访问范围",
  questions: [
    {
      id: "q-mcp",
      prompt: [
        "以下 4 个 MCP 服务均来自可信学术源，请在勾选前核对端点与许可说明：",
        "1. PubMed MCP — 来源：NCBI E-utilities，端点：https://pubmed.mcp.local/v1，许可：公共领域",
        "2. UniProt MCP — 来源：EMBL-EBI，端点：https://uniprot.mcp.local/v1，许可：CC BY 4.0",
        "3. Ensembl MCP — 来源：Sanger/EBI，端点：https://ensembl.mcp.local/v1，许可：Apache-2.0",
        "4. AlphaFold DB MCP — 来源：DeepMind/EBI，端点：https://alphafold.mcp.local/v1，许可：CC BY 4.0",
      ].join("\n"),
      options: [
        "PubMed 文献检索服务（NCBI）",
        "UniProt 蛋白注释服务（EMBL-EBI）",
        "Ensembl 基因组坐标服务（Apache-2.0）",
        "AlphaFold 结构预测库（CC BY 4.0）",
      ],
      multiSelect: true,
    },
  ],
};

mount(() => {
  const submitted = signal("");
  return (
    <View style={{ width: 560, padding: 16 }}>
      <InlineAskCard
        request={LONG_ASK_REQUEST}
        onSubmit={(requestId, answers) => {
          submitted.set(JSON.stringify({ requestId, answers }));
        }}
      />
      <If when={Boolean(submitted())}>
        <Text testID="ask-submitted-payload">{submitted()}</Text>
      </If>
    </View>
  );
});
