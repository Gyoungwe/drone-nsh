import { signal, Text, View, Scroll } from "nsh";
import type { DroneClient, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette } from "../../theme";

type Source = NonNullable<ProcessTraceStep["sources"]>[number];
export const turnMemory = signal<{
  session: string;
  steps: readonly ProcessTraceStep[];
  client: DroneClient;
  cwd?: string;
} | null>(null);
const zh = () => language() === "zh";

export function Sources(props: { step: ProcessTraceStep; client?: DroneClient; cwd?: string }) {
  const detail = signal("");
  const selected = signal<Source | null>(null);
  const show = async (source: Source) => {
    if (selected() === source) {
      selected.set(null);
      return;
    }
    selected.set(source);
    detail.set("…");
    try {
      const content =
        props.step.kind === "knowledge" && source.path
          ? (await props.client?.knowledge.read(source.path))?.content
          : props.step.kind === "memory"
            ? (await props.client?.memory?.list(undefined, props.cwd))?.filter(
                (m) => m.title === source.title,
              )
            : undefined;
      const value = Array.isArray(content) ? (content.length === 1 ? content[0]?.content : null) : content;
      if (!value) throw Error();
      if (selected() === source) detail.set(value);
    } catch {
      if (selected() === source)
        detail.set(zh() ? "无法确认原文，请前往知识页核对。" : "Source unavailable. Check Knowledge.");
    }
  };
  return (
    <View style={{ gap: 3 }}>
      <Each of={props.step.sources ?? []} key={(s, i) => s.title + i}>
        {(source) => (
          <View>
            <V2Button size="xs" variant="secondary" onPress={() => void show(source())}>
              {source().title}
            </V2Button>
            <If when={selected() === source()}>
              <Scroll style={{ maxHeight: 150 }}>
                <Text style={{ fontSize: 12, color: palette().ink }}>{detail()}</Text>
              </Scroll>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

export function MemorySources(props: { session?: string | null }) {
  const steps = () => (turnMemory()?.session === props.session ? (turnMemory()?.steps ?? []) : []);
  const count = () => steps().reduce((n, s) => n + (s.sourceCount ?? s.sources?.length ?? 0), 0);
  return (
    <View testID="turn-memory" style={{ padding: 14, gap: 6, backgroundColor: palette().canvas }}>
      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
        {zh() ? `本轮记忆 · ${count()} 条` : `Memory this turn · ${count()}`}
      </Text>
      <If when={count() > 0}>
        <Scroll style={{ maxHeight: 180 }}>
          <Each of={steps()} key={(s, i) => s.id ?? String(i)}>
            {(s) => <Sources step={s()} client={turnMemory()?.client} cwd={turnMemory()?.cwd} />}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}
