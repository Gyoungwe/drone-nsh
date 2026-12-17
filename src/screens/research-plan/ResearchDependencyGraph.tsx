import { Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ResearchTicketSnapshot } from "../../client/research-plan-types";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { taintLabel } from "./taint-label";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  computeDagLayers,
  computeInvalidationImpact,
  isBlindDraftIsolated,
  shortSha,
  ticketKindLabel,
  ticketStatusLabel,
  ticketStatusTone,
  truncateText,
} from "./research-plan-helpers";

export interface ResearchDependencyGraphProps {
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly onOpenChildSession?: (ticket: ResearchTicketSnapshot) => void;
  readonly testID?: string;
}

/**
 * On-demand topological DAG dependency & invalidation-wave view.
 * Clearly distinguishes upstream change triggers, invalidated downstream nodes,
 * and unaffected `done` branches with zero dynamic blur and 1-click child-session navigation.
 */
export function ResearchDependencyGraph(props: ResearchDependencyGraphProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const selectedId = signal<string | null>(props.tickets[0]?.id ?? null);

  const layers = () => computeDagLayers(props.tickets);
  const impact = () => computeInvalidationImpact(props.tickets);

  const dependentsMap = () => {
    const out = new Map<string, ResearchTicketSnapshot[]>();
    for (const t of props.tickets) {
      for (const dep of t.deps) {
        if (dep === t.id) continue;
        const list = out.get(dep);
        if (list) list.push(t);
        else out.set(dep, [t]);
      }
    }
    return out;
  };

  const selectedTicket = () =>
    props.tickets.find((t) => t.id === selectedId()) ?? props.tickets[0] ?? null;

  const selectedIsolated = () => {
    const cur = selectedTicket();
    return cur ? isBlindDraftIsolated(cur) : false;
  };

  const nodeAccentColor = (ticket: ResearchTicketSnapshot, isTrigger: boolean): string => {
    const pal = p();
    if (ticket.status === "invalidated" || isTrigger) return pal.warn;
    if (ticket.status === "blocked" || ticket.status === "failed") return pal.destructive;
    if (ticket.status === "done") return pal.ok;
    if (ticket.status === "running" || ticket.status === "claimed") return pal.primary;
    return pal.borderStrong;
  };

  const nodeSurfaceBg = (ticket: ResearchTicketSnapshot, isTrigger: boolean): string => {
    const pal = p();
    if (ticket.status === "invalidated") return pal.warnSurface;
    if (ticket.status === "blocked" || ticket.status === "failed") return pal.destructiveSurface;
    if (isTrigger) return pal.surfaceSubtle;
    if (ticket.status === "done") return pal.okSurface;
    return pal.surface;
  };

  const formatIdList = (ids: readonly string[]) =>
    ids.length <= 4 ? ids.join(", ") : `${ids.slice(0, 4).join(", ")} +${ids.length - 4}`;

  return (
    <View testID={props.testID ?? "research-dependency-graph"} style={{ gap: 10, flex: 1, minHeight: 0 }}>
      {/* Compact legend highlighting invalidation wave vs preserved done branches */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: RADIUS.control,
          ...surfaceProps("card"),
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <StatusChip tone="warn">
            {isZh() ? `失效波及 (${impact().invalidatedIds.size})` : `Invalidated (${impact().invalidatedIds.size})`}
          </StatusChip>
          <StatusChip tone="ok">
            {isZh() ? `无关分支保持完成 (${impact().preservedDoneIds.size})` : `Preserved Done (${impact().preservedDoneIds.size})`}
          </StatusChip>
          <StatusChip tone="working">{isZh() ? "运行中 / 就绪" : "Running / Ready"}</StatusChip>
        </View>
        <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {isZh() ? `${layers().length} 拓扑层 · ${props.tickets.length} 节点` : `${layers().length} layers · ${props.tickets.length} nodes`}
        </Text>
      </View>

      {/* Topological columns arranged left-to-right */}
      <Scroll horizontal={true} style={{ flexGrow: 0 }} contentStyle={{ gap: 12, paddingBottom: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <Each of={layers()} key={(col) => String(col.depth)}>
            {(col) => (
              <View
                testID={`dag-layer-${col().depth}`}
                style={{
                  width: 224,
                  gap: 8,
                  padding: 10,
                  borderRadius: RADIUS.panel,
                  backgroundColor: p().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: p().border,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {isZh() ? `阶段 L${col().depth}` : `Stage L${col().depth}`}
                  </Text>
                  <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`${col().tickets.length}`}
                  </Text>
                </View>

                <Each of={col().tickets} key={(t) => t.id}>
                  {(ticket) => {
                    const isSelected = () => selectedTicket()?.id === ticket().id;
                    const isTrigger = () => impact().triggerIds.has(ticket().id);
                    const isPreserved = () => impact().preservedDoneIds.has(ticket().id);
                    const outgoing = () => dependentsMap().get(ticket().id) ?? [];
                    return (
                      <Button
                        testID={`dag-node-${ticket().id}`}
                        selected={isSelected()}
                        onPress={() => selectedId.set(ticket().id)}
                        style={{
                          borderRadius: RADIUS.control,
                          borderWidth: isSelected() ? 1.5 : 1,
                          borderColor: isSelected() ? p().primary : p().border,
                          borderLeftWidth: 3,
                          borderLeftColor: nodeAccentColor(ticket(), isTrigger()),
                          backgroundColor: nodeSurfaceBg(ticket(), isTrigger()),
                          padding: 9,
                          gap: 5,
                          alignItems: "stretch",
                          ...motionTransition("colors", "micro"),
                        }}
                        hoverStyle={{ backgroundColor: p().surfaceHover }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                          <Text style={{ fontSize: 11, fontWeight: "700", color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {ticket().id}
                          </Text>
                          <StatusChip tone={ticketStatusTone(ticket().status)}>
                            {ticketStatusLabel(ticket().status, isZh())}
                          </StatusChip>
                        </View>

                        <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
                          {truncateText(ticket().title, 56)}
                        </Text>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                          <MetaTag>{ticketKindLabel(ticket().kind, isZh())}</MetaTag>
                          <If when={isTrigger()}>
                            <MetaTag>{isZh() ? "上游变更源" : "Change root"}</MetaTag>
                          </If>
                          <If when={ticket().status === "invalidated"}>
                            <MetaTag>{isZh() ? "波及重跑" : "Rerun"}</MetaTag>
                          </If>
                          <If when={isPreserved()}>
                            <MetaTag>{isZh() ? "未受波及" : "Preserved"}</MetaTag>
                          </If>
                        </View>

                        <If when={ticket().deps.length > 0}>
                          <Text style={{ fontSize: 10.5, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                            {`← ${formatIdList(ticket().deps)}`}
                          </Text>
                        </If>

                        <If when={outgoing().length > 0}>
                          <Text
                            style={{
                              fontSize: 10.5,
                              color: outgoing().some((d) => d.status === "invalidated") ? p().warn : p().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {`→ ${formatIdList(outgoing().map((d) => (d.status === "invalidated" ? `${d.id}!` : d.id)))}`}
                          </Text>
                        </If>
                      </Button>
                    );
                  }}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </Scroll>

      {/* Selected node inspection & 1-click child-session jump */}
      <If when={selectedTicket() !== null}>
        <View
          testID="dag-selected-detail"
          style={{
            ...surfaceProps("card"),
            borderRadius: RADIUS.control,
            padding: 10,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <View style={{ gap: 3, flex: 1, minWidth: 180 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {`${selectedTicket()?.id ?? ""} · ${truncateText(selectedTicket()?.title, 72)}`}
              </Text>
              <MetaTag tone={selectedTicket()?.tainted ? "warn" : "accent"}>
                {taintLabel(Boolean(selectedTicket()?.tainted), isZh())}
              </MetaTag>
              <If when={!selectedIsolated() && Boolean(shortSha(selectedTicket()?.artifactDigests[0]?.sha256))}>
                <MetaTag>{`sha256:${shortSha(selectedTicket()?.artifactDigests[0]?.sha256)}`}</MetaTag>
              </If>
            </View>
            <Text style={{ fontSize: 11.5, color: p().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
              {(() => {
                const cur = selectedTicket();
                if (!cur) return "";
                if (isBlindDraftIsolated(cur)) {
                  return isZh() ? "盲审隔离中 · 完成后揭盲" : "Blind review isolated · revealed on completion";
                }
                if (cur.status === "invalidated") {
                  return cur.invalidatedBy
                    ? (isZh()
                      ? `因上游 ${cur.invalidatedBy} 参数/产物版本升级被标记失效，仅需重跑本分支。`
                      : `Invalidated by upstream ${cur.invalidatedBy} update; only this branch needs rerun.`)
                    : (isZh() ? "上游变更触发局部失效，待重跑。" : "Marked invalidated by upstream update.");
                }
                return truncateText(
                  cur.blockerReason || cur.retryReason || cur.summary ||
                  (isZh() ? "点击右侧按钮可直达对应子会话。" : "Open the linked child session on the right."),
                  180,
                );
              })()}
            </Text>
          </View>
          <If when={!selectedIsolated() && Boolean(selectedTicket()?.childSessionId && props.onOpenChildSession)}>
            <V2Button
              testID={`dag-open-session-${selectedTicket()?.id ?? ""}`}
              variant="primary"
              size="xs"
              onPress={() => {
                const cur = selectedTicket();
                if (cur && !isBlindDraftIsolated(cur)) props.onOpenChildSession?.(cur);
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: p().primaryForeground }}>
                  {isZh() ? "直达子会话" : "Open Child Session"}
                </Text>
                <UiIcon name="external-link" size={11} color={p().primaryForeground} strokeWidth={1.8} />
              </View>
            </V2Button>
          </If>
        </View>
      </If>
    </View>
  );
}
