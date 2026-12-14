import { mockAppConfig } from "../../../mocks";
import { mount, signal, Text, View } from "nsh";
import { createDroneApp } from "../../../../src/app";
import { ConversationScreen } from "../../../../src/screens/conversation";
import { HomeScreen } from "../../../../src/screens/home/HomeScreen";

mount(() => {
  const app = createDroneApp(mockAppConfig());
  const client = app.client();
  const trace = signal("");
  const cwdTrace = signal("");
  const create = client.sessions.create;
  client.sessions.create = async input => {
    trace.set(input.modelRef + "|" + input.thinkingLevel);
    cwdTrace.set("cwd:" + input.cwd);
    return create(input);
  };
  client.workspace.pickAttachment = async () => ({
    id: "agenda", name: "议程.txt", kind: "file", path: "/research/议程.txt",
  });
  client.workspace.validateAttachments = async paths => trace.set(trace() + "|checked:" + paths.join());
  client.sessions.send = async (id, text, paths) => {
    if (id === app.activeSessionId() && text.includes("整理议程"))
      trace.set(trace() + "|sent:" + paths?.join());
    return { messageId: "reply" };
  };
  return (
    <View style={{ flex: 1 }}>
      <Text>{trace()}</Text>
      <Text testID="first-turn-cwd">{cwdTrace()}</Text>
      <If when={!app.activeSessionId()}>
        <HomeScreen client={client} selectedBot="bee" onSelectBot={() => {}}
          project={app.activeProject()?.name}
          projects={app.projects()}
          selectedProjectId={app.activeProject()?.id ?? null}
          onSelectProject={app.selectHomeProject}
          models={app.models()} selectedModelId={app.selectedModelId()}
          onSelectModel={app.selectModel} onSubmitPrompt={app.submitFromHome} />
      </If>
      <If when={!!app.activeSessionId()}>
        <ConversationScreen client={client} sessionId={app.activeSessionId()!} takeFirstTurn={app.takeFirstTurn} />
      </If>
    </View>
  );
});
