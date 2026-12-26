import { effect, signal, Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, McpConfigScope, McpExposure, McpReloadReceipt, ScopedIntegrationEntry } from "../../client";
import { language } from "../../i18n";
import { CloseButton, EditorialModal, InlineBanner, Segmented, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import {
  buildMcpServerDraftPayload, createSecretRow, detectUiTransport, formatShellArgs,
  normalizeMcpExposureDefault, sanitizeMcpError, seedSecretRows, type McpUiTransport, type SecretKvRow,
} from "./mcp-edit-helpers";
import { settingsT } from "./strings";

export { formatEnvLines, parseEnvLines } from "./mcp-edit-helpers";

export interface McpServerEditModalProps {
  readonly client: DroneClient;
  readonly open: boolean;
  /** Server being edited, or `null` to add a new one. */
  readonly editing: ScopedIntegrationEntry | null;
  readonly activeProjectCwd?: string;
  readonly projectTrusted?: boolean;
  readonly onClose: () => void;
  /** Saved entry; `created` is true for a new server, with optional hot-reload receipt. */
  readonly onSaved: (entry: ScopedIntegrationEntry, created: boolean, reload?: McpReloadReceipt) => void;
}

function Field(props: { readonly label: string; readonly hint?: string; readonly children: JSX.Element }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>{props.label}</Text>
        <If when={Boolean(props.hint)}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{props.hint}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

function SecretKvEditor(props: {
  readonly kind: "headers" | "env";
  readonly rows: readonly SecretKvRow[];
  readonly onChange: (next: SecretKvRow[]) => void;
  readonly keyPlaceholder: string;
  readonly valuePlaceholder: string;
  readonly addLabel: string;
}) {
  const isZh = () => language() === "zh";
  const updateRow = (id: string, patch: Partial<SecretKvRow>) =>
    props.onChange(props.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const removeRow = (id: string) => props.onChange(props.rows.filter((r) => r.id !== id));
  const addRow = () => props.onChange([...props.rows, createSecretRow()]);

  return (
    <View testID={`settings-mcp-${props.kind}-editor`} style={{ gap: 6 }}>
      <Each of={props.rows} key={(r) => r.id}>
        {(row, idx) => (
          <View testID={`settings-mcp-${props.kind}-row-${idx()}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID={`settings-mcp-${props.kind}-key-${idx()}`}
              value={row().key}
              disabled={row().isExisting}
              placeholder={props.keyPlaceholder}
              onChange={(e) => updateRow(row().id, { key: e.value })}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 0 }}
            />
            <Input focusVisibleStyle={inputFocusStyle()}
              testID={`settings-mcp-${props.kind}-val-${idx()}`}
              value={row().value}
              masked={true}
              placeholder={
                row().isExisting
                  ? (isZh() ? "已配置（留空保持不变）" : "Configured (leave blank to keep)")
                  : props.valuePlaceholder
              }
              onChange={(e) => updateRow(row().id, { value: e.value })}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1.3, minWidth: 0 }}
            />
            <CloseButton
              testID={`settings-mcp-${props.kind}-del-${idx()}`}
              accessibilityLabel={isZh() ? "移除此项" : "Remove row"}
              onPress={() => removeRow(row().id)}
              color={palette().inkMuted}
            />
          </View>
        )}
      </Each>
      <View style={{ flexDirection: "row" }}>
        <V2Button testID={`settings-mcp-${props.kind}-add-btn`} variant="ghost" size="xs" onPress={addRow}>
          {props.addLabel}
        </V2Button>
      </View>
    </View>
  );
}

/** Add / edit an MCP server (HTTPS / local HTTP / stdio) with scope, masked secrets, and full DTO fields. */
export function McpServerEditModal(props: McpServerEditModalProps) {
  const isZh = () => language() === "zh";
  const scope = signal<McpConfigScope>("global");
  const name = signal("");
  const transport = signal<McpUiTransport>("https");
  const url = signal("");
  const command = signal("");
  const args = signal("");
  const stdioCwd = signal("");
  const headerRows = signal<SecretKvRow[]>([]);
  const envRows = signal<SecretKvRow[]>([]);
  const initialHeaderKeys = signal<string[]>([]);
  const initialEnvKeys = signal<string[]>([]);
  const exposure = signal<McpExposure>("deferred");
  const timeout = signal("");
  const description = signal("");
  const error = signal<string | null>(null);
  const saving = signal(false);

  const canProjectScope = () => Boolean(props.activeProjectCwd) && props.projectTrusted !== false;

  // Re-seed drafts each time the modal opens.
  let wasOpen = false;
  effect(() => {
    const open = props.open;
    if (open && !wasOpen) {
      const item = props.editing;
      const nextTransport = detectUiTransport(item);
      scope.set(item?.scope === "project" ? "project" : "global");
      name.set(item?.name ?? "");
      transport.set(nextTransport);
      url.set(nextTransport === "stdio" ? "" : (item?.url ?? ""));
      command.set(nextTransport === "stdio" ? (item?.command ?? "") : "");
      args.set(nextTransport === "stdio" ? formatShellArgs(item?.args) : "");
      stdioCwd.set(nextTransport === "stdio" ? (item?.cwd ?? "") : "");
      const hRows = nextTransport === "stdio" ? [] : seedSecretRows(item?.headers);
      const eRows = nextTransport === "stdio" ? seedSecretRows(item?.envKeys, item?.env) : [];
      headerRows.set(hRows);
      envRows.set(eRows);
      initialHeaderKeys.set(hRows.filter((r) => r.isExisting).map((r) => r.key));
      initialEnvKeys.set(eRows.filter((r) => r.isExisting).map((r) => r.key));
      exposure.set(item ? normalizeMcpExposureDefault(item.exposure) : "deferred");
      timeout.set(item?.timeout !== undefined ? String(item.timeout) : "");
      description.set(item?.description ?? "");
      error.set(null);
    }
    wasOpen = open;
  });

  const switchTransport = (next: McpUiTransport) => {
    const prev = transport();
    if (next === prev) return;
    transport.set(next);
    error.set(null);
    const item = props.editing;
    const origIsStdio = item ? detectUiTransport(item) === "stdio" : false;
    if (next === "stdio") {
      url.set("");
      headerRows.set([]);
      initialHeaderKeys.set([]);
      if (item && origIsStdio && envRows().length === 0) {
        const eRows = seedSecretRows(item.envKeys, item.env);
        envRows.set(eRows);
        initialEnvKeys.set(eRows.filter((r) => r.isExisting).map((r) => r.key));
      }
    } else if (prev === "stdio") {
      command.set("");
      args.set("");
      stdioCwd.set("");
      envRows.set([]);
      initialEnvKeys.set([]);
      if (item && !origIsStdio && headerRows().length === 0) {
        const hRows = seedSecretRows(item.headers);
        headerRows.set(hRows);
        initialHeaderKeys.set(hRows.filter((r) => r.isExisting).map((r) => r.key));
      }
    }
  };

  const save = async () => {
    error.set(null);
    const target = props.editing;
    const built = buildMcpServerDraftPayload({
      editing: target, scope: scope(), canProjectScope: canProjectScope(), activeProjectCwd: props.activeProjectCwd,
      name: name(), transport: transport(), url: url(), command: command(), args: args(), stdioCwd: stdioCwd(),
      headerRows: headerRows(), envRows: envRows(), initialHeaderKeys: initialHeaderKeys(),
      initialEnvKeys: initialEnvKeys(), exposure: exposure(), timeout: timeout(), description: description(),
    }, isZh());
    if (!built.ok) return error.set(built.error);

    saving.set(true);
    try {
      const settings = props.client.settings;
      if (target) {
        if (!settings.updateMcpServer) throw new Error(isZh() ? "当前后台暂不支持编辑 MCP 配置。" : "Updating MCP servers is unavailable.");
        const updated = await settings.updateMcpServer(target.name, built.patch, built.projectCwd);
        props.onSaved(updated, false, updated.reload);
      } else {
        if (!settings.addMcpServer) throw new Error(isZh() ? "当前后台暂不支持添加 MCP 服务器。" : "Adding MCP servers is unavailable.");
        const created = await settings.addMcpServer({ ...built.patch, name: built.name, transport: built.patch.transport! }, built.projectCwd);
        props.onSaved(created, true, created.reload);
      }
      props.onClose();
    } catch (err) {
      error.set(sanitizeMcpError(extractErrorMessage(err, "保存 MCP 服务器失败，请检查配置。", "Failed to save MCP server.")));
    } finally {
      saving.set(false);
    }
  };

  const input = (testID: string, value: () => string, set: (v: string) => void, placeholder: string, disabled: () => boolean = () => false) => (
    <Input focusVisibleStyle={inputFocusStyle()}
      testID={testID}
      value={value()}
      disabled={disabled()}
      placeholder={placeholder}
      onChange={(e) => set(e.value)}
      style={fieldStyle({ density: "compact", tone: "surface" })}
    />
  );

  return (
    <EditorialModal
      testID="settings-mcp-modal"
      open={props.open}
      size="md"
      title={props.editing ? settingsT("mcpModalEditTitle") : settingsT("mcpModalAddTitle")}
      onClose={props.onClose}
      actions={[
        { id: "cancel", label: settingsT("cancelButton"), variant: "ghost", onPress: props.onClose },
        { id: "save", label: settingsT("saveButton"), variant: "primary", disabled: saving(), onPress: () => void save() },
      ]}
    >
      <View style={{ gap: 10 }}>
        <If when={error() !== null}>
          <InlineBanner testID="settings-mcp-modal-error" tone="err" title={error()!} />
        </If>
        <Field
          label={isZh() ? "作用域" : "Scope"}
          hint={
            !canProjectScope() && !props.editing
              ? (isZh() ? "请先打开受信任项目目录以配置 .pi/mcp.json" : "Open a trusted project to configure .pi/mcp.json")
              : (scope() === "project" ? "<project>/.pi/mcp.json" : "~/.pi/agent/mcp.json")
          }
        >
          <Segmented<McpConfigScope>
            testID="settings-mcp-scope-seg"
            label={isZh() ? "作用域" : "Scope"}
            value={scope()}
            onChange={(v) => {
              if (props.editing) return;
              if (v === "project" && !canProjectScope()) return;
              scope.set(v);
            }}
            options={[
              { value: "global", label: isZh() ? "全局" : "Global" },
              { value: "project", label: isZh() ? "当前项目" : "Project", disabled: props.editing !== null || !canProjectScope() },
            ]}
          />
        </Field>
        <Field label={settingsT("mcpNameLabel")}>
          {input("settings-mcp-name-input", name, (v) => name.set(v), settingsT("mcpNamePlaceholder"), () => props.editing !== null)}
        </Field>
        <Field label={settingsT("mcpTransportLabel")}>
          <Segmented<McpUiTransport>
            testID="settings-mcp-transport-seg"
            label={settingsT("mcpTransportLabel")}
            value={transport()}
            onChange={switchTransport}
            options={[
              { value: "https", label: "HTTPS" },
              { value: "http", label: isZh() ? "本地 HTTP" : "Local HTTP" },
              { value: "stdio", label: "stdio" },
            ]}
          />
        </Field>
        <If when={transport() === "https" || transport() === "http"}>
          <View style={{ gap: 8 }}>
            <Field label={settingsT("mcpUrlLabel")}>
              {input(
                "settings-mcp-url-input",
                url,
                (v) => url.set(v),
                transport() === "http" ? "http://127.0.0.1:8080/mcp" : settingsT("mcpUrlPlaceholder"),
              )}
            </Field>
            <Field label={isZh() ? "请求头 (Headers)" : "Headers"} hint={isZh() ? "密钥掩码存储" : "Masked secrets"}>
              <SecretKvEditor
                kind="headers"
                rows={headerRows()}
                onChange={(next) => headerRows.set(next)}
                keyPlaceholder="Authorization"
                valuePlaceholder={isZh() ? "Bearer …" : "Bearer …"}
                addLabel={isZh() ? "+ 添加 Header" : "+ Add header"}
              />
            </Field>
          </View>
        </If>
        <If when={transport() === "stdio"}>
          <View style={{ gap: 8 }}>
            <Field label={settingsT("mcpCommandLabel")}>
              {input("settings-mcp-command-input", command, (v) => command.set(v), settingsT("mcpCommandPlaceholder"))}
            </Field>
            <Field label={settingsT("mcpArgsLabel")} hint={isZh() ? "支持单双引号与空格转义" : "Supports quotes & escaped spaces"}>
              {input("settings-mcp-args-input", args, (v) => args.set(v), settingsT("mcpArgsPlaceholder"))}
            </Field>
            <Field label={isZh() ? "工作目录 (cwd)" : "Working directory (cwd)"}>
              {input("settings-mcp-cwd-input", stdioCwd, (v) => stdioCwd.set(v), isZh() ? "留空则跟随当前项目" : "Optional working directory")}
            </Field>
            <Field label={settingsT("mcpEnvLabel")} hint={isZh() ? "密钥掩码存储" : "Masked secrets"}>
              <SecretKvEditor
                kind="env"
                rows={envRows()}
                onChange={(next) => envRows.set(next)}
                keyPlaceholder="API_KEY"
                valuePlaceholder={isZh() ? "输入值" : "Value"}
                addLabel={isZh() ? "+ 添加环境变量" : "+ Add env var"}
              />
            </Field>
          </View>
        </If>
        <Field label={isZh() ? "默认暴露模式" : "Default exposure"}>
          <Segmented<McpExposure>
            testID="settings-mcp-exposure-input-seg"
            label={isZh() ? "默认暴露模式" : "Default exposure"}
            value={exposure()}
            onChange={(v) => exposure.set(v)}
            options={[
              { value: "deferred", label: "deferred" },
              { value: "codemode", label: "codemode" },
              { value: "hidden", label: "hidden" },
              { value: "direct", label: "direct" },
            ]}
          />
        </Field>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Field label={isZh() ? "超时 (ms)" : "Timeout (ms)"}>
              {input("settings-mcp-timeout-input", timeout, (v) => timeout.set(v), "30000")}
            </Field>
          </View>
          <View style={{ flex: 1.5, minWidth: 0 }}>
            <Field label={isZh() ? "说明" : "Description"}>
              {input("settings-mcp-desc-input", description, (v) => description.set(v), isZh() ? "可选备注" : "Optional note")}
            </Field>
          </View>
        </View>
      </View>
    </EditorialModal>
  );
}
