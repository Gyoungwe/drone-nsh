import { effect, signal, Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import type { AddMcpServerInput, DroneClient, IntegrationToggleEntry } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, InlineBanner, Segmented } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { settingsT } from "./strings";

export function parseEnvLines(raw: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    const eq = trimmed.indexOf("=");
    if (!trimmed || eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key) out[key] = trimmed.slice(eq + 1).trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function formatEnvLines(env?: Readonly<Record<string, string>>): string {
  return env ? Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") : "";
}

export interface McpServerEditModalProps {
  readonly client: DroneClient;
  readonly open: boolean;
  /** Server being edited, or `null` to add a new one. */
  readonly editing: IntegrationToggleEntry | null;
  readonly onClose: () => void;
  /** Saved entry; `created` is true for a new server. */
  readonly onSaved: (entry: IntegrationToggleEntry, created: boolean) => void;
}

function Field(props: { readonly label: string; readonly children: JSX.Element }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>{props.label}</Text>
      {props.children}
    </View>
  );
}

/** Add / edit an MCP server (HTTPS or stdio), with errors surfaced inside the modal. */
export function McpServerEditModal(props: McpServerEditModalProps) {
  const isZh = () => language() === "zh";
  const name = signal("");
  const transport = signal<"https" | "stdio">("https");
  const url = signal("");
  const command = signal("");
  const args = signal("");
  const env = signal("");
  const error = signal<string | null>(null);
  const saving = signal(false);

  // Re-seed the drafts every time the modal opens.
  let wasOpen = false;
  effect(() => {
    const open = props.open;
    if (open && !wasOpen) {
      const item = props.editing;
      name.set(item?.name ?? "");
      transport.set(item ? (item.transport ?? (item.url || /^https/i.test(item.detail) ? "https" : "stdio")) : "https");
      url.set(item?.url ?? "");
      command.set(item?.command ?? "");
      args.set((item?.args ?? []).join(" "));
      env.set(formatEnvLines(item?.env));
      error.set(null);
    }
    wasOpen = open;
  });

  const save = async () => {
    error.set(null);
    const target = props.editing;
    const t = transport();
    const n = name().trim();
    const u = url().trim();
    const c = command().trim();
    const argList = args().trim().split(/\s+/).filter(Boolean);
    const envMap = parseEnvLines(env());
    if (!target && !n) return error.set(isZh() ? "请填写 MCP 服务器名称。" : "Enter an MCP server name.");
    if (t === "https" && !u) return error.set(isZh() ? "HTTPS 模式必须填写有效地址。" : "HTTPS transport requires a URL.");
    if (t === "stdio" && !c) return error.set(isZh() ? "stdio 模式必须填写可执行命令。" : "stdio transport requires a command.");

    saving.set(true);
    try {
      const settings = props.client.settings;
      if (target) {
        if (!settings.updateMcpServer) throw new Error(isZh() ? "当前后台暂不支持编辑 MCP 配置。" : "Updating MCP servers is unavailable.");
        const updated = await settings.updateMcpServer(target.name, {
          transport: t,
          url: t === "https" ? u : undefined,
          command: t === "stdio" ? c : undefined,
          args: t === "stdio" ? argList : undefined,
          env: envMap,
        });
        props.onSaved(updated, false);
      } else {
        if (!settings.addMcpServer) throw new Error(isZh() ? "当前后台暂不支持添加 MCP 服务器。" : "Adding MCP servers is unavailable.");
        const payload: AddMcpServerInput = { name: n, transport: t, ...(t === "https" ? { url: u } : { command: c, args: argList, env: envMap }) };
        props.onSaved(await settings.addMcpServer(payload), true);
      }
      props.onClose();
    } catch (err) {
      error.set(extractErrorMessage(err, "保存 MCP 服务器失败，请检查配置。", "Failed to save MCP server."));
    } finally {
      saving.set(false);
    }
  };

  const input = (testID: string, value: () => string, set: (v: string) => void, placeholder: string, disabled: () => boolean = () => false) => (
    <Input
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
        <Field label={settingsT("mcpNameLabel")}>
          {input("settings-mcp-name-input", name, (v) => name.set(v), settingsT("mcpNamePlaceholder"), () => props.editing !== null)}
        </Field>
        <Field label={settingsT("mcpTransportLabel")}>
          <Segmented<"https" | "stdio">
            testID="settings-mcp-transport-seg"
            label={settingsT("mcpTransportLabel")}
            value={transport()}
            onChange={(v) => transport.set(v)}
            options={[
              { value: "https", label: "HTTPS" },
              { value: "stdio", label: "stdio" },
            ]}
          />
        </Field>
        <If when={transport() === "https"}>
          <Field label={settingsT("mcpUrlLabel")}>
            {input("settings-mcp-url-input", url, (v) => url.set(v), settingsT("mcpUrlPlaceholder"))}
          </Field>
        </If>
        <If when={transport() === "stdio"}>
          <View style={{ gap: 8 }}>
            <Field label={settingsT("mcpCommandLabel")}>
              {input("settings-mcp-command-input", command, (v) => command.set(v), settingsT("mcpCommandPlaceholder"))}
            </Field>
            <Field label={settingsT("mcpArgsLabel")}>
              {input("settings-mcp-args-input", args, (v) => args.set(v), settingsT("mcpArgsPlaceholder"))}
            </Field>
            <Field label={settingsT("mcpEnvLabel")}>
              <Input
                testID="settings-mcp-env-input"
                value={env()}
                multiline={true}
                placeholder={settingsT("mcpEnvPlaceholder")}
                onChange={(e) => env.set(e.value)}
                style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 54 }}
              />
            </Field>
          </View>
        </If>
      </View>
    </EditorialModal>
  );
}
