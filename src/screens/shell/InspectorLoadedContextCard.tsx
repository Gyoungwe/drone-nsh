import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { getSessionMessageLru } from "../../app/session-message-lru";
import type { DroneClient, LoadedResourceFile, SessionLoadedResources } from "../../client";
import { language } from "../../i18n";
import { s3 } from "../../lib/stage3-strings";
import { MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  EMPTY_TURN_ROUTE_STATE,
  extractLatestTurnRouteFromMessages,
  formatCapabilityChipLabel,
  formatDiagnosticSummary,
  formatDomainLabel,
  hasRouteDiagnosticContent,
  mergeTurnRouteFromStageEvent,
  type LoadedCapabilityEntry,
  type TurnRouteDiagnosticState,
} from "./inspector-route-context";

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

function capabilityChipColors(status: LoadedCapabilityEntry["status"]) {
  const p = palette();
  if (status === "error") return { bg: p.destructiveSurface, fg: p.destructive };
  if (status === "running") return { bg: p.warnSurface, fg: p.warn };
  return { bg: p.okSurface, fg: p.ok };
}

/**
 * Collapsible 「路由与已加载能力」 diagnostic card in Right Inspector Overview:
 * Surfaces current-turn matched scientific domains & unlocked skills alongside loaded
 * AGENTS.md / SYSTEM.md files and extension load errors (Zero Box-in-Box).
 */
export function InspectorLoadedContextCard(props: {
  readonly client?: DroneClient;
  readonly sessionId?: string | null;
  readonly defaultOpen?: boolean;
}) {
  const zh = () => language() === "zh";
  const strings = () => s3(zh());
  const resourcesEntry = signal<{ readonly client: DroneClient; readonly sid: string; readonly data: SessionLoadedResources } | null>(null);
  const routeEntry = signal<{ readonly client: DroneClient; readonly sid: string; readonly state: TurnRouteDiagnosticState } | null>(null);
  const panelOpen = signal(props.defaultOpen ?? true);
  const filesExpanded = signal(false);

  const resources = (): SessionLoadedResources | null => {
    const entry = resourcesEntry();
    return entry && entry.client === props.client && entry.sid === props.sessionId ? entry.data : null;
  };
  const routeState = (): TurnRouteDiagnosticState => {
    const entry = routeEntry();
    return entry && entry.client === props.client && entry.sid === props.sessionId ? entry.state : EMPTY_TURN_ROUTE_STATE;
  };

  effect(() => {
    const client = props.client;
    const sid = props.sessionId;
    if (untracked(() => filesExpanded())) {
      queueMicrotask(() => {
        if (props.client === client && props.sessionId === sid) filesExpanded.set(false);
      });
    }
    if (!client || !sid) return;

    let cancelled = false;
    const loadResources = client.sessions?.loadedResources;
    if (loadResources) {
      void Promise.resolve()
        .then(() => loadResources(sid))
        .then(
          (res) => { if (!cancelled && res && res.sessionId === sid) resourcesEntry.set({ client, sid, data: res }); },
          () => { /* Older host or unloaded session: show nothing for static files. */ },
        );
    }

    const cached = getSessionMessageLru(client).get(sid);
    if (cached?.messages?.length) {
      const fromCache = extractLatestTurnRouteFromMessages(cached.messages);
      if (hasRouteDiagnosticContent(fromCache)) {
        queueMicrotask(() => {
          if (cancelled) return;
          const cur = untracked(() => routeEntry());
          if (!cur || cur.client !== client || cur.sid !== sid || !hasRouteDiagnosticContent(cur.state)) {
            routeEntry.set({ client, sid, state: fromCache });
          }
        });
      }
    } else if (typeof client.sessions?.get === "function") {
      void Promise.resolve()
        .then(() => client.sessions.get(sid))
        .then(
          (detail) => {
            if (cancelled || !detail?.messages?.length) return;
            const extracted = extractLatestTurnRouteFromMessages(detail.messages);
            const cur = routeEntry();
            const hasLive = Boolean(cur && cur.client === client && cur.sid === sid && hasRouteDiagnosticContent(cur.state));
            if (hasRouteDiagnosticContent(extracted) && !hasLive) {
              routeEntry.set({ client, sid, state: extracted });
            }
          },
          () => { /* Minimal mock or unloaded session: rely on live events. */ },
        );
    }

    const unsubscribe = client.events?.subscribe?.((event) => {
      if (cancelled || event.type !== "tool_stage" || event.sessionId !== sid) return;
      routeEntry.update((cur) => {
        const base = cur && cur.client === client && cur.sid === sid ? cur.state : EMPTY_TURN_ROUTE_STATE;
        return { client, sid, state: mergeTurnRouteFromStageEvent(base, event) };
      });
    });

    cleanup(() => {
      cancelled = true;
      unsubscribe?.();
    });
  });

  const rows = () => loadedContextRows(resources());
  const errors = () => resources()?.extensionErrors ?? [];
  const visibleRows = () => (filesExpanded() ? rows() : rows().slice(0, PREVIEW_LIMIT));
  const hasRoute = () => hasRouteDiagnosticContent(routeState());
  const hasStatic = () => rows().length > 0 || errors().length > 0;
  const hasAny = () => hasRoute() || hasStatic();
  const fileName = (row: LoadedRow) => row.file.displayPath || row.file.path;
  const summaryText = () =>
    formatDiagnosticSummary({
      domainCount: routeState().domains.length,
      skillCount: routeState().unlockedSkills.length,
      toolCount: routeState().otherCapabilities.length,
      contextCount: rows().length,
      errorCount: errors().length,
      zh: zh(),
    });

  const totalBadgeCount = () =>
    routeState().domains.length +
    routeState().unlockedSkills.length +
    routeState().otherCapabilities.length +
    rows().length;

  return (
    <If when={hasAny()}>
      <View
        testID="inspector-loaded-context"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: SPACE.sm,
          gap: SPACE.sm,
        }}
      >
        <PressableRow
          testID="inspector-loaded-context-toggle"
          accessibilityLabel={panelOpen() ? strings().routingCollapseLabel : strings().routingExpandLabel}
          radius={RADIUS.control}
          onPress={() => panelOpen.set(!panelOpen())}
          style={{
            minHeight: CARBON_DENSITY.compact.row,
            paddingHorizontal: SPACE.xs,
            paddingVertical: SPACE.xs,
            gap: SPACE.xxs,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <UiIcon
                name={panelOpen() ? "chevron-down" : "chevron-right"}
                size={13}
                color={palette().inkMuted}
                strokeWidth={1.7}
              />
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontWeight: "600",
                  color: palette().inkMuted,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {strings().routingCardTitle}
              </Text>
            </View>
            <If when={totalBadgeCount() > 0}>
              <MetaTag>{String(totalBadgeCount())}</MetaTag>
            </If>
          </View>
          <If when={Boolean(summaryText())}>
            <Text
              testID="inspector-loaded-context-summary"
              style={{
                paddingLeft: SPACE.lg,
                fontSize: TYPOGRAPHY.fontSize.dense,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {summaryText()}
            </Text>
          </If>
        </PressableRow>

        <If when={panelOpen()}>
          <View testID="inspector-loaded-context-body" style={{ paddingHorizontal: SPACE.xs, gap: SPACE.sm }}>
            <If when={hasRoute()}>
              <View testID="inspector-route-section" style={{ gap: SPACE.smOptical }}>
                <If when={routeState().domains.length > 0}>
                  <View style={{ gap: SPACE.xs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                      {strings().routingSectionDomains}
                    </Text>
                    <View testID="inspector-route-domains" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                      <Each of={routeState().domains} key={(d) => d}>
                        {(domainId) => (
                          <View
                            testID={`inspector-route-domain-${domainId()}`}
                            style={{
                              backgroundColor: palette().surfaceSubtle,
                              borderWidth: 1,
                              borderColor: palette().border,
                              paddingHorizontal: SPACE.smOptical,
                              paddingVertical: SPACE.xxs,
                              borderRadius: RADIUS.tag,
                            }}
                          >
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().primary }}>
                              {formatDomainLabel(domainId(), zh())}
                            </Text>
                          </View>
                        )}
                      </Each>
                    </View>
                  </View>
                </If>

                <If when={routeState().unlockedSkills.length > 0}>
                  <View style={{ gap: SPACE.xs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                      {strings().routingSectionSkills}
                    </Text>
                    <View testID="inspector-route-skills" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                      <Each of={routeState().unlockedSkills} key={(s) => s.key}>
                        {(skill) => {
                          const colors = () => capabilityChipColors(skill().status);
                          return (
                            <View
                              testID={`inspector-route-skill-${skill().name}`}
                              style={{
                                backgroundColor: colors().bg,
                                paddingHorizontal: SPACE.smOptical,
                                paddingVertical: SPACE.xxs,
                                borderRadius: RADIUS.tag,
                              }}
                            >
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: colors().fg, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                                {formatCapabilityChipLabel(skill())}
                              </Text>
                            </View>
                          );
                        }}
                      </Each>
                    </View>
                  </View>
                </If>

                <If when={routeState().otherCapabilities.length > 0}>
                  <View style={{ gap: SPACE.xs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                      {strings().routingSectionTools}
                    </Text>
                    <View testID="inspector-route-tools" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                      <Each of={routeState().otherCapabilities} key={(c) => c.key}>
                        {(cap) => (
                          <MetaTag testID={`inspector-route-tool-${cap().name}`}>
                            {formatCapabilityChipLabel(cap())}
                          </MetaTag>
                        )}
                      </Each>
                    </View>
                  </View>
                </If>
              </View>
            </If>

            <If when={hasStatic()}>
              <View
                testID="inspector-loaded-files-section"
                style={{
                  gap: SPACE.smOptical,
                  ...(hasRoute() ? { borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.sm } : {}),
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkSubtle }}>
                    {strings().routingSectionContextFiles}
                  </Text>
                  <MetaTag>{String(rows().length)}</MetaTag>
                </View>

                <Each of={visibleRows()} key={(r) => r.key}>
                  {(row) => (
                    <View testID={`inspector-loaded-context-row-${row().key}`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                      <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {fileName(row())}
                      </Text>
                      <MetaTag>{scopeLabel(row().file.scope, zh())}</MetaTag>
                    </View>
                  )}
                </Each>

                <If when={rows().length > PREVIEW_LIMIT}>
                  <V2Button testID="inspector-loaded-context-more" variant="ghost" size="xs" onPress={() => filesExpanded.set(!filesExpanded())}>
                    {filesExpanded() ? (zh() ? "收起" : "Show less") : (zh() ? `展开其余 ${rows().length - PREVIEW_LIMIT} 个` : `Show ${rows().length - PREVIEW_LIMIT} more`)}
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
            </If>
          </View>
        </If>
      </View>
    </If>
  );
}
