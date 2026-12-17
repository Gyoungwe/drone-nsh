import { host, mount, View } from "nsh";
import { setLanguage } from "../../../../src/i18n";
import { InspectorLoadedContextCard } from "../../../../src/screens/shell/InspectorLoadedContextCard";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

/** #544 round 13: the inspector's 「已加载指令与上下文」 card against new / old / empty hosts. */
export default function LoadedContextHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const mode = ((host.params ?? {}) as { mode?: string }).mode ?? "new";
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const f = (displayPath: string, scope: "global" | "project" | "ancestor") => ({ path: displayPath.replace("~", "/Users/alice"), displayPath, scope });
  if (mode === "old") {
    client.sessions.loadedResources = async () => { throw Object.assign(new Error("Method not found"), { code: "METHOD_NOT_FOUND" }); };
  } else {
    client.sessions.loadedResources = async (sessionId: string) => ({
      sessionId, cwd: "/Users/alice/mono/app", projectTrusted: true,
      contextFiles: mode === "empty" ? [] : [f("~/.pi/agent/AGENTS.md", "global"), f("~/mono/AGENTS.md", "ancestor"), f("~/mono/app/AGENTS.md", "project"), f("~/mono/app/CLAUDE.md", "project")],
      systemPromptSource: mode === "empty" ? undefined : f("~/mono/app/.pi/SYSTEM.md", "project"),
      appendSystemPromptSources: mode === "empty" ? [] : [f("~/.pi/agent/APPEND_SYSTEM.md", "global")],
      extensionErrors: mode === "empty" ? [] : [{ path: "/Users/alice/.pi/agent/extensions/broken.ts", error: "SyntaxError" }],
    });
  }
  return (
    <View testID="loaded-context-host" style={{ flex: 1, padding: 12, backgroundColor: palette().canvas }}>
      <InspectorLoadedContextCard client={client} sessionId="s-1" />
    </View>
  );
}

mount(() => <LoadedContextHarness />);
