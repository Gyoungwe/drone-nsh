import { createMockFixtureDriver } from "../../../mocks";
import { effect, mount, signal, Text, View } from "nsh";
import { type ProjectSpace, type SessionSummary } from "../../../../src/client";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { ProjectsScreen } from "../../../../src/screens/projects/ProjectsScreen";

applyDroneTheme();

function ProjectsHarness() {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  client.workspace.pickProjectFolder = async () => "/research/研究资料";
  const projects = signal<ProjectSpace[]>([]);
  const sessions = signal<SessionSummary[]>([]);
  const activeCwd = signal<string>("/research/lung-gut-atlas");
  const lastSelectedProject = signal<string | null>(null);
  const lastOpenedSession = signal<string | null>(null);

  effect(() => {
    void Promise.all([client.ops.listProjects(), client.sessions.list()]).then(
      ([projList, sessList]) => {
        projects.set(projList);
        sessions.set(sessList);
        if (projList[0]) activeCwd.set(projList[0].cwd);
      },
    );
  });

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={lastSelectedProject() !== null}>
        <Text testID="harness-selected-project">{`selected:${lastSelectedProject()}`}</Text>
      </If>
      <If when={lastOpenedSession() !== null}>
        <Text testID="harness-opened-session">{`session:${lastOpenedSession()}`}</Text>
      </If>
      <ProjectsScreen
        client={client}
        projects={projects()}
        activeCwd={activeCwd()}
        sessions={sessions()}
        onProjectsChange={(next) => projects.set(next)}
        onSelectProjectCwd={(cwd) => activeCwd.set(cwd)}
        onSelectProject={(proj) => lastSelectedProject.set(proj.id)}
        onOpenSession={(sid) => lastOpenedSession.set(sid)}
        onCreateSessionInProject={(proj) => {
          void client.sessions.create({ cwd: proj.cwd, title: `${proj.name} 新研究` }).then((created) => {
            sessions.set([created, ...sessions()]);
            lastOpenedSession.set(created.id);
          });
        }}
      />
    </View>
  );
}

mount(ProjectsHarness);
export default ProjectsHarness;
