import { Clipboard, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { ApprovalScenario, ApproveActionInput, ContextualApprovalOption, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, MetaTag, UiIcon, type UiIconName, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, SPACE, TYPOGRAPHY } from "../../theme";
import { buildApprovalDisplay } from "./approval-display";
import { ApprovalOptionList, bindApprovalOptionKeymap } from "./approval-option-list";
import { ApprovalCodeReviewBox } from "./ApprovalCodeReviewBox";

export interface ContextualApprovalCardProps {
  readonly request: PermissionRequest;
  readonly busy?: boolean;
  readonly inline?: boolean;
  readonly onDecision: (requestId: string, decision: ApproveActionInput) => void;
}

const HIGH_RISK_SCENARIOS = new Set<ApprovalScenario>(["bash_irreversible", "protected_write", "project_trust"]);
const LOW_RISK_SCENARIOS = new Set<ApprovalScenario>(["mcp_read", "bash_read", "resource_proposal", "credential_grant"]);

function scenarioLabel(scenario: ApprovalScenario | undefined, isZh: boolean): string {
  switch (scenario) {
    case "mcp_read": return isZh ? "工具只读查询" : "Read-only query";
    case "mcp_write": return isZh ? "外部工具写入" : "External tool write";
    case "bash_read": return isZh ? "只读终端命令" : "Read-only command";
    case "bash_exec": return isZh ? "终端命令执行" : "Command execution";
    case "bash_irreversible": return isZh ? "不可逆高危操作" : "Irreversible command";
    case "ssh_command": return isZh ? "远端主机命令" : "Remote SSH command";
    case "path_outside": return isZh ? "工作区外访问" : "External file access";
    case "protected_write": return isZh ? "受保护路径写入" : "Protected write";
    case "project_trust": return isZh ? "项目信任确认" : "Project trust";
    case "bot_definition": return isZh ? "助手配置变更" : "Assistant config";
    case "resource_proposal": return isZh ? "研究资源变更" : "Resource proposal";
    default: return isZh ? "操作确认" : "Action approval";
  }
}

function scenarioIcon(scenario: ApprovalScenario | undefined): UiIconName {
  if (scenario && HIGH_RISK_SCENARIOS.has(scenario)) return "alert-triangle";
  if (scenario === "mcp_read" || scenario === "bash_read") return "check-circle";
  if (scenario === "ssh_command") return "server";
  if (scenario === "path_outside") return "file-text";
  if (scenario === "mcp_write") return "globe";
  return "terminal";
}

export function sanitizeContextualOptions(request: PermissionRequest): readonly ContextualApprovalOption[] {
  const raw = request.options ?? [];
  if (request.scenario === "bash_irreversible" || request.scenario === "protected_write") {
    return raw.filter((o) => o.effect === "allow_once" || o.effect === "deny");
  }
  return raw;
}

function defaultOptionId(options: readonly ContextualApprovalOption[]): string {
  return options.find((o) => o.recommended)?.id ?? options[0]?.id ?? "";
}

export function ContextualApprovalCard(props: ContextualApprovalCardProps) {
  const isZh = () => language() === "zh";
  const model = () => buildApprovalDisplay(props.request, isZh());
  const options = () => sanitizeContextualOptions(props.request);
  const isHighRisk = () => Boolean(props.request.scenario && HIGH_RISK_SCENARIOS.has(props.request.scenario));
  const isLowRisk = () =>
    !isHighRisk() && (props.request.risk === "low" || Boolean(props.request.scenario && LOW_RISK_SCENARIOS.has(props.request.scenario)));

  const pickedId = signal<string | null>(null);
  const selectedId = () => {
    const opts = options();
    const cur = pickedId();
    return cur && opts.some((o) => o.id === cur) ? cur : defaultOptionId(opts);
  };
  const feedback = signal("");
  const showPreview = signal(isHighRisk() || Boolean(model().secondaryCommand) || Boolean(model().hasHiddenChars));
  const codeExpanded = signal(false);
  const copiedKey = signal<string | undefined>(undefined);
  let disposed = false;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  effect(() => () => { disposed = true; if (copyTimer !== undefined) clearTimeout(copyTimer); });

  const copyText = (key: string, text: string) => {
    if (!text) return;
    void Clipboard.writeText(text).then(() => {
      if (disposed) return;
      copiedKey.set(key);
      if (copyTimer !== undefined) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { if (!disposed) copiedKey.set(undefined); }, 1800);
    }).catch(() => {});
  };

  const selectedOption = () => options().find((o) => o.id === selectedId()) ?? options()[0];
  const denyOption = () => options().find((o) => o.effect === "deny" || o.shortcut?.toLowerCase() === "esc");

  const submitOption = (opt: ContextualApprovalOption | undefined) => {
    if (!opt || props.busy) return;
    const trimmed = feedback().trim();
    props.onDecision(props.request.requestId, {
      optionId: opt.id,
      ...(opt.effect === "deny" && trimmed ? { feedback: trimmed } : {}),
    });
  };

  effect(() => {
    if (props.busy) return;
    return bindApprovalOptionKeymap({
      options: options(),
      getSelectedId: () => selectedId(),
      setSelectedId: (id) => pickedId.set(id),
      onSubmit: submitOption,
    });
  });

  const badgeTone = (): "destructive" | "primary" | "warn" =>
    isHighRisk() ? "destructive" : isLowRisk() ? "primary" : "warn";
  const riskText = () =>
    isHighRisk()
      ? (isZh() ? "高风险 · 需显式确认" : "High risk")
      : isLowRisk()
        ? (isZh() ? "低风险" : "Low risk")
        : (isZh() ? "中风险" : "Medium risk");
  const scrollMaxHeight = () => Math.max(120, Math.min(props.inline ? 240 : 360, Math.floor(windowSize().height * 0.36)));

  return (
    <View testID={"contextual-approval-card-" + props.request.requestId} style={{ gap: SPACE.md, minWidth: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 1, minWidth: 0 }}>
          <UiIcon name={scenarioIcon(props.request.scenario)} size={14} color={isHighRisk() ? palette().destructive : isLowRisk() ? palette().primary : palette().warn} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {scenarioLabel(props.request.scenario, isZh())}
          </Text>
          <If when={Boolean(model().scopeBadge)}><MetaTag framed tone="default">{model().scopeBadge ?? ""}</MetaTag></If>
          <If when={Boolean(model().hasHiddenChars)}><MetaTag testID="approval-hidden-chars-alert" framed tone="warn">{isZh() ? "含控制/双向字符" : "Hidden chars"}</MetaTag></If>
        </View>
        <MetaTag testID="contextual-risk-badge" framed tone={badgeTone()}>{riskText()}</MetaTag>
      </View>

      <Text testID="contextual-intent-summary" style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 20, fontWeight: "600", color: palette().ink }}>
        {props.request.intentSummary?.trim() || model().title}
      </Text>

      <If when={model().meta.length > 0 || Boolean(model().command) || Boolean(model().secondaryCommand)}>
        <Scroll style={{ maxHeight: scrollMaxHeight() }} contentStyle={{ gap: SPACE.sm }}>
          <If when={model().meta.length > 0}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
              <Each of={model().meta} key={(m) => m.key}>
                {(m) => (
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: m().mono ? EDITORIAL_MONO_FONT : undefined, color: m().warn ? palette().warn : palette().inkMuted }}>
                    {`${m().label}：${m().value}`}
                  </Text>
                )}
              </Each>
            </View>
          </If>
          <If when={Boolean(model().command) && !isHighRisk()}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <V2Button testID={"contextual-preview-toggle-" + props.request.requestId} variant="ghost" size="xs" onPress={() => showPreview.set(!showPreview())}>
                {showPreview() ? (isZh() ? "收起命令详情" : "Hide command details") : (isZh() ? `查看详情 · ${model().commandLabel ?? ""}` : `Inspect · ${model().commandLabel ?? ""}`)}
              </V2Button>
            </View>
          </If>
          <If when={Boolean(model().command) && showPreview()}>
            <ApprovalCodeReviewBox
              testPrefix="approval-code"
              label={model().commandLabel ?? ""}
              code={model().command ?? ""}
              lineCount={model().commandLines}
              isZh={isZh()}
              expanded={codeExpanded()}
              collapsible={model().isCollapsible}
              copied={copiedKey() === "primary"}
              tone={isHighRisk() ? "warn" : "default"}
              onToggleExpand={() => codeExpanded.set(!codeExpanded())}
              onCopy={() => copyText("primary", model().command ?? "")}
            />
          </If>
          <If when={Boolean(model().secondaryCommand)}>
            <ApprovalCodeReviewBox
              testPrefix="approval-code-secondary"
              label={model().secondaryCommandLabel ?? ""}
              code={model().secondaryCommand ?? ""}
              lineCount={(model().secondaryCommand ?? "").split(/\r?\n/).length}
              isZh={isZh()}
              expanded={true}
              collapsible={false}
              copied={copiedKey() === "secondary"}
              tone="warn"
              onCopy={() => copyText("secondary", model().secondaryCommand ?? "")}
            />
          </If>
        </Scroll>
      </If>

      <ApprovalOptionList
        testID={"contextual-options-" + props.request.requestId}
        optionTestPrefix="contextual-option-"
        options={options()}
        selectedId={selectedId()}
        isZh={isZh()}
        busy={props.busy}
        onSelect={(id) => pickedId.set(id)}
      />

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
        <If when={Boolean(props.request.allowDenyFeedback) && Boolean(denyOption())}>
          <Input
            testID={"contextual-deny-feedback-" + props.request.requestId}
            value={feedback()}
            placeholder={isZh() ? "拒绝并附带说明（可选）：例如「改用 PubMed 检索」…" : "Deny with feedback (optional): e.g. \"Use PubMed instead\"…"}
            focusVisibleStyle={inputFocusStyle()}
            onChange={(e) => {
              feedback.set(e.value);
              const deny = denyOption();
              if (e.value.trim() && deny) pickedId.set(deny.id);
            }}
            onSubmit={() => { const deny = denyOption(); if (deny) { pickedId.set(deny.id); submitOption(deny); } }}
            style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 0 }}
          />
        </If>
        <If when={!props.request.allowDenyFeedback || !denyOption()}><View style={{ flex: 1 }} /></If>
        <V2Button
          testID={"contextual-confirm-" + props.request.requestId}
          variant={selectedOption()?.effect === "deny" ? "destructive" : "primary"}
          size="sm"
          disabled={props.busy || !selectedOption()}
          busy={props.busy}
          onPress={() => submitOption(selectedOption())}
        >
          {selectedOption()?.effect === "deny"
            ? (isZh() ? (feedback().trim() ? "拒绝并说明" : "确认拒绝") : (feedback().trim() ? "Deny with note" : "Confirm deny"))
            : (isZh() ? "确认" : "Confirm")}
        </V2Button>
      </View>
    </View>
  );
}
