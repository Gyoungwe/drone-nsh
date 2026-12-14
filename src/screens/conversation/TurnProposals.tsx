import { effect, signal, Text, View } from "nsh";
import type { DroneClient, MemoryProposal, SubagentHandoffSnapshot } from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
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
  const notice = signal("");
  let generation = 0;
  effect(() => {
    const session = props.session;
    const memory = props.client.memory;
    const revision = ++generation;
    notice.set("");
    pending.set([]);
    busy.set(false);
    if (!memory || props.running || !props.cwd) return;
    void memory.listProposals().then(items => {
      if (revision === generation) pending.set(items.filter(item => item.status === "pending" && item.sourcePath === session));
    }).catch(() => {});
  });
  const resolve = async (action: "accept_project" | "accept_global" | "dismiss") => {
    const proposal = pending()[0];
    const memory = props.client.memory;
    const cwd = props.cwd;
    if (!memory || !proposal || !cwd || busy()) return;
    const revision = generation;
    busy.set(true);
    try {
      const saved = await memory.resolveProposal(proposal.id, action, cwd);
      if (revision !== generation) return;
      pending.set(pending().slice(1));
      if (action === "dismiss") return;
      const scope = action === "accept_project" ? "project" : "global";
      const entries = await memory.list(scope, cwd);
      if (!saved || !entries.some(item => item.id === saved.id && item.scope === scope && item.content === saved.content)) throw Error();
      if (revision === generation) {
        const isZh = language() === "zh";
        notice.set(
          scope === "project"
            ? (isZh ? "已写入项目记忆" : "Saved to project memory")
            : (isZh ? "已写入全局记忆" : "Saved to global memory"),
        );
      }
    } catch {
      if (revision === generation) {
        notice.set(
          language() === "zh"
            ? "未能确认处理结果，请到知识与记忆页核对。"
            : "Could not verify save result. Check Knowledge & Memory.",
        );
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
      activeBots={props.activeBots}
      onOpenSubagent={props.onOpenSubagent}
    />
    <If when={pending().length > 0 || !!notice()}>
      <View style={{ gap: 6, padding: 10, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
        <If when={!!notice()}><Text style={{ color: palette().ink }}>{notice()}</Text></If>
        <If when={pending().length > 0}>
          <Text style={{ color: palette().ink, fontWeight: "600" }}>
            {(language() === "zh" ? "◇ 已提议记住：" : "◇ Proposed memory: ") + (pending()[0]?.title ?? "")}
          </Text>
          <Text style={{ fontSize: 12, color: palette().inkMuted }}>{pending()[0]?.summary.slice(0, 140)}</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <V2Button size="xs" variant="secondary" disabled={busy()} onPress={() => void resolve("accept_project")}>
              {language() === "zh" ? "记到项目" : "Save to project"}
            </V2Button>
            <V2Button size="xs" variant="secondary" disabled={busy()} onPress={() => void resolve("accept_global")}>
              {language() === "zh" ? "记到全局" : "Save to global"}
            </V2Button>
            <V2Button size="xs" variant="ghost" disabled={busy()} onPress={() => void resolve("dismiss")}>
              {language() === "zh" ? "忽略" : "Dismiss"}
            </V2Button>
          </View>
        </If>
      </View>
    </If>
    </View>
  );
}
