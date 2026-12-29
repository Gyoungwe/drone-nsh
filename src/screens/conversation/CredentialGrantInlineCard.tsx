import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ApproveActionInput, ContextualApprovalOption, DroneClient, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { Checkbox, fieldStyle, inputFocusStyle, MetaTag, PressableRow, Segmented, UiIcon, V2Button } from "../../primitives";
import { accentSoft, EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  ApprovalOptionList, bindApprovalOptionKeymap, fallbackCredentialStoredOptions, redactCredentialError,
} from "./approval-option-list";

export interface CredentialGrantInlineCardProps {
  readonly request: PermissionRequest;
  readonly client: DroneClient;
  readonly projectCwd?: string;
  readonly busy?: boolean;
  readonly onDecision: (requestId: string, decision: ApproveActionInput) => void;
}

export function CredentialGrantInlineCard(props: CredentialGrantInlineCardProps) {
  const isZh = () => language() === "zh";
  const ctx = () => props.request.credentialContext!;
  const storedOptions = () => (props.request.options?.length ? props.request.options : fallbackCredentialStoredOptions(ctx(), isZh()));
  const mcpConsumers = () => ctx().targetConsumers.filter((c) => c.kind === "mcp_server");

  const pickedId = signal<string | null>(null);
  const selectedId = () => {
    const opts = storedOptions();
    const cur = pickedId();
    return cur && opts.some((o) => o.id === cur) ? cur : (opts.find((o) => o.recommended)?.id ?? opts[0]?.id ?? "grant_global");
  };
  const includeMcp = signal(false);
  const feedback = signal("");
  const secretDraft = signal("");
  const setupScope = signal<"global" | "project">("global");
  const connecting = signal(false);
  const connectError = signal<string | null>(null);

  const selectedOpt = () => storedOptions().find((o) => o.id === selectedId()) ?? storedOptions()[0];
  const denyOpt = () => storedOptions().find((o) => o.effect === "deny");
  const isBusy = () => Boolean(props.busy || connecting());

  const submitStored = (opt: ContextualApprovalOption | undefined) => {
    if (!opt || isBusy()) return;
    const isDeny = opt.effect === "deny";
    const extraIds = !isDeny && (opt.effect === "grant_credential_with_mcp" || includeMcp()) ? mcpConsumers().map((c) => c.id) : [];
    const fb = feedback().trim();
    props.onDecision(props.request.requestId, {
      optionId: opt.id,
      ...(isDeny && fb ? { feedback: fb } : {}),
      ...(extraIds.length > 0 ? { extraConsumerIds: extraIds } : {}),
    });
  };

  const submitConnectAndGrant = async () => {
    const secret = secretDraft().trim();
    if (!secret || isBusy()) return;
    const accountsApi = props.client.plugins?.accounts;
    if (!accountsApi) {
      connectError.set(isZh() ? "当前后台暂不支持内联保存凭据，请前往设置配置。" : "Inline credential setup is unavailable on this host.");
      return;
    }
    connecting.set(true);
    connectError.set(null);
    const primary = ctx().targetConsumers.find((c) => c.kind === "plugin") ?? ctx().targetConsumers[0];
    const scope = setupScope();
    try {
      await accountsApi.connect({
        provider: ctx().provider, method: "api_key", secret, scope,
        projectCwd: scope === "project" ? props.projectCwd : undefined,
        consumerKind: primary?.kind ?? "plugin", consumerId: primary?.id,
        domains: [...ctx().allowedDomains], envKeys: [...ctx().envKeys],
      });
      secretDraft.set("");
      const extraIds = includeMcp() ? mcpConsumers().map((c) => c.id) : [];
      props.onDecision(props.request.requestId, {
        optionId: scope === "global" ? "grant_global" : "grant_project",
        ...(extraIds.length > 0 ? { extraConsumerIds: extraIds } : {}),
      });
    } catch (err) {
      connectError.set(redactCredentialError(err, secret, isZh()));
    } finally {
      connecting.set(false);
    }
  };

  effect(() => {
    if (!ctx().hasStoredAccount || isBusy()) return;
    return bindApprovalOptionKeymap({
      options: storedOptions(),
      getSelectedId: () => selectedId(),
      setSelectedId: (id) => pickedId.set(id),
      onSubmit: submitStored,
    });
  });

  const consumersLabel = () => ctx().targetConsumers.map((c) => c.label).join(isZh() ? "、" : ", ");
  const mcpLabels = () => mcpConsumers().map((c) => c.label).join(isZh() ? "、" : ", ");
  const showExtraMcpToggle = () => mcpConsumers().length > 0 && (!ctx().hasStoredAccount || selectedOpt()?.effect === "grant_credential_global" || selectedOpt()?.effect === "grant_credential_project");

  return (
    <View testID={"credential-grant-card-" + props.request.requestId} style={{ gap: SPACE.md, minWidth: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 1, minWidth: 0 }}>
          <UiIcon name="key" size={14} color={palette().primary} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {isZh() ? `凭据授权 · ${ctx().providerDisplayName}` : `Credential grant · ${ctx().providerDisplayName}`}
          </Text>
          <If when={Boolean(ctx().existingAccountScopeHint)}><MetaTag testID="cred-scope-hint" tone="info">{ctx().existingAccountScopeHint ?? ""}</MetaTag></If>
        </View>
        <MetaTag testID="cred-zero-secret-badge" framed tone="primary">{isZh() ? "不暴露密文 · 仅域名白名单" : "Zero plaintext · Domain allowlist"}</MetaTag>
      </View>

      <Text testID="cred-intent-summary" style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>
        {props.request.intentSummary?.trim() || (isZh() ? `助手需要使用 ${ctx().providerDisplayName} 凭据执行受控请求（不暴露密文）。` : `Assistant requests scoped access to ${ctx().providerDisplayName} credentials without exposing plaintext.`)}
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
        <If when={Boolean(consumersLabel())}><Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{isZh() ? `作用目标：${consumersLabel()}` : `Targets: ${consumersLabel()}`}</Text></If>
        <If when={ctx().allowedDomains.length > 0}><Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>{isZh() ? `域名：${ctx().allowedDomains.join(", ")}` : `Domains: ${ctx().allowedDomains.join(", ")}`}</Text></If>
        <If when={ctx().envKeys.length > 0}><Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkSubtle }}>{isZh() ? `键名：${ctx().envKeys.join(", ")}` : `Keys: ${ctx().envKeys.join(", ")}`}</Text></If>
      </View>

      <If when={ctx().hasStoredAccount}>
        <ApprovalOptionList testID={"cred-stored-options-" + props.request.requestId} optionTestPrefix="cred-option-" options={storedOptions()} selectedId={selectedId()} isZh={isZh()} busy={isBusy()} onSelect={(id) => pickedId.set(id)} />
      </If>

      <If when={!ctx().hasStoredAccount}>
        <View testID={"cred-setup-form-" + props.request.requestId} style={{ gap: SPACE.sm }}>
          <Input
            testID={"cred-secret-input-" + props.request.requestId}
            value={secretDraft()}
            masked={true}
            autoComplete="off"
            autoCorrect={false}
            focusVisibleStyle={inputFocusStyle()}
            placeholder={isZh() ? `输入 ${ctx().providerDisplayName} 密钥（密文直存本地凭据库，绝不进入对话）` : `Enter ${ctx().providerDisplayName} API key (stored securely, never in chat)`}
            onChange={(e) => { secretDraft.set(e.value); connectError.set(null); }}
            onSubmit={() => void submitConnectAndGrant()}
            style={fieldStyle({ density: "compact", tone: "surface" })}
          />
          <Segmented
            testID={"cred-scope-segmented-" + props.request.requestId}
            label={isZh() ? "授权范围" : "Grant scope"}
            value={setupScope()}
            onChange={(v) => setupScope.set(v as "global" | "project")}
            options={[
              { value: "global", label: isZh() ? "全部项目通用（推荐）" : "All projects (recommended)" },
              { value: "project", label: isZh() ? "仅当前项目" : "Current project only" },
            ]}
          />
          <If when={Boolean(connectError())}><Text testID="cred-connect-error" role="alert" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>{connectError() ?? ""}</Text></If>
        </View>
      </If>

      <If when={showExtraMcpToggle()}>
        <PressableRow
          testID={"cred-extra-mcp-toggle-" + props.request.requestId}
          disabled={isBusy()}
          accessibilityLabel={isZh() ? `同时授权给 ${mcpLabels()} MCP` : `Also grant to ${mcpLabels()} MCP`}
          onPress={() => includeMcp.set(!includeMcp())}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, borderRadius: RADIUS.control, backgroundColor: includeMcp() ? accentSoft() : palette().surfaceSubtle }}
        >
          <Checkbox decorative checked={includeMcp()} size="sm" />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{isZh() ? `同时授权给 ${mcpLabels()} MCP 使用` : `Also grant to ${mcpLabels()} MCP`}</Text>
        </PressableRow>
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
        <If when={ctx().hasStoredAccount && Boolean(props.request.allowDenyFeedback) && Boolean(denyOpt())}>
          <Input
            testID={"cred-deny-feedback-" + props.request.requestId}
            value={feedback()}
            placeholder={isZh() ? "拒绝并附带说明（可选）：例如「改用匿名限速检索」…" : "Deny with note (optional)…"}
            focusVisibleStyle={inputFocusStyle()}
            onChange={(e) => { feedback.set(e.value); const d = denyOpt(); if (e.value.trim() && d) pickedId.set(d.id); }}
            onSubmit={() => { const d = denyOpt(); if (d) { pickedId.set(d.id); submitStored(d); } }}
            style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 0 }}
          />
        </If>
        <If when={!ctx().hasStoredAccount}>
          <V2Button testID={"cred-stay-anon-" + props.request.requestId} variant="ghost" size="sm" disabled={isBusy()} onPress={() => { secretDraft.set(""); props.onDecision(props.request.requestId, { optionId: "deny" }); }}>
            {isZh() ? "保持匿名不授权" : "Stay anonymous"}
          </V2Button>
          <View style={{ flex: 1 }} />
          <V2Button testID={"cred-save-grant-" + props.request.requestId} variant="primary" size="sm" disabled={isBusy() || !secretDraft().trim()} busy={connecting()} onPress={() => void submitConnectAndGrant()}>
            {isZh() ? "保存并授权" : "Save & Authorize"}
          </V2Button>
        </If>
        <If when={ctx().hasStoredAccount}>
          <If when={!props.request.allowDenyFeedback || !denyOpt()}><View style={{ flex: 1 }} /></If>
          <V2Button testID={"cred-confirm-" + props.request.requestId} variant={selectedOpt()?.effect === "deny" ? "destructive" : "primary"} size="sm" disabled={isBusy() || !selectedOpt()} busy={props.busy} onPress={() => submitStored(selectedOpt())}>
            {selectedOpt()?.effect === "deny" ? (isZh() ? "保持匿名" : "Stay anonymous") : (isZh() ? "确认授权" : "Authorize")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
