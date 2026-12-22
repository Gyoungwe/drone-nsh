import { effect, signal, View } from "nsh";
import type { DroneClient, MemoryProposal, SubagentHandoffSnapshot } from "../../client";
import { language } from "../../i18n";
import { InlineBanner } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ProposalCard, type ProposalAction } from "../knowledge/ProposalCard";
import { SessionTasks } from "./SessionTasks";

export function TurnProposals(props: {
  client: DroneClient;
  session: string;
  cwd?: string;
  running: boolean;
  activeBots?: readonly SubagentHandoffSnapshot[];
  onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
}) {
  const pending = signal<MemoryProposal[]>([]);
  const busy = signal(false);
  const notice = signal<{ tone: "ok" | "warn"; text: string } | null>(null);
  let generation = 0;

  effect(() => {
    const session = props.session;
    const memory = props.client.memory;
    const revision = ++generation;
    notice.set(null);
    pending.set([]);
    busy.set(false);
    if (!memory || props.running || !props.cwd) return;
    void memory
      .listProposals()
      .then((items) => {
        if (revision === generation) {
          pending.set(items.filter((item) => item.status === "pending" && item.sourcePath === session));
        }
      })
      .catch(() => {});
  });

  const resolve = async (action: ProposalAction) => {
    const proposal = pending()[0];
    const memory = props.client.memory;
    const targetCwd = proposal.sourceProjectCwd?.trim() || props.cwd?.trim();
    if (!memory || !proposal || !targetCwd || busy()) return;
    const revision = generation;
    busy.set(true);
    try {
      const saved = await memory.resolveProposal(proposal.id, action, {
        projectCwd: action === "accept_project" ? targetCwd : undefined,
        suggestedType: proposal.suggestedType,
        host: proposal.host,
      });
      if (revision !== generation) return;
      pending.set(pending().slice(1));
      if (action === "dismiss") return;
      const scope = action === "accept_project" ? "project" : "global";
      const entries = await memory.list(scope, targetCwd);
      if (
        !saved ||
        !entries.some((item) => item.id === saved.id && item.scope === scope && item.content === saved.content)
      ) {
        throw Error();
      }
      if (revision === generation) {
        const isZh = language() === "zh";
        notice.set({
          tone: "ok",
          text:
            scope === "project"
              ? isZh ? "已写入项目记忆" : "Saved to project memory"
              : isZh ? "已写入全局记忆" : "Saved to global memory",
        });
      }
    } catch {
      if (revision === generation) {
        notice.set({
          tone: "warn",
          text:
            language() === "zh"
              ? "未能确认处理结果，请到知识与记忆页核对。"
              : "Could not verify save result. Check Knowledge & Memory.",
        });
      }
    } finally {
      if (revision === generation) busy.set(false);
    }
  };

  return (
    <View>
      <SessionTasks
        session={props.session}
        client={props.client}
        projectDir={props.cwd}
        activeBots={props.activeBots}
        onOpenSubagent={props.onOpenSubagent}
      />
      <If when={pending().length > 0 || notice() !== null}>
        <View style={{ gap: 6, padding: 10, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
          <If when={notice() !== null}>
            <InlineBanner tone={notice()!.tone}>{notice()!.text}</InlineBanner>
          </If>
          <If when={pending().length > 0}>
            <ProposalCard
              variant="inline"
              proposal={pending()[0]!}
              busy={busy()}
              onResolve={(action) => void resolve(action)}
            />
          </If>
        </View>
      </If>
    </View>
  );
}
