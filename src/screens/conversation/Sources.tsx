import { signal, Text, View, Scroll } from "nsh";
import type { DroneClient, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { LabelTooltip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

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

const RAW_SHELL_PREFIX_RE =
  /^(?:sudo\s+)?(?:python3?|bash|sh|zsh|chmod|chown|curl|wget|git|npm|pnpm|yarn|npx|node|cargo|pip3?|conda|mamba|uv|cd|ls|rm|cp|mv|mkdir|cat|grep|rg|awk|sed|export|docker|sbatch|ssh|scp|tar|unzip|rsync|\.\/[\w.-]+)\s+/i;

/** Defensively detects residual raw bash/code-fence lines from historical sessions. */
export function isRawShellOrCodeLine(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/^```|```$/m.test(trimmed) || trimmed.startsWith("#!/") || trimmed.startsWith("$ ")) return true;
  return RAW_SHELL_PREFIX_RE.test(trimmed);
}

/** Normalize, defensively filter raw bash/code snippets (for memory), and deduplicate sources. */
export function sanitizeAndDedupeSources(
  sources: readonly Source[] | undefined,
  kind: ProcessTraceStep["kind"] | string,
): readonly Source[] {
  if (!sources?.length) return [];
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const source of sources) {
    const title = source.title?.trim() ?? "";
    if (!title) continue;
    if (kind === "memory" && isRawShellOrCodeLine(title)) continue;
    const key = `${source.scope ?? ""}|${source.path ?? ""}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(title === source.title ? source : { ...source, title });
  }
  return out;
}

export function sourceLabel(step: ProcessTraceStep) {
  const clean = sanitizeAndDedupeSources(step.sources, step.kind);
  const count = step.sources ? clean.length : (step.sourceCount ?? 0);
  const title = clean[0]?.title;
  if (!count || !zh()) return step.label;
  if (step.kind === "knowledge") return title ? `读取知识库：《${title}》${count > 1 ? "等 " + count + " 篇" : ""}` : `读取知识库 ${count} 篇`;
  return `召回记忆 ${count} 条`;
}

async function openSourceDetail(
  source: Source,
  kind: ProcessTraceStep["kind"],
  opts: { session?: string; client?: DroneClient; cwd?: string },
) {
  const { session, client, cwd } = opts;
  if (!session || !client) return;
  if (selection()?.source === source && selection()?.session === session) {
    selection.set(null);
    return;
  }
  const request = { source, session, content: "正在读取…" };
  selection.set(request);
  try {
    let content: string | undefined;
    if (kind === "knowledge" && source.path) {
      content = (await client.knowledge.read(source.path)).content;
    } else if (kind === "memory") {
      const matches = (await client.memory?.list(source.scope, cwd))?.filter((item) => item.title === source.title);
      if (matches?.length === 1) content = matches[0]?.content;
    }
    if (!content) throw Error();
    if (selection() === request) selection.set({ ...request, content });
  } catch {
    if (selection() === request) selection.set({ ...request, content: "无法确认原文，请前往知识页核对。" });
  }
}

function sourceScopeTag(kind: ProcessTraceStep["kind"], scope?: Source["scope"]): string {
  if (kind === "knowledge") return "知识库笔记";
  if (scope === "project") return "项目记忆";
  if (scope === "global") return "全局记忆";
  return "记忆";
}

function SourceListRow(props: {
  source: Source;
  kind: ProcessTraceStep["kind"];
  session?: string;
  client?: DroneClient;
  cwd?: string;
  rail?: boolean;
  index: number;
}) {
  return (
    <View style={{ width: "100%", minWidth: 0, gap: 2 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
        {sourceScopeTag(props.kind, props.source.scope)}
      </Text>
      <View
        testID={`turn-source-row-${props.kind}-${props.index}`}
        role="button"
        accessibilityLabel={props.source.title}
        tooltip={<LabelTooltip label={props.source.title} />}
        onPress={() => void openSourceDetail(props.source, props.kind, { session: props.session, client: props.client, cwd: props.cwd })}
        style={{
          width: "100%",
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-start",
          paddingHorizontal: 8,
          paddingVertical: 5,
          borderRadius: RADIUS.control,
          backgroundColor: "transparent",
          overflow: "hidden",
        }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "500",
            color: palette().ink,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.source.title}
        </Text>
      </View>
      <If when={!props.rail && !!props.source.path}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.source.path}
        </Text>
      </If>
      <If when={!props.rail && selection()?.session === props.session && selection()?.source === props.source}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
          {selection()?.content.slice(0, 100)}
        </Text>
      </If>
    </View>
  );
}

export function Sources(props: { step: ProcessTraceStep; client?: DroneClient; cwd?: string; session?: string; rail?: boolean }) {
  const cleanSources = () => sanitizeAndDedupeSources(props.step.sources, props.step.kind);
  return (
    <View style={{ width: "100%", minWidth: 0, gap: 4 }}>
      <Each of={cleanSources()} key={(source, index) => `${source.scope ?? ""}|${source.path ?? ""}|${source.title}|${index}`}>
        {(source, index) => (
          <SourceListRow
            source={source()}
            kind={props.step.kind}
            session={props.session}
            client={props.client}
            cwd={props.cwd}
            rail={props.rail}
            index={index()}
          />
        )}
      </Each>
    </View>
  );
}

export function MemorySources(props: { session?: string | null }) {
  const steps = () => (turnMemory()?.session === props.session ? turnMemory()?.steps ?? [] : []);
  const itemsFor = (kind: "memory" | "knowledge"): readonly Source[] => {
    const raw = steps()
      .filter((step) => step.kind === kind)
      .flatMap((step) => step.sources ?? []);
    return sanitizeAndDedupeSources(raw, kind);
  };
  const current = () => (selection()?.session === props.session ? selection() : null);

  return (
    <View testID="turn-memory" style={{ width: "100%", minWidth: 0, padding: 14, gap: 6, backgroundColor: palette().canvas, overflow: "hidden" }}>
      <Scroll style={{ width: "100%", minWidth: 0, maxHeight: 250 }} contentStyle={{ width: "100%", minWidth: 0 }}>
        <If when={!!current()}>
          <V2Button size="xs" variant="ghost" onPress={() => selection.set(null)}>← 返回本轮来源</V2Button>
          <Text style={{ fontWeight: "600", color: palette().ink }}>{current()?.source.title}</Text>
          <Text testID="source-original" style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>
            {current()?.content}
          </Text>
        </If>
        <If when={!current()}>
          <If when={itemsFor("memory").length + itemsFor("knowledge").length === 0}>
            <Text testID="turn-sources-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              本轮暂无引用
            </Text>
          </If>
          <Each of={["memory", "knowledge"] as const} key={(kind) => kind}>
            {(kind) => {
              const items = () => itemsFor(kind());
              return (
                <If when={items().length > 0}>
                  <View style={{ width: "100%", minWidth: 0, gap: 5, paddingBottom: 8 }}>
                    <Text
                      testID={`turn-sources-header-${kind()}`}
                      style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}
                    >
                      {kind() === "memory" ? `本轮记忆 · ${items().length} 条` : `知识库 · ${items().length} 篇`}
                    </Text>
                    <View style={{ width: "100%", minWidth: 0, gap: 4 }}>
                      <Each of={items()} key={(source, index) => `${source.scope ?? ""}|${source.path ?? ""}|${source.title}|${index}`}>
                        {(source, index) => (
                          <SourceListRow
                            source={source()}
                            kind={kind()}
                            session={props.session ?? undefined}
                            client={turnMemory()?.client}
                            cwd={turnMemory()?.cwd}
                            rail={true}
                            index={index()}
                          />
                        )}
                      </Each>
                    </View>
                  </View>
                </If>
              );
            }}
          </Each>
        </If>
      </Scroll>
    </View>
  );
}

export function resetSource() {
  selection.set(null);
}
