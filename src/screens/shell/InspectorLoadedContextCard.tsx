import { effect, signal, Text, View } from "nsh";
import type { DroneClient, LoadedResourceFile, SessionLoadedResources } from "../../client";
import { language } from "../../i18n";
import { CardFrame, MetaTag, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";

const PREVIEW_LIMIT = 4;

interface LoadedRow {
  readonly key: string;
  readonly file: LoadedResourceFile;
  readonly role: "context" | "system" | "append";
}

/** Flattens what a session loaded into display rows: context files, then SYSTEM, then APPEND_SYSTEM. */
export function loadedContextRows(res: SessionLoadedResources | null | undefined): LoadedRow[] {
  if (!res) return [];
  const rows: LoadedRow[] = (res.contextFiles ?? []).map((file, i) => ({ key: `c${i}`, file, role: "context" }));
  if (res.systemPromptSource) rows.push({ key: "s", file: res.systemPromptSource, role: "system" });
  (res.appendSystemPromptSources ?? []).forEach((file, i) => rows.push({ key: `a${i}`, file, role: "append" }));
  return rows;
}

function scopeLabel(scope: LoadedResourceFile["scope"], zh: boolean): string {
  if (scope === "global") return zh ? "全局" : "Global";
  if (scope === "ancestor") return zh ? "祖先" : "Parent";
  return zh ? "项目" : "Project";
}

/**
 * 「已加载指令与上下文」: the AGENTS.md / SYSTEM.md / APPEND_SYSTEM.md files the active session
 * really loaded. Takes no space when there is nothing to show or the host is too old to say.
 */
export function InspectorLoadedContextCard(props: { readonly client?: DroneClient; readonly sessionId?: string | null }) {
  const zh = () => language() === "zh";
  const resources = signal<SessionLoadedResources | null>(null);
  const expanded = signal(false);

  effect(() => {
    const client = props.client;
    const sid = props.sessionId;
    resources.set(null);
    expanded.set(false);
    const load = client?.sessions.loadedResources;
    if (!client || !sid || !load) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => client.sessions.loadedResources!(sid))
      .then(
        (res) => { if (!cancelled && res && res.sessionId === sid) resources.set(res); },
        () => { /* Older host or unloaded session: show nothing. */ },
      );
    return () => { cancelled = true; };
  });

  const rows = () => loadedContextRows(resources());
  const errors = () => resources()?.extensionErrors ?? [];
  const visibleRows = () => (expanded() ? rows() : rows().slice(0, PREVIEW_LIMIT));
  const fileName = (row: LoadedRow) => row.file.displayPath || row.file.path;

  return (
    <If when={rows().length > 0 || errors().length > 0}>
      <CardFrame
        density="compact"
        testID="inspector-loaded-context"
        title={zh() ? "已加载指令与上下文" : "Loaded instructions & context"}
        trailing={<MetaTag>{String(rows().length)}</MetaTag>}
      >
        <View style={{ gap: 5 }}>
          <Each of={visibleRows()} key={(r) => r.key}>
            {(row) => (
              <View testID={`inspector-loaded-context-row-${row().key}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {fileName(row())}
                </Text>
                <MetaTag>{scopeLabel(row().file.scope, zh())}</MetaTag>
              </View>
            )}
          </Each>
          <If when={rows().length > PREVIEW_LIMIT}>
            <V2Button testID="inspector-loaded-context-more" variant="ghost" size="xs" onPress={() => expanded.set(!expanded())}>
              {expanded() ? (zh() ? "收起" : "Show less") : (zh() ? `展开其余 ${rows().length - PREVIEW_LIMIT} 个` : `Show ${rows().length - PREVIEW_LIMIT} more`)}
            </V2Button>
          </If>
          <Each of={errors()} key={(e) => e.path}>
            {(err) => (
              <Text testID="inspector-loaded-context-error" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().warn }}>
                {(zh() ? "扩展未能加载：" : "Extension failed to load: ") + `${err().path.replace(/^\/(?:Users|home)\/[^/]+/, "~")} · ${err().error}`}
              </Text>
            )}
          </Each>
        </View>
      </CardFrame>
    </If>
  );
}
