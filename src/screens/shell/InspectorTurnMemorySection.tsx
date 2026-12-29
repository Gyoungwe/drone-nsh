import { Text, View } from "nsh";
import { language } from "../../i18n";
import { LabelTooltip, MetaTag, PressableRow, V2Button } from "../../primitives";
import { CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  getTurnSourceSelection, getTurnSourcesForSession, openSourceDetail, resetSource, sourceKey, turnMemory,
  type TurnSource,
} from "../conversation/Sources";
import { InspectorSectionShell } from "./InspectorSectionShell";

export const TURN_MEMORY_MAX_LIST_HEIGHT = 180;

export interface InspectorTurnMemorySectionProps {
  readonly session?: string | null;
  readonly first?: boolean;
}

function formatScopeLabel(kind: "memory" | "knowledge", scope: TurnSource["scope"], zh: boolean): string | null {
  if (kind === "knowledge") return zh ? "笔记" : "Note";
  if (scope === "global") return zh ? "全局" : "Global";
  if (scope === "project") return zh ? "项目" : "Project";
  return null;
}

/**
 * Right Inspector Overview 「本轮记忆」 section (replaces external white-box `<MemorySources>`):
 * inherits `chromeSurface`, renders single-line 36px rows + right scope `MetaTag`, and auto-fades at 180px.
 */
export function InspectorTurnMemorySection(props: InspectorTurnMemorySectionProps) {
  const zh = () => language() === "zh";
  const memoryItems = () => getTurnSourcesForSession(props.session, "memory");
  const knowledgeItems = () => getTurnSourcesForSession(props.session, "knowledge");
  const current = () => getTurnSourceSelection(props.session);
  const totalCount = () => memoryItems().length + knowledgeItems().length;

  const renderSourceRow = (source: TurnSource, kind: "memory" | "knowledge", index: number) => {
    const scopeText = formatScopeLabel(kind, source.scope, zh());
    return (
      <PressableRow
        testID={`turn-source-row-${kind}-${index}`}
        accessibilityLabel={scopeText ? `${source.title} · ${scopeText}` : source.title}
        tooltip={<LabelTooltip label={source.title} />}
        radius={RADIUS.control}
        onPress={() =>
          void openSourceDetail(source, kind, {
            session: props.session ?? undefined,
            client: turnMemory()?.client,
            cwd: turnMemory()?.cwd,
          })
        }
        style={{
          minHeight: CARBON_DENSITY.short.row,
          paddingHorizontal: SPACE.sm,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
        }}
      >
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {source.title}
        </Text>
        <If when={Boolean(scopeText)}>
          <MetaTag testID={`turn-source-scope-${kind}-${index}`}>{scopeText ?? ""}</MetaTag>
        </If>
      </PressableRow>
    );
  };

  return (
    <View testID="turn-memory" style={{ gap: SPACE.mdOptical }}>
      <If when={Boolean(current())}>
        <InspectorSectionShell first={props.first} testID="turn-memory-detail" title={zh() ? "本轮记忆" : "Turn Memory"}>
          <View style={{ gap: SPACE.smOptical }}>
            <V2Button testID="turn-memory-back-btn" size="xs" variant="ghost" onPress={resetSource}>
              {zh() ? "← 返回本轮来源" : "← Back to sources"}
            </V2Button>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
              {current()?.source.title ?? ""}
            </Text>
            <Text testID="source-original" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().ink }}>
              {current()?.content ?? ""}
            </Text>
          </View>
        </InspectorSectionShell>
      </If>

      <If when={!current() && totalCount() === 0}>
        <InspectorSectionShell first={props.first} testID="turn-memory-section" title={zh() ? "本轮记忆" : "Turn Memory"} count={0}>
          <Text testID="turn-sources-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {zh() ? "本轮暂无引用" : "No turn references"}
          </Text>
        </InspectorSectionShell>
      </If>

      <If when={!current() && memoryItems().length > 0}>
        <InspectorSectionShell
          first={props.first}
          testID="turn-sources-header-memory"
          title={zh() ? "本轮记忆" : "Turn Memory"}
          count={memoryItems().length}
          maxListHeight={TURN_MEMORY_MAX_LIST_HEIGHT}
          scrollTestID="turn-memory-scroll"
          contentStyle={{ gap: SPACE.xxs }}
        >
          <Each of={memoryItems()} key={(item, idx) => `${sourceKey(item)}|${idx}`}>
            {(item, idx) => renderSourceRow(item(), "memory", idx())}
          </Each>
        </InspectorSectionShell>
      </If>

      <If when={!current() && knowledgeItems().length > 0}>
        <InspectorSectionShell
          first={props.first && memoryItems().length === 0}
          testID="turn-sources-header-knowledge"
          title={zh() ? "本轮知识库" : "Turn Knowledge"}
          count={knowledgeItems().length}
          maxListHeight={TURN_MEMORY_MAX_LIST_HEIGHT}
          scrollTestID="turn-knowledge-scroll"
          contentStyle={{ gap: SPACE.xxs }}
        >
          <Each of={knowledgeItems()} key={(item, idx) => `${sourceKey(item)}|${idx}`}>
            {(item, idx) => renderSourceRow(item(), "knowledge", idx())}
          </Each>
        </InspectorSectionShell>
      </If>
    </View>
  );
}
