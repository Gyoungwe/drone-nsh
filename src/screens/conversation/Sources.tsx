import { signal, Text, View, Scroll } from "nsh";
import type { DroneClient, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette } from "../../theme";

type Source = NonNullable<ProcessTraceStep["sources"]>[number];
type Selection = { source: Source; session: string; content: string };
const selection = signal<Selection | null>(null);
export const turnMemory = signal<{
  session: string;
  steps: readonly ProcessTraceStep[];
  client: DroneClient;
  cwd?: string;
} | null>(null);
const zh = () => language() === "zh";

export function sourceLabel(step: ProcessTraceStep) {
  const count = step.sourceCount ?? step.sources?.length ?? 0;
  const title = step.sources?.[0]?.title;
  if (!count || !zh()) return step.label;
  if (step.kind === "knowledge") return title ? `读取知识库：《${title}》${count > 1 ? "等 " + count + " 篇" : ""}` : `读取知识库 ${count} 篇`;
  return `召回记忆 ${count} 条`;
}

export function Sources(props: { step: ProcessTraceStep; client?: DroneClient; cwd?: string; session?: string; rail?: boolean }) {
  const show = async (source: Source) => {
    const session = props.session;
    if (!session || !props.client) return;
    if (selection()?.source === source && selection()?.session === session) {
      selection.set(null);
      return;
    }
    const request = { source, session, content: "正在读取…" };
    selection.set(request);
    try {
      let content: string | undefined;
      if (props.step.kind === "knowledge" && source.path) {
        content = (await props.client.knowledge.read(source.path)).content;
      } else if (props.step.kind === "memory") {
        const matches = (await props.client.memory?.list(source.scope, props.cwd))?.filter(item => item.title === source.title);
        if (matches?.length === 1) content = matches[0]?.content;
      }
      if (!content) throw Error();
      if (selection() === request) selection.set({ ...request, content });
    } catch {
      if (selection() === request) selection.set({ ...request, content: "无法确认原文，请前往知识页核对。" });
    }
  };
  return (
    <View style={{ gap: 4 }}>
      <Each of={props.step.sources ?? []} key={(source, index) => source.title + index}>
        {source => (
          <View style={{ gap: 3 }}>
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
              {props.step.kind === "knowledge" ? "知识库笔记" : source().scope === "project" ? "项目记忆" : source().scope === "global" ? "全局记忆" : "记忆"}
            </Text>
            <V2Button size="xs" variant="secondary" onPress={() => void show(source())}>{source().title}</V2Button>
            <If when={!props.rail && !!source().path}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>{source().path}</Text>
            </If>
            <If when={!props.rail && selection()?.session === props.session && selection()?.source === source()}>
              <Text style={{ fontSize: 12, color: palette().inkMuted }}>{selection()?.content.slice(0, 100)}</Text>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

export function MemorySources(props: { session?: string | null }) {
  const steps = () => turnMemory()?.session === props.session ? turnMemory()?.steps ?? [] : [];
  const group = (kind: string) => steps().filter(step => step.kind === kind);
  const count = (kind: string) => group(kind).reduce((sum, step) => sum + (step.sourceCount ?? step.sources?.length ?? 0), 0);
  const current = () => selection()?.session === props.session ? selection() : null;
  return (
    <View testID="turn-memory" style={{ padding: 14, gap: 6, backgroundColor: palette().canvas }}>
      <Scroll style={{ maxHeight: 250 }}>
        <If when={!!current()}>
          <V2Button size="xs" variant="ghost" onPress={() => selection.set(null)}>← 返回本轮来源</V2Button>
          <Text style={{ fontWeight: "600", color: palette().ink }}>{current()?.source.title}</Text>
          <Text testID="source-original" style={{ fontSize: 13, lineHeight: 20, color: palette().ink }}>{current()?.content}</Text>
        </If>
        <If when={!current()}>
          <If when={count("memory") + count("knowledge") === 0}>
            <Text testID="turn-sources-empty" style={{ fontSize: 12, color: palette().inkMuted }}>本轮暂无引用</Text>
          </If>
          <Each of={["memory", "knowledge"]} key={kind => kind}>
            {kind => (
              <If when={count(kind()) > 0}>
                <View style={{ gap: 5, paddingBottom: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                    {kind() === "memory" ? `本轮记忆 · ${count(kind())} 条` : `知识库 · ${count(kind())} 篇`}
                  </Text>
                  <Each of={group(kind())} key={(step, index) => step.id ?? String(index)}>
                    {step => <Sources step={step()} session={props.session ?? undefined} rail={true} client={turnMemory()?.client} cwd={turnMemory()?.cwd} />}
                  </Each>
                </View>
              </If>
            )}
          </Each>
        </If>
      </Scroll>
    </View>
  );
}

export function resetSource() {
  selection.set(null);
}
