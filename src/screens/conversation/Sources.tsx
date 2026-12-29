import { signal, Text, View, Scroll } from "nsh";
import type { DroneClient, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { LabelTooltip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export type TurnSource = NonNullable<ProcessTraceStep["sources"]>[number];
export type TurnSourceSelection = { source: TurnSource; session: string; content: string };
type Source = TurnSource;
type Selection = TurnSourceSelection;
const selection = signal<Selection | null>(null);
export const turnMemory = signal<{
  session: string;
  steps: readonly ProcessTraceStep[];
  client: DroneClient;
  cwd?: string;
} | null>(null);
const zh = () => language() === "zh";

export function getTurnSourceSelection(session?: string | null): TurnSourceSelection | null {
  const cur = selection();
  return cur && cur.session === session ? cur : null;
}

export function getTurnSourcesForSession(
  session: string | null | undefined,
  kind: "memory" | "knowledge",
): readonly TurnSource[] {
  const steps = turnMemory()?.session === session ? turnMemory()?.steps ?? [] : [];
  const raw = steps
    .filter((step) => step.kind === kind)
    .flatMap((step) => step.sources ?? []);
  return sanitizeAndDedupeSources(raw, kind);
}

const ALWAYS_RAW_SHELL_RE =
  /^(?:sudo\s+|(?:\.\/|\/(?:usr\/|bin\/|opt\/|tmp\/|var\/|etc\/|home\/|Users\/))[\w./-]+\s+|(?:python3|chmod|chown|sbatch|mkdir|pip3?|npx|pnpm|yarn|npm|rsync|scp|unzip|mamba)\s+)/;

const SUBCMD_SHELL_RE =
  /^(?:(?:git\s+(?:status|diff|commit|push|pull|fetch|checkout|switch|branch|merge|rebase|log|add|reset|stash|clone|init|tag|show|worktree|cherry-pick|rev-parse)|docker\s+(?:run|build|exec|ps|images|pull|push|compose|stop|rm|logs|inspect|start|network|volume)|conda\s+(?:activate|deactivate|create|install|remove|env|list|run|update|info)|cargo\s+(?:build|test|run|check|clippy|fmt|add|clean|bench|doc|publish|install|update)|uv\s+(?:run|pip|sync|venv|add|remove|lock|init|python|tool))(?:\s|$)|export\s+[A-Za-z_][A-Za-z0-9_]*=)/;

const ARG_SHELL_RE =
  /^(?:python|bash|sh|zsh|node|cat|cd|ls|rm|cp|mv|grep|rg|awk|sed|curl|wget|ssh|tar)\s+(?:-{1,2}[A-Za-z0-9]|[.~/]|[\w-]+\/|[\w-]+\.[A-Za-z0-9]{1,8}(?:\s|$)|['"`]|https?:\/\/)/;

export function sourceKey(source: Source): string {
  return `${source.scope ?? ""}|${source.path ?? ""}|${source.title.trim()}`;
}

/** Defensively detects residual raw bash/code-fence lines from historical sessions (strict O(N), preserves prose titles). */
export function isRawShellOrCodeLine(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/^```|```$/m.test(trimmed) || trimmed.startsWith("#!/") || trimmed.startsWith("$ ")) return true;
  return ALWAYS_RAW_SHELL_RE.test(trimmed) || SUBCMD_SHELL_RE.test(trimmed) || ARG_SHELL_RE.test(trimmed);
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
  if (!zh()) return step.label;
  if (step.sources && clean.length === 0 && (step.kind === "memory" || step.kind === "knowledge")) {
    return step.kind === "knowledge" ? "读取知识库 0 篇" : "召回记忆 0 条";
  }
  if (!count) return step.label;
  if (step.kind === "knowledge") return title ? `读取知识库：《${title}》${count > 1 ? "等 " + count + " 篇" : ""}` : `读取知识库 ${count} 篇`;
  return `召回记忆 ${count} 条`;
}

/** Query memory list strictly aligned with I613-F1 contract: never pass `projectCwd` on global lookups or blank cwds. */
export async function listMemoryItemsForSource(
  memory: NonNullable<DroneClient["memory"]> | undefined,
  scope: Source["scope"],
  cwd?: string,
) {
  if (!memory) return [];
  if (scope === "global") return memory.list("global");
  const trimmedCwd = cwd?.trim();
  if (trimmedCwd) return memory.list(scope, trimmedCwd);
  return scope === "project" ? [] : memory.list("global");
}

export async function openSourceDetail(
  source: Source,
  kind: ProcessTraceStep["kind"],
  opts: { session?: string; client?: DroneClient; cwd?: string },
) {
  const { session, client, cwd } = opts;
  if (!session || !client) return;
  const cur = selection();
  if (cur && cur.session === session && sourceKey(cur.source) === sourceKey(source)) {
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
      const list = await listMemoryItemsForSource(client.memory, source.scope, cwd);
      const matches = list.filter((item) => item.title === source.title);
      if (matches.length === 1) content = matches[0]?.content;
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
          paddingHorizontal: SPACE.sm,
          paddingVertical: SPACE.smOptical,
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
      <If when={!props.rail && selection()?.session === props.session && Boolean(selection()?.source) && sourceKey(selection()!.source) === sourceKey(props.source)}>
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
    <View testID="turn-memory" style={{ width: "100%", minWidth: 0, padding: SPACE.md, gap: SPACE.smOptical, backgroundColor: palette().canvas, overflow: "hidden" }}>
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
                  <View style={{ width: "100%", minWidth: 0, gap: SPACE.smOptical, paddingBottom: SPACE.sm }}>
                    <Text
                      testID={`turn-sources-header-${kind()}`}
                      style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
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
