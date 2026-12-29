import { keymap, Text, View } from "nsh";
import type { ContextualApprovalOption, PermissionCredentialConsumer, PermissionCredentialContext } from "../../client";
import { MetaTag, PressableRow } from "../../primitives";
import { accentSoft, CONTROL_HEIGHT, EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { sanitizeErrorSnippet } from "./approval-mcp";

/** Return validated, deduplicated `mcp_server` consumers strictly from `ctx.targetConsumers`. */
export function collectAllowedMcpConsumers(
  ctx: PermissionCredentialContext | undefined,
): readonly PermissionCredentialConsumer[] {
  const raw = Array.isArray(ctx?.targetConsumers) ? ctx.targetConsumers : [];
  const seen = new Set<string>();
  const out: PermissionCredentialConsumer[] = [];
  for (const c of raw) {
    if (!c || c.kind !== "mcp_server" || typeof c.id !== "string") continue;
    const id = c.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ kind: "mcp_server", id, label: typeof c.label === "string" && c.label.trim() ? c.label.trim() : id });
  }
  return out;
}

/** Whitelist-filter & deduplicate `extraConsumerIds` strictly against `ctx.targetConsumers` MCP servers. */
export function filterAllowedExtraConsumerIds(
  ctx: PermissionCredentialContext | undefined,
  candidateIds?: readonly string[],
): string[] {
  const allowed = collectAllowedMcpConsumers(ctx).map((c) => c.id);
  if (!candidateIds) return allowed;
  const allowSet = new Set(allowed);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const rawId of candidateIds) {
    if (typeof rawId !== "string") continue;
    const id = rawId.trim();
    if (!id || !allowSet.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function fallbackCredentialStoredOptions(
  ctx: PermissionCredentialContext,
  isZh: boolean,
): readonly ContextualApprovalOption[] {
  const mcp = collectAllowedMcpConsumers(ctx);
  const out: ContextualApprovalOption[] = [
    {
      id: "grant_global",
      effect: "grant_credential_global",
      label: isZh ? "设为全部项目通用" : "Allow across all projects",
      description: isZh ? "后续在其他科研项目中也可直接使用，无需重复授权" : "Reuse automatically in other research projects",
      recommended: true,
      tone: "primary",
      shortcut: "1",
    },
    {
      id: "grant_project",
      effect: "grant_credential_project",
      label: isZh ? "仅授权给当前项目" : "Allow for current project only",
      description: isZh ? "仅限当前工作区内的技能与受控工具" : "Restricted to this project workspace",
      tone: "default",
      shortcut: "2",
    },
  ];
  if (mcp.length > 0) {
    const lbl = mcp.map((c) => c.label).join(isZh ? "、" : ", ");
    out.push({
      id: "grant_with_mcp",
      effect: "grant_credential_with_mcp",
      label: isZh ? `仅授权给当前项目，并同时授权给 ${lbl} MCP` : `Allow project and ${lbl} MCP`,
      tone: "default",
      shortcut: "3",
    });
  }
  out.push({
    id: "deny",
    effect: "deny",
    label: isZh ? "保持匿名不授权" : "Stay anonymous",
    description: isZh ? "不注入凭据，助手将改用匿名配额或停止" : "Continue without credentials",
    tone: "destructive",
    shortcut: "Esc",
  });
  return out;
}

export function redactCredentialError(err: unknown, secret: string, isZh: boolean, rawSecret?: string): string {
  let msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string"
          ? (err as { message: string }).message
          : "";
  const candidates = new Set<string>();
  for (const s of [secret, rawSecret]) {
    if (typeof s !== "string" || !s) continue;
    candidates.add(s);
    const trimmed = s.trim();
    if (trimmed) {
      candidates.add(trimmed);
      try {
        const encoded = encodeURIComponent(trimmed);
        if (encoded && encoded !== trimmed) candidates.add(encoded);
      } catch {}
    }
  }
  for (const token of candidates) {
    if (token) msg = msg.split(token).join("[redacted]");
  }
  msg = sanitizeErrorSnippet(msg).slice(0, 120).trim();
  if (!msg) return isZh ? "凭据保存失败，请检查密钥后重试。" : "Could not save credential. Check the key and retry.";
  return isZh ? `凭据保存失败：${msg}` : `Credential setup failed: ${msg}`;
}

export interface ApprovalOptionListProps {
  readonly testID: string;
  readonly optionTestPrefix: string;
  readonly options: readonly ContextualApprovalOption[];
  readonly selectedId: string;
  readonly isZh: boolean;
  readonly busy?: boolean;
  readonly highRiskSafeDeny?: boolean;
  readonly onSelect: (optionId: string) => void;
}

/** Bind 1-4 / Up / Down / Enter / Esc shortcuts guarded by NSH `notEditing`. */
export function bindApprovalOptionKeymap(params: {
  readonly options: readonly ContextualApprovalOption[];
  readonly getSelectedId: () => string;
  readonly setSelectedId: (id: string) => void;
  readonly onSubmit: (opt: ContextualApprovalOption | undefined) => void;
}): () => void {
  const { options, getSelectedId, setSelectedId, onSubmit } = params;
  if (options.length === 0) return () => {};
  const deny = options.find((o) => o.effect === "deny" || o.shortcut?.toLowerCase() === "esc");
  const bindings: Record<string, () => void> = {
    up: () => {
      const idx = options.findIndex((o) => o.id === getSelectedId());
      setSelectedId(options[(idx <= 0 ? options.length : idx) - 1]!.id);
    },
    down: () => {
      const idx = options.findIndex((o) => o.id === getSelectedId());
      setSelectedId(options[(idx + 1) % options.length]!.id);
    },
    enter: () => onSubmit(options.find((o) => o.id === getSelectedId()) ?? options[0]),
  };
  if (deny) {
    bindings.escape = () => {
      setSelectedId(deny.id);
      onSubmit(deny);
    };
  }
  for (const target of options) {
    if (target.shortcut && /^[1-4]$/.test(target.shortcut) && !(target.shortcut in bindings)) {
      bindings[target.shortcut] = () => setSelectedId(target.id);
    }
  }
  for (let i = 0; i < Math.min(4, options.length); i++) {
    const target = options[i]!;
    if (target.shortcut?.toLowerCase() === "esc") continue;
    if (target.shortcut && /^[1-4]$/.test(target.shortcut)) continue;
    const keyName = String(i + 1);
    if (!(keyName in bindings)) {
      bindings[keyName] = () => setSelectedId(target.id);
    }
  }
  return keymap.bind(bindings, { when: "notEditing" });
}

/** Deterministic 36px PressableRow radio option list shared by contextual & credential approval cards. */
export function ApprovalOptionList(props: ApprovalOptionListProps) {
  return (
    <View testID={props.testID} style={{ gap: SPACE.smOptical }}>
      <Each of={props.options} key={(o) => o.id}>
        {(o) => {
          const selected = () => props.selectedId === o().id;
          const isDeny = () => o().effect === "deny";
          const isDestructive = () =>
            props.highRiskSafeDeny
              ? !isDeny()
              : (o().tone === "destructive" || isDeny());
          const edge = () =>
            isDestructive()
              ? palette().destructive
              : !props.highRiskSafeDeny && o().tone === "warn"
                ? palette().warn
                : palette().primary;
          const bg = () =>
            selected()
              ? (isDestructive() ? palette().destructiveSurface : accentSoft())
              : palette().surface;
          return (
            <PressableRow
              testID={props.optionTestPrefix + o().id}
              selected={selected()}
              disabled={props.busy}
              accessibilityLabel={o().label}
              onPress={() => props.onSelect(o().id)}
              style={{
                minHeight: CONTROL_HEIGHT.md,
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.mdOptical,
                paddingHorizontal: SPACE.md,
                paddingVertical: SPACE.sm,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: selected() ? edge() : palette().border,
                backgroundColor: bg(),
              }}
            >
              <View
                style={{
                  width: 16,
                  height: 16,
                  flexShrink: 0,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1.5,
                  alignItems: "center",
                  justifyContent: "center",
                  borderColor: selected() ? edge() : palette().borderStrong,
                  backgroundColor: palette().canvas,
                }}
              >
                <If when={selected()}>
                  <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: edge() }} />
                </If>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: selected() ? "600" : "500",
                      color: isDestructive() && selected() ? palette().destructive : palette().ink,
                    }}
                  >
                    {o().label}
                  </Text>
                  <If when={Boolean(o().recommended)}>
                    <MetaTag tone="primary">
                      {props.isZh ? "推荐" : "Recommended"}
                    </MetaTag>
                  </If>
                </View>
                <If when={Boolean(o().description)}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {o().description ?? ""}
                  </Text>
                </If>
              </View>
              <If when={Boolean(o().shortcut)}>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontFamily: EDITORIAL_MONO_FONT,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().inkSubtle,
                    flexShrink: 0,
                  }}
                >
                  {`[${o().shortcut}]`}
                </Text>
              </If>
            </PressableRow>
          );
        }}
      </Each>
    </View>
  );
}
