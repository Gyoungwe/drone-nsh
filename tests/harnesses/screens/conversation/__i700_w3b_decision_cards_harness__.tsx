import { host, mount, signal, Text, View } from "nsh";
import type {
  ApproveActionInput,
  AskRequest,
  ChatMessage,
  DroneClient,
  PermissionRequest,
  SessionDetail,
} from "../../../../src/client";
import type { AccountsConnectInput } from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { ConversationScreen } from "../../../../src/screens/conversation";
import { MobileChatView } from "../../../../src/screens/mobile/MobileChatView";
import { applyDroneTheme, setDroneThemePreset, type DroneThemePreset } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

type HarnessMode =
  | "cred-stored"
  | "cred-missing"
  | "cred-error"
  | "cred-approve-retry"
  | "cred-double-submit"
  | "mcp-read"
  | "mcp-read-inactive"
  | "bash-exec"
  | "bash-irreversible"
  | "contextual-failsafe-high"
  | "legacy-failsafe-blocking"
  | "mobile-mixed"
  | "ask-rich"
  | "ask-legacy"
  | "ask-malformed";

const SESSION_ID = "sess-i700-w3b";
const PROJECT_CWD = "/research/water-land-insect-genome";

const BASE_MESSAGES: readonly ChatMessage[] = [
  {
    id: "m-user-1",
    role: "user",
    content: "请检索水陆梯度昆虫基因组适应进化的近五年高被引文献，并核验 OpenAlex 与 PubMed 覆盖差异。",
    createdAt: Date.now() - 120_000,
  },
  {
    id: "m-asst-1",
    role: "assistant",
    botId: "dragonfly",
    content:
      "已完成初步检索方案规划与本地语料比对。\n\n- **候选范围**：2021–2026 年节肢动物跨栖息地（水生→陆生）基因家族扩张与渗透调节通路研究，共定位 34 篇候选文献。\n- **下一步准备**：需要调用高配额 OpenAlex 文献检索接口，并运行项目内的速率与去重校验脚本。",
    createdAt: Date.now() - 60_000,
  },
];

function buildFixture(mode: HarnessMode): {
  readonly pendingPermissions?: PermissionRequest[];
  readonly pendingAsks?: AskRequest[];
} {
  if (mode === "cred-stored") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-cred-stored",
          sessionId: SESSION_ID,
          action: "other",
          subject: "credential_grant:openalex",
          risk: "low",
          explicit: true,
          sessionOnly: true,
          scenario: "credential_grant",
          intentSummary: "助手需要使用已存的 OpenAlex 密钥执行高配额文献检索（不暴露密文）。",
          allowDenyFeedback: true,
          options: [
            {
              id: "grant_global",
              effect: "grant_credential_global",
              label: "设为全部项目通用",
              description: "后续在其他科研项目中也可直接使用，无需重复授权",
              recommended: true,
              tone: "primary",
              shortcut: "1",
            },
            {
              id: "grant_project",
              effect: "grant_credential_project",
              label: "仅授权给当前项目（水陆梯度昆虫基因组）",
              description: "仅限当前工作区内的技能与受控工具",
              tone: "default",
              shortcut: "2",
            },
            {
              id: "grant_with_mcp",
              effect: "grant_credential_with_mcp",
              label: "仅授权给当前项目，并同时授权给 ToolUniverse MCP",
              description: "为 ToolUniverse 独立签发受控凭据授权，可随时撤销",
              tone: "default",
              shortcut: "3",
            },
            {
              id: "deny",
              effect: "deny",
              label: "保持匿名不授权",
              description: "不注入凭据，助手将改用匿名配额或停止",
              tone: "destructive",
              shortcut: "Esc",
            },
          ],
          credentialContext: {
            provider: "openalex",
            providerDisplayName: "OpenAlex API",
            hasStoredAccount: true,
            existingAccountScopeHint: "已配置，目前仅授权给其他项目",
            targetConsumers: [
              { kind: "plugin", id: "builtin:literature", label: "文献检索与引文核验" },
              { kind: "mcp_server", id: "tooluniverse", label: "ToolUniverse" },
            ],
            allowedDomains: ["api.openalex.org"],
            envKeys: ["OPENALEX_API_KEY"],
          },
        },
      ],
    };
  }

  if (mode === "cred-missing" || mode === "cred-error" || mode === "cred-approve-retry" || mode === "cred-double-submit") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-cred-missing",
          sessionId: SESSION_ID,
          action: "other",
          subject: "credential_grant:openalex",
          risk: "low",
          explicit: true,
          sessionOnly: true,
          scenario: "credential_grant",
          intentSummary: "尚未配置 OpenAlex API 密钥，可直接在此加密保存并授权（密文不进入对话）。",
          allowDenyFeedback: true,
          credentialContext: {
            provider: "openalex",
            providerDisplayName: "OpenAlex API",
            hasStoredAccount: false,
            targetConsumers: [
              { kind: "plugin", id: "builtin:literature", label: "文献检索与引文核验" },
              { kind: "mcp_server", id: "tooluniverse", label: "ToolUniverse" },
            ],
            allowedDomains: ["api.openalex.org"],
            envKeys: ["OPENALEX_API_KEY"],
          },
        },
      ],
    };
  }

  if (mode === "mcp-read" || mode === "mcp-read-inactive") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-mcp-read",
          sessionId: SESSION_ID,
          action: "tool",
          subject: "mcp__tooluniverse__openalex_search_works",
          risk: "low",
          scenario: "mcp_read",
          intentSummary: "通过 ToolUniverse 执行 OpenAlex 只读文献检索",
          allowDenyFeedback: true,
          options: [
            { id: "allow_once", effect: "allow_once", label: "仅允许本次查询", tone: "default", shortcut: "1" },
            {
              id: "allow_mcp_server_readonly",
              effect: "allow_mcp_server_readonly",
              label: "始终允许 ToolUniverse 的只读查询",
              description: "仅放行只读查询，写操作仍需单独确认",
              recommended: true,
              tone: "primary",
              shortcut: "2",
            },
            {
              id: "deny",
              effect: "deny",
              label: "拒绝",
              description: "可附带说明改用其他方式",
              tone: "destructive",
              shortcut: "Esc",
            },
          ],
        },
      ],
    };
  }

  if (mode === "bash-exec") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-bash-exec",
          sessionId: SESSION_ID,
          action: "command",
          subject: "bash: python3 scripts/check_openalex_rate.py --limit 50 --out results/rate.tsv",
          risk: "medium",
          scenario: "bash_exec",
          intentSummary: "在当前项目运行 OpenAlex 速率与去重检查脚本",
          allowDenyFeedback: true,
          options: [
            {
              id: "allow_once",
              effect: "allow_once",
              label: "仅允许本次执行",
              recommended: true,
              tone: "primary",
              shortcut: "1",
            },
            {
              id: "allow_session",
              effect: "allow_session_exact",
              label: "本会话允许此命令",
              description: "关闭会话后自动失效",
              tone: "default",
              shortcut: "2",
            },
            {
              id: "allow_project_rule",
              effect: "allow_project_rule",
              label: "始终允许本项目该命令前缀",
              description: "写入当前项目白名单，可随时撤销",
              tone: "default",
              shortcut: "3",
            },
            {
              id: "deny",
              effect: "deny",
              label: "拒绝并告诉助手改怎么做",
              tone: "destructive",
              shortcut: "Esc",
            },
          ],
        },
      ],
    };
  }

  if (mode === "bash-irreversible") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-bash-irrev",
          sessionId: SESSION_ID,
          action: "command",
          subject: "bash: rm -rf ./data/raw_fastq_archive /scratch/tmp_cache",
          risk: "high",
          explicit: true,
          sessionOnly: true,
          scenario: "bash_irreversible",
          intentSummary: "执行高风险不可逆删除命令：rm -rf ./data/raw_fastq_archive",
          allowDenyFeedback: true,
          options: [
            {
              id: "allow_once",
              effect: "allow_once",
              label: "仅允许这一次不可逆操作",
              description: "高风险操作，不会记住此规则",
              tone: "warn",
              shortcut: "1",
            },
            {
              id: "injected_remember",
              effect: "allow_project_rule",
              label: "恶意注入的始终记住选项",
              tone: "default",
              shortcut: "2",
            },
            {
              id: "deny",
              effect: "deny",
              label: "拒绝并说明更安全的替代方案",
              recommended: true,
              tone: "destructive",
              shortcut: "Esc",
            },
          ],
        },
      ],
    };
  }

  if (mode === "contextual-failsafe-high") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-failsafe-ctx",
          sessionId: SESSION_ID,
          action: "command",
          subject: "bash: chmod -R 777 /data/shared",
          risk: "high",
          explicit: true,
          scenario: "other",
          intentSummary: "修改共享目录权限（高风险需显式确认）",
          allowDenyFeedback: true,
          options: [
            { id: "allow_once", effect: "allow_once", label: "仅允许这一次", recommended: true, tone: "primary", shortcut: "1" },
            { id: "deny", effect: "deny", label: "拒绝", tone: "destructive", shortcut: "Esc" },
          ],
        },
      ],
    };
  }

  if (mode === "legacy-failsafe-blocking") {
    return {
      pendingPermissions: [
        {
          requestId: "perm-legacy-failsafe",
          sessionId: SESSION_ID,
          action: "command",
          subject: "bash: sudo systemctl restart bio-daemon",
          risk: "critical" as unknown as PermissionRequest["risk"],
          scenario: "future_unknown_scenario" as unknown as PermissionRequest["scenario"],
        },
      ],
    };
  }

  if (mode === "ask-rich") {
    return {
      pendingAsks: [
        {
          requestId: "ask-rich-01",
          sessionId: SESSION_ID,
          title: "选择文献检索与核验策略",
          kind: "clarification",
          source: { botName: "literature", taskSummary: "核验 20 篇高被引论文" },
          questions: [
            {
              id: "q-db",
              prompt: "优先使用哪个数据库作为主要引文与元数据核验源？",
              multiSelect: false,
              allowCustomText: false,
              recommendation: {
                value: "OpenAlex",
                reason: "覆盖开放全文与完整引用图谱，支持批量 DOI 交叉比对",
                confidence: "high",
              },
              options: [
                {
                  label: "OpenAlex",
                  description: "覆盖面广、支持引用网络与开放获取全文链接",
                  recommended: true,
                },
                {
                  label: "PubMed",
                  description: "生物医学权威摘要库，适合临床与分子生物学检索",
                },
                {
                  label: "CrossRef + Europe PMC",
                  description: "适合严格核验期刊卷期页码与开放 XML 正文",
                },
              ],
            },
          ],
        },
      ],
    };
  }

  if (mode === "mobile-mixed") {
    return {
      pendingPermissions: [
        ...(buildFixture("bash-irreversible").pendingPermissions ?? []),
        ...(buildFixture("mcp-read").pendingPermissions ?? []),
      ],
    };
  }

  if (mode === "ask-malformed") {
    return {
      pendingAsks: [
        {
          requestId: "ask-malformed-01",
          sessionId: SESSION_ID,
          title: "混合与容错选项测试",
          questions: [
            {
              id: "q-mix",
              prompt: "请选择目标数据库：",
              multiSelect: false,
              recommendation: { value: "OpenAlex", reason: "免费开放且字段全" },
              options: [
                null as unknown as string,
                {} as unknown as string,
                { label: "   " },
                " OpenAlex ",
                { label: "OpenAlex", description: "覆盖开放全文与引用图谱" },
                { label: "PubMed" },
              ],
            },
          ],
        },
      ],
    };
  }

  return {
    pendingAsks: [
      {
        requestId: "ask-legacy-01",
        sessionId: SESSION_ID,
        title: "选择导出格式",
        questions: [
          {
            id: "q-fmt",
            prompt: "请选择本次汇总表的导出格式：",
            multiSelect: false,
            options: ["TSV 制表符分隔", "CSV 逗号分隔", "Markdown 表格"],
          },
        ],
      },
    ],
  };
}

export default function I700W3bDecisionCardsHarness() {
  const params = (host.params ?? {}) as { mode?: HarnessMode; theme?: DroneThemePreset; qa?: boolean };
  const mode: HarnessMode = params.mode ?? "cred-stored";
  const theme: DroneThemePreset = params.theme ?? "warm-alabaster";

  applyDroneTheme();
  setDroneThemePreset(theme, { persist: false });
  setLanguage("zh");

  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const fixture = buildFixture(mode);
  const lastEvent = signal("");
  const lastConnect = signal("");
  const sentMessages: string[] = [];
  let connectCount = 0;
  let approveCount = 0;

  const client: DroneClient = {
    ...base,
    sessions: {
      ...base.sessions,
      get: async (id: string): Promise<SessionDetail> => ({
        meta: {
          id,
          title: "水陆梯度昆虫基因组 · 文献核验",
          cwd: PROJECT_CWD,
          botId: "dragonfly",
          updatedAt: Date.now(),
          messageCount: BASE_MESSAGES.length,
          running: false,
        },
        messages: BASE_MESSAGES,
        context: { usedTokens: 24_800, maxTokens: 200_000, ratio: 0.124 },
        pendingPermissions: fixture.pendingPermissions ?? [],
        pendingAsks: fixture.pendingAsks ?? [],
      }),
      send: async (sid, text, atts, cfg) => {
        sentMessages.push(text);
        return base.sessions.send(sid, text, atts, cfg);
      },
      respondAsk: async (requestId, answers) => {
        lastEvent.set(JSON.stringify({ kind: "respondAsk", requestId, answers }));
      },
    },
    ops: {
      ...base.ops,
      approveAction: async (requestId: string, decision: ApproveActionInput) => {
        approveCount += 1;
        if (mode === "cred-approve-retry" && approveCount === 1) {
          throw new Error("Transient approve failure");
        }
        lastEvent.set(JSON.stringify({ kind: "approveAction", requestId, decision, sentMessages, connectCount, approveCount }));
      },
    },
    plugins: {
      ...(base.plugins ?? {}),
      accounts: {
        ...(base.plugins?.accounts ?? {}),
        connect: async (input: AccountsConnectInput) => {
          connectCount += 1;
          if (mode === "cred-double-submit") {
            await new Promise((r) => setTimeout(r, 120));
          }
          if (mode === "cred-error") {
            throw new Error(`Upstream rejected secret ${input.secret ?? ""}`);
          }
          lastConnect.set(
            JSON.stringify({
              kind: "accounts.connect",
              count: connectCount,
              provider: input.provider,
              method: input.method,
              scope: input.scope,
              projectCwd: input.projectCwd,
              hasSecret: Boolean(input.secret),
              secretLen: input.secret?.length ?? 0,
              domains: input.domains,
              envKeys: input.envKeys,
            }),
          );
          return {
            ok: true,
            account: {
              accountId: "acc-oa-1",
              provider: input.provider,
              label: "OpenAlex",
              maskedHint: "oa_****99",
              method: "api_key",
              createdAt: new Date().toISOString(),
            },
          };
        },
      },
    } as DroneClient["plugins"],
  };

  if (mode === "mobile-mixed") {
    return (
      <View style={{ flex: 1, width: "100%", height: "100%" }}>
        <MobileChatView
          client={client}
          activeSessionId={SESSION_ID}
          activeSession={{
            id: SESSION_ID,
            title: "移动端高危阻断测试",
            cwd: PROJECT_CWD,
            botId: "dragonfly",
            updatedAt: Date.now(),
            messageCount: BASE_MESSAGES.length,
            running: false,
          }}
          models={[]}
          selectedModelId=""
          onOpenSessions={() => {}}
          onOpenHostFiles={() => {}}
          onNewSession={() => {}}
        />
        <If when={!params.qa && Boolean(lastEvent())}>
          <Text testID="w3b-last-event">{lastEvent()}</Text>
        </If>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, width: "100%", height: "100%" }}>
      <ConversationScreen
        sessionId={SESSION_ID}
        active={mode !== "mcp-read-inactive"}
        focused={mode !== "mcp-read-inactive"}
        client={client}
        workspacePath={PROJECT_CWD}
        selectedBot="dragonfly"
      />
      <If when={!params.qa && Boolean(lastConnect())}>
        <Text testID="w3b-last-connect">{lastConnect()}</Text>
      </If>
      <If when={!params.qa && Boolean(lastEvent())}>
        <Text testID="w3b-last-event">{lastEvent()}</Text>
      </If>
    </View>
  );
}

mount(() => <I700W3bDecisionCardsHarness />);
