import { host, mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { DiscoveredExtensionEntry, ScopedIntegrationEntry } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { normalizeResourceLibraryTab, ResourceLibraryScreen, resourceLibraryTab } from "../../../../src/screens/settings/ResourceLibraryScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const ext = (e: Partial<DiscoveredExtensionEntry> & Pick<DiscoveredExtensionEntry, "id" | "label" | "sourceKind">): DiscoveredExtensionEntry => ({
  path: e.id, scope: "global", enabled: true, enabledNative: true, disabledByDrone: false, toggleable: true, removable: false, ...e,
});

const DISCOVERED: DiscoveredExtensionEntry[] = [
  ext({ id: "drone-harness", label: "drone-harness", sourceKind: "drone-bundled", toggleable: false }),
  ext({ id: "/Users/alice/.pi/agent/extensions/orca-agent-status.ts", label: "orca-agent-status", sourceKind: "pi-user" }),
  ext({ id: "/Users/alice/proj-a/.pi/extensions/lint.ts", label: "proj-lint", sourceKind: "pi-project", scope: "project", enabledNative: false, enabled: false }),
  ext({ id: "/Users/alice/.pi/agent/npm/node_modules/pi-shadow", label: "pi-shadow", sourceKind: "pi-package", shadowedByBundled: true, toggleable: false, enabled: false }),
  ext({ id: "missing:global:npm:pi-gone", label: "pi-gone", sourceKind: "pi-package", missing: true, toggleable: false, enabled: false }),
  ext({ id: "local-1", label: "my-local", sourceKind: "drone-local", path: "/Users/alice/dev/my-ext", removable: true }),
  ext({ id: "builtin:mcp", label: "mcp", sourceKind: "pi-builtin", scope: "builtin", toggleable: false }),
];

/** #544 round 13: 资源库 against a Pi resource-truth host (`backend=new`) or an older one (`backend=old`). */
export default function ResourceLibraryR13Harness() {
  applyDroneTheme();
  setLanguage("zh");
  const params = (host.params ?? {}) as { shelf?: string; backend?: string; mcp?: string };
  resourceLibraryTab.set(normalizeResourceLibraryTab(params.shelf));
  const calls = signal<string[]>([]);
  const log = (line: string) => calls.update((list) => [...list, line]);
  const cwd = signal("/Users/alice/proj-a");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const s = client.settings;
  const baseIntegrations = s.listIntegrations.bind(s);
  const baseSkills = s.listSkills.bind(s);
  s.listSkills = async (dir?: string) => { log(`listSkills:${dir ?? "-"}`); return baseSkills(); };
  if (params.backend === "new") {
    let discovered = DISCOVERED.map((e) => ({ ...e }));
    let builtinMcpEnabled = false;
    s.listExtensions = async (dir?: string) => {
      log(`listExtensions:${dir ?? "-"}`);
      return { builtin: await client.extensions!.listBuiltin(), local: [], discovered };
    };
    s.setExtensionEnabled = async (id: string, enabled: boolean, dir?: string) => {
      log(`setExtensionEnabled:${id}:${enabled}:${dir ?? "-"}`);
      discovered = discovered.map((e) => (e.id === id ? { ...e, disabledByDrone: !enabled } : e));
    };
    s.listIntegrations = async (dir?: string) => {
      log(`listIntegrations:${dir ?? "-"}`);
      const list = (await baseIntegrations()).map((row): ScopedIntegrationEntry =>
        row.kind === "acp"
          ? { ...row, enabled: false, readOnly: true, mode: "detected-only" as const, fullPermission: undefined, toolRouting: undefined }
          : { ...row, scope: "global" as const, overriddenByProject: row.id === "int-mcp-pubmed", builtinMcpEnabled },
      );
      const proj = { ...list.find((r) => r.kind === "mcp")!, id: "int-mcp-proj", name: "proj-tools", scope: "project" as const, overriddenByProject: false };
      return [...list, proj];
    };
    s.getMcpStatus = async (dir?: string) => {
      log(`getMcpStatus:${dir ?? "-"}`);
      return {
        cwd: dir ?? "", projectTrusted: true, builtinMcpEnabled, globalConfig: "~/.pi/agent/mcp.json", errors: [],
        builtinMcpDisabledBy: builtinMcpEnabled ? undefined : (params.mcp === "project" ? "project" : "global"),
        thirdPartyMcp: params.mcp === "third",
      };
    };
    s.enableBuiltinMcp = async (dir?: string) => {
      log(`enableBuiltinMcp:${dir ?? "-"}`);
      builtinMcpEnabled = true;
      return s.getMcpStatus!(dir);
    };
    s.listMcpTools = async (id: string, dir?: string) => {
      log(`listMcpTools:${id}:${dir ?? "-"}`);
      return [{ name: "proj_ping", exposure: "codemode", description: "Project MCP tool" }];
    };
    const baseUpdateMcp = s.updateMcpServer?.bind(s);
    s.updateMcpServer = async (name: string, patch) => {
      log(`updateMcpServer:${name}`);
      return baseUpdateMcp ? baseUpdateMcp(name, patch) : ({ id: name, name, kind: "mcp", detail: "", enabled: true });
    };
  } else {
    s.listExtensions = undefined;
    s.getMcpStatus = async () => { throw Object.assign(new Error("Method not found"), { code: "METHOD_NOT_FOUND" }); };
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <Button testID="r13-switch-project" onPress={() => cwd.set("/Users/alice/proj-b")}>switch</Button>
      <Text testID="r13-calls" style={{ fontSize: 9, color: palette().inkSubtle }}>{calls().join("\n")}</Text>
      <ResourceLibraryScreen client={client} connectionState="connected" activeProjectCwd={cwd()} />
    </View>
  );
}

mount(() => <ResourceLibraryR13Harness />);
