import { host, mount, View } from "nsh";
import { setLanguage } from "../../../../src/i18n";
import { normalizeResourceLibraryTab, ResourceLibraryScreen, resourceLibraryTab } from "../../../../src/screens/settings/ResourceLibraryScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

/** #544 round 12: the four-shelf 资源库 with a pinger that fails for the Slurm MCP server. */
export default function ResourceLibraryR12Harness() {
  applyDroneTheme();
  setLanguage("zh");
  const params = (host.params ?? {}) as { shelf?: string };
  resourceLibraryTab.set(normalizeResourceLibraryTab(params.shelf));

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const baseRefresh = client.settings.refreshMcpServer!.bind(client.settings);
  client.settings.refreshMcpServer = async (name: string) => {
    if (/slurm/i.test(name)) {
      return { ok: false, name, toolCount: 0, tools: [], error: "连接被拒绝：ECONNREFUSED 10.0.0.8:443", latencyMs: 0 };
    }
    return baseRefresh(name);
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <ResourceLibraryScreen client={client} connectionState="connected" />
    </View>
  );
}

mount(() => <ResourceLibraryR12Harness />);
