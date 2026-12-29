import { cleanup, Clipboard, effect, signal, Text, untracked, View } from "nsh";
import { getSessionMessageLru } from "../../app/session-message-lru";
import type { DroneClient, LoadedResourceFile, SessionLoadedResources } from "../../client";
import { language } from "../../i18n";
import { s3 } from "../../lib/stage3-strings";
import { CopyActionButton, InlineCount, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  EMPTY_TURN_ROUTE_STATE, extractLatestTurnRouteFromMessages, formatCapabilityChipLabel, formatDiagnosticSummary,
  formatDomainLabel, hasRouteDiagnosticContent, mergeTurnRouteFromStageEvent,
  type LoadedCapabilityEntry, type TurnRouteDiagnosticState,
} from "./inspector-route-context";
import { InspectorSectionShell } from "./InspectorSectionShell";

const PREVIEW_LIMIT = 4;
const CONTEXT_MAX_LIST_HEIGHT = 240;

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

/** Extracts a concise package or filename from a raw extension path for human-readable summaries. */
export function extractExtensionErrorName(rawPath: string | null | undefined): string {
  const normalized = String(rawPath ?? "").replace(/\\/g, "/").trim();
  const pkgMatch = normalized.match(/(?:^|\/)node_modules\/(?:@[^/]+\/)?([^/]+)(?:\/|$)/);
  if (pkgMatch?.[1]) return pkgMatch[1];
  return normalized.split("/").filter(Boolean).pop() || normalized || "extension";
}

/** Formats a calm single-line human summary for extension load errors (zero raw disk paths). */
export function formatExtensionErrorHeadline(
  errors: readonly { readonly path?: string | null; readonly error?: string | null }[] | null | undefined,
  zh: boolean,
): string {
  if (!errors?.length) return "";
  const firstName = extractExtensionErrorName(errors[0]?.path);
  if (errors.length === 1) return zh ? `1 个扩展加载异常 · ${firstName}` : `1 extension load issue · ${firstName}`;
  return zh ? `${errors.length} 个扩展加载异常 · ${firstName} 等` : `${errors.length} extension load issues · ${firstName} +${errors.length - 1}`;
}

const compactHomePath = (rawPath: string | null | undefined): string =>
  String(rawPath ?? "").replace(/^\/(?:Users|home)\/[^/]+/, "~");

const scopeLabel = (scope: LoadedResourceFile["scope"], zh: boolean): string =>
  scope === "global" ? (zh ? "全局" : "Global") : scope === "ancestor" ? (zh ? "祖先" : "Parent") : (zh ? "项目" : "Project");

function capabilityChipColors(status: LoadedCapabilityEntry["status"]) {
  const p = palette();
  if (status === "error") return { bg: p.destructiveSurface, fg: p.destructive };
  if (status === "running") return { bg: p.warnSurface, fg: p.warn };
  return { bg: p.okSurface, fg: p.ok };
}

/**
 * Collapsible 「路由与已加载能力」 section in Right Inspector Overview:
 * Uses `InspectorSectionShell` + `<InlineCount>` static counts + human-readable collapsible extension errors.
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
  const errorDetailOpen = signal(false);

  const resources = (): SessionLoadedResources | null => {
    const entry = resourcesEntry();
    return entry && entry.client === props.client && entry.sid === props.sessionId ? entry.data : null;
  };
  const routeState = (): TurnRouteDiagnosticState => {
    const entry = routeEntry();
    return entry && entry.client === props.client && entry.sid === props.sessionId ? entry.state : EMPTY_TURN_ROUTE_STATE;
  };

  effect(() => {
    const client = props.client, sid = props.sessionId;
    if (untracked(() => filesExpanded() || errorDetailOpen())) {
      queueMicrotask(() => {
        if (props.client === client && props.sessionId === sid) { filesExpanded.set(false); errorDetailOpen.set(false); }
      });
    }
    if (!client || !sid) return;

    let cancelled = false;
    const loadResources = client.sessions?.loadedResources;
    if (loadResources) {
      void Promise.resolve().then(() => loadResources(sid)).then(
        (res) => { if (!cancelled && res && res.sessionId === sid) resourcesEntry.set({ client, sid, data: res }); },
        () => {},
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
      void Promise.resolve().then(() => client.sessions.get(sid)).then(
        (detail) => {
          if (cancelled || !detail?.messages?.length) return;
          const extracted = extractLatestTurnRouteFromMessages(detail.messages);
          const cur = routeEntry();
          const hasLive = Boolean(cur && cur.client === client && cur.sid === sid && hasRouteDiagnosticContent(cur.state));
          if (hasRouteDiagnosticContent(extracted) && !hasLive) routeEntry.set({ client, sid, state: extracted });
        },
        () => {},
      );
    }

    const unsubscribe = client.events?.subscribe?.((event) => {
      if (cancelled || event.type !== "tool_stage" || event.sessionId !== sid) return;
      routeEntry.update((cur) => {
        const base = cur && cur.client === client && cur.sid === sid ? cur.state : EMPTY_TURN_ROUTE_STATE;
        return { client, sid, state: mergeTurnRouteFromStageEvent(base, event) };
      });
    });

    cleanup(() => { cancelled = true; unsubscribe?.(); });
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
      domainCount: routeState().domains.length, skillCount: routeState().unlockedSkills.length,
      toolCount: routeState().otherCapabilities.length, contextCount: rows().length, errorCount: errors().length, zh: zh(),
    });
  const totalCount = () =>
    routeState().domains.length + routeState().unlockedSkills.length + routeState().otherCapabilities.length + rows().length;
  const copyErrorDetails = async (): Promise<boolean> => {
    const payload = errors()
      .map((e) => [compactHomePath(e?.path).trim(), String(e?.error ?? "").trim()].filter(Boolean).join("\n"))
      .filter(Boolean)
      .join("\n\n");
    if (!payload) return false;
    try { return (await Clipboard.writeText(payload)) !== "failed"; } catch { return false; }
  };

  return (
    <If when={hasAny()}>
      <InspectorSectionShell
        testID="inspector-loaded-context"
        toggleTestID="inspector-loaded-context-toggle"
        bodyTestID="inspector-loaded-context-body"
        scrollTestID="inspector-loaded-context-scroll"
        title={strings().routingCardTitle}
        collapsible
        open={panelOpen()}
        onToggle={() => panelOpen.set(!panelOpen())}
        toggleAccessibilityLabel={panelOpen() ? strings().routingCollapseLabel : strings().routingExpandLabel}
        summary={summaryText()}
        summaryTestID="inspector-loaded-context-summary"
        count={totalCount() > 0 ? totalCount() : undefined}
        alertLabel={errors().length > 0 ? (zh() ? `${errors().length} 异常` : `${errors().length} err`) : undefined}
        maxListHeight={CONTEXT_MAX_LIST_HEIGHT}
        contentStyle={{ paddingHorizontal: SPACE.xs, gap: SPACE.sm }}
      >
        <If when={hasRoute()}>
          <View testID="inspector-route-section" style={{ gap: SPACE.smOptical }}>
            <If when={routeState().domains.length > 0}>
              <View style={{ gap: SPACE.xs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{strings().routingSectionDomains}</Text>
                <View testID="inspector-route-domains" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                  <Each of={routeState().domains} key={(d) => d}>
                    {(domainId) => (
                      <View
                        testID={`inspector-route-domain-${domainId()}`}
                        style={{ backgroundColor: palette().surfaceSubtle, borderWidth: 1, borderColor: palette().border, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag }}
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
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{strings().routingSectionSkills}</Text>
                <View testID="inspector-route-skills" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                  <Each of={routeState().unlockedSkills} key={(s) => s.key}>
                    {(skill) => {
                      const colors = () => capabilityChipColors(skill().status);
                      return (
                        <View
                          testID={`inspector-route-skill-${skill().name}`}
                          style={{ backgroundColor: colors().bg, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag }}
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
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{strings().routingSectionTools}</Text>
                <View testID="inspector-route-tools" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs }}>
                  <Each of={routeState().otherCapabilities} key={(c) => c.key}>
                    {(cap) => <MetaTag testID={`inspector-route-tool-${cap().name}`}>{formatCapabilityChipLabel(cap())}</MetaTag>}
                  </Each>
                </View>
              </View>
            </If>
          </View>
        </If>

        <If when={hasStatic()}>
          <View
            testID="inspector-loaded-files-section"
            style={{ gap: SPACE.smOptical, ...(hasRoute() ? { borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.sm } : {}) }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkSubtle }}>
                {strings().routingSectionContextFiles}
              </Text>
              <InlineCount testID="inspector-loaded-files-count" count={rows().length} size="dense" />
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

            <If when={errors().length > 0}>
              <View style={{ gap: SPACE.xs }}>
                <PressableRow
                  testID="inspector-loaded-context-error"
                  accessibilityLabel={formatExtensionErrorHeadline(errors(), zh())}
                  accessibilityState={{ expanded: errorDetailOpen() }}
                  radius={RADIUS.control}
                  onPress={() => errorDetailOpen.set(!errorDetailOpen())}
                  style={{
                    minHeight: CARBON_DENSITY.compact.row, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs,
                    flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical,
                    backgroundColor: palette().warnSurface,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                    <UiIcon name="alert-triangle" size={13} color={palette().warn} strokeWidth={1.75} />
                    <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().warn, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {formatExtensionErrorHeadline(errors(), zh())}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs, flexShrink: 0 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>
                      {errorDetailOpen() ? (zh() ? "收起" : "Hide") : (zh() ? "展开" : "Details")}
                    </Text>
                    <UiIcon name={errorDetailOpen() ? "chevron-down" : "chevron-right"} size={12} color={palette().inkMuted} />
                  </View>
                </PressableRow>

                <If when={errorDetailOpen()}>
                  <View testID="inspector-loaded-context-error-details" style={{ padding: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.smOptical }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
                        {zh() ? "技术详情" : "Technical details"}
                      </Text>
                      <CopyActionButton
                        testID="inspector-loaded-context-error-copy"
                        size="xs"
                        label={zh() ? "复制" : "Copy"}
                        copiedLabel={zh() ? "已复制" : "Copied"}
                        accessibilityLabel={zh() ? "复制扩展加载异常详情" : "Copy extension error details"}
                        onCopy={copyErrorDetails}
                      />
                    </View>
                    <Each of={errors()} key={(e, idx) => `${e?.path ?? ""}|${idx}`}>
                      {(err) => (
                        <View style={{ gap: SPACE.xxs }}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().ink }}>{compactHomePath(err().path)}</Text>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, fontFamily: "monospace", color: palette().inkMuted }}>{err().error ?? ""}</Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </View>
            </If>
          </View>
        </If>
      </InspectorSectionShell>
    </If>
  );
}
