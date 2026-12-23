import { effect, mount, signal, Text, View } from "nsh";
import type { MemoryItem, MemoryProposal, ResolveProposalOptions } from "../../../../src/client/types";
import { TurnProposals } from "../../../../src/screens/conversation/TurnProposals";
import { InspectorMemoryProposalsSection } from "../../../../src/screens/shell/InspectorMemoryProposalsSection";
import { createMockFixtureDriver } from "../../../mocks";

mount(() => {
  const client = createMockFixtureDriver();
  const memory = client.memory!;
  const cwd = "/research/lung-gut-atlas";
  const proposals = signal<MemoryProposal[]>([]);
  const memoryItems = signal<MemoryItem[]>([]);
  const verifiedNotice = signal("");

  effect(() => {
    void memory.listProposals().then((items) => {
      proposals.set(
        items
          .map((item, index) => ({
            ...item,
            sourcePath: index === 0 ? "active" : "other",
            sourceSessionId: index === 0 ? "active" : "other",
          }))
          .filter((item) => item.status === "pending" && item.sourcePath === "active"),
      );
    });
  });

  const resolve = (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => {
    void (async () => {
      const targetCwd = options?.projectCwd ?? cwd;
      const saved = await memory.resolveProposal(id, action, {
        ...options,
        projectCwd: action === "accept_project" ? targetCwd : undefined,
      });
      proposals.set(proposals().filter((p) => p.id !== id));
      if (action === "dismiss") return;
      const scope = action === "accept_project" ? "project" : "global";
      const entries = await memory.list(scope, targetCwd);
      if (saved && entries.some((item) => item.id === saved.id && item.scope === scope)) {
        memoryItems.set(entries);
        verifiedNotice.set(scope === "project" ? "已写入项目记忆" : "已写入全局记忆");
      }
    })();
  };

  return (
    <View style={{ gap: 8 }}>
      <View testID="turn-proposals-stream">
        <TurnProposals client={client} session="active" cwd={cwd} running={false} />
      </View>
      <InspectorMemoryProposalsSection
        sessionId="active"
        memoryProposals={proposals()}
        memoryItems={memoryItems()}
        activeProjectCwd={cwd}
        workspacePath={cwd}
        onResolveMemoryProposal={resolve}
      />
      <Text testID="proposal-verified-notice">{verifiedNotice()}</Text>
    </View>
  );
});
