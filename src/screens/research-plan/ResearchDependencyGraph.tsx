import { Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ResearchTicketSnapshot } from "../../client/research-plan-types";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  computeDagLayers,
  computeInvalidationImpact,
  shortSha,
  ticketKindLabel,
  ticketStatusLabel,
  ticketStatusTone,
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
  const selectedId = signal<string | null>(props.tickets[0]?.ticketId ?? null);

  const layers = () => computeDagLayers(props.tickets);
  const impact = () => computeInvalidationImpact(props.tickets);

  const dependentsMap = () => {
    const out = new Map<string, ResearchTicketSnapshot[]>();
    for (const t of props.tickets) {
      for (const dep of t.deps) {
        const list = out.get(dep);
        if (list) list.push(t);
        else out.set(dep, [t]);
      }
    }
    return out;
  };

  const selectedTicket = () =>
    props.tickets.find((t) => t.ticketId === selectedId()) ?? props.tickets[0] ?? null;

  const nodeAccentColor = (ticket: ResearchTicketSnapshot): string => {
    const pal = p();
    if (ticket.status === "invalidated") return pal.warn;
    if (ticket.status === "blocked" || ticket.status === "failed") return pal.destructive;
    if (ticket.status === "done") return pal.ok;
    if (ticket.status === "running" || ticket.status === "claimed") return pal.primary;
    return pal.borderStrong;
  };

  const nodeSurfaceBg = (ticket: ResearchTicketSnapshot): string => {
    const pal = p();
    if (ticket.status === "invalidated") return pal.warnSurface;
    if (ticket.status === "blocked" || ticket.status === "failed") return pal.destructiveSurface;
    if (ticket.status === "done") return pal.okSurface;
    return pal.surface;
  };

  return (
    <View
      testID={props.testID ?? "research-dependency-graph"}
      style={{ gap: 10, flex: 1, minHeight: 0 }}
    >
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
            {isZh()
              ? `失效波及 (${impact().invalidatedIds.size})`
              : `Invalidated (${impact().invalidatedIds.size})`}
          </StatusChip>
          <StatusChip tone="ok">
            {isZh()
              ? `无关分支保持完成 (${impact().preservedDoneIds.size})`
              : `Preserved Done (${impact().preservedDoneIds.size})`}
          </StatusChip>
          <StatusChip tone="working">
            {isZh() ? "运行中 / 就绪" : "Running / Ready"}
          </StatusChip>
        </View>
        <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {isZh()
            ? `${layers().length} 拓扑层 · ${props.tickets.length} 节点`
            : `${layers().length} layers · ${props.tickets.length} nodes`}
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

                <Each of={col().tickets} key={(t) => t.ticketId}>
                  {(ticket) => {
                    const isSelected = () => selectedTicket()?.ticketId === ticket().ticketId;
                    const isTrigger = () => impact().triggerIds.has(ticket().ticketId);
                    const outgoing = () => dependentsMap().get(ticket().ticketId) ?? [];
                    return (
                      <Button
                        testID={`dag-node-${ticket().ticketId}`}
                        selected={isSelected()}
                        onPress={() => selectedId.set(ticket().ticketId)}
                        style={{
                          borderRadius: RADIUS.control,
                          borderWidth: isSelected() ? 1.5 : 1,
                          borderColor: isSelected() ? p().primary : p().border,
                          borderLeftWidth: 3,
                          borderLeftColor: nodeAccentColor(ticket()),
                          backgroundColor: nodeSurfaceBg(ticket()),
                          padding: 9,
                          gap: 5,
                          alignItems: "stretch",
                          ...motionTransition("colors", "micro"),
                        }}
                        hoverStyle={{ backgroundColor: p().surfaceHover }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                          <Text style={{ fontSize: 11, fontWeight: "700", color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {ticket().ticketId}
                          </Text>
                          <StatusChip tone={ticketStatusTone(ticket().status)}>
                            {ticketStatusLabel(ticket().status, isZh())}
                          </StatusChip>
                        </View>

                        <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink }}>
                          {ticket().title}
                        </Text>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                          <MetaTag>{ticketKindLabel(ticket().kind, isZh())}</MetaTag>
                          <If when={isTrigger()}>
                            <MetaTag>{isZh() ? "上游变更源" : "Change root"}</MetaTag>
                          </If>
                          <If when={ticket().status === "invalidated"}>
                            <MetaTag>{isZh() ? "波及重跑" : "Rerun"}</MetaTag>
                          </If>
                          <If when={ticket().status === "done" && !isTrigger()}>
                            <MetaTag>{isZh() ? "未受波及" : "Preserved"}</MetaTag>
                          </If>
                        </View>

                        <If when={ticket().deps.length > 0}>
                          <Text style={{ fontSize: 10.5, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {`← ${ticket().deps.join(", ")}`}
                          </Text>
                        </If>

                        <If when={outgoing().length > 0}>
                          <Text
                            style={{
                              fontSize: 10.5,
                              color: outgoing().some((d) => d.status === "invalidated") ? p().warn : p().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {`→ ${outgoing().map((d) => (d.status === "invalidated" ? `${d.ticketId}!` : d.ticketId)).join(", ")}`}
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
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: p().ink }}>
                {`${selectedTicket()?.ticketId ?? ""} · ${selectedTicket()?.title ?? ""}`}
              </Text>
              <MetaTag>{selectedTicket()?.tainted ? "tainted" : "untainted"}</MetaTag>
              <If when={(selectedTicket()?.artifactDigests.length ?? 0) > 0}>
                <MetaTag>{`sha256:${shortSha(selectedTicket()?.artifactDigests[0]?.sha256)}`}</MetaTag>
              </If>
            </View>
            <Text style={{ fontSize: 11.5, color: p().inkMuted }}>
              {(() => {
                const cur = selectedTicket();
                if (!cur) return "";
                if (cur.status === "invalidated") {
                  return cur.invalidatedBy
                    ? (isZh()
                      ? `因上游 ${cur.invalidatedBy} 参数/产物版本升级被标记失效，仅需重跑本分支。`
                      : `Invalidated by upstream ${cur.invalidatedBy} update; only this branch needs rerun.`)
                    : (isZh() ? "上游变更触发局部失效，待重跑。" : "Marked invalidated by upstream update.");
                }
                if (cur.kind === "blind_review" && cur.blindVisibility === "isolated") {
                  return isZh() ? "盲审隔离中 · 提交后揭盲" : "Blind review isolated · revealed on submit";
                }
                return cur.blockerReason || cur.retryReason || cur.summary ||
                  (isZh() ? "点击右侧按钮可直达对应子会话。" : "Open the linked child session on the right.");
              })()}
            </Text>
          </View>
          <If when={Boolean(selectedTicket()?.childSessionId && props.onOpenChildSession)}>
            <V2Button
              testID={`dag-open-session-${selectedTicket()?.ticketId ?? ""}`}
              variant="primary"
              size="xs"
              onPress={() => {
                const cur = selectedTicket();
                if (cur) props.onOpenChildSession?.(cur);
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
