import { pageStyle, PAGE } from "../../theme/page";
import { effect, Scroll, signal, Text, View } from "nsh";
import type { ModelInfo, ProjectSpace, SessionSummary, SlashCommandInfo } from "../../client/types";
import { MeadowLine } from "../../motion";
import { ActionChip } from "../../primitives";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { EditorialClock } from "./EditorialClock";
import {
  ResearchComposer,
  type ResearchComposerSubmitPayload,
} from "./ResearchComposer";
import { homeStr } from "./strings";

export interface HomeScreenProps {
  project?: string;
  projects?: readonly ProjectSpace[];
  selectedProjectId?: string | null;
  onSelectProject?: (project: ProjectSpace | null) => void;
  workspaceFiles?: readonly import("../../client").WorkspaceEntry[];
  /** Active insect bot ID for new research sessions. */
  selectedBot: InsectId;
  /** Called when the user switches the active insect bot. */
  onSelectBot: (botId: InsectId) => void;
  /** Available models to pick from. */
  models: readonly ModelInfo[];
  /** Currently selected model ID. */
  selectedModelId: string;
  /** Called when the user changes the model. */
  onSelectModel: (modelId: string) => void;
  /** Called when a new research prompt is submitted from the composer. */
  onSubmitPrompt: (payload: ResearchComposerSubmitPayload) => void;
  /** Optional recent sessions shown as quiet one-click resume chips. */
  recentSessions?: readonly SessionSummary[];
  /** Called when a recent session chip is clicked. */
  onOpenSession?: (sessionId: string) => void;
  client?: import("../../client").DroneClient;
  /** Optional fixed date for EditorialClock (useful in tests). */
  now?: Date;
  /** Whether a new session submission is in progress. */
  submitting?: boolean;
  /** Compact/mobile viewport mode. */
  compact?: boolean;
  testID?: string;
}

/**
 * Quiet Monochrome v2 Research Home Screen:
 * Editorial serif clock & warm greeting -> centered ResearchComposer -> 0.55 opacity MeadowLine.
 */
export function HomeScreen(props: HomeScreenProps) {
  const slashCommands = signal<readonly SlashCommandInfo[]>([]);
  const activeProjectCwd = () => {
    const id = props.selectedProjectId;
    return id ? props.projects?.find((p) => p.id === id)?.cwd : undefined;
  };
  effect(() => {
    const activeClient = props.client;
    const cwd = activeProjectCwd();
    if (!activeClient?.sessions.listSlashCommands) {
      slashCommands.set([]);
      return;
    }
    let cancelled = false;
    void activeClient.sessions
      .listSlashCommands(undefined, cwd)
      .then((list) => {
        if (!cancelled && Array.isArray(list)) slashCommands.set(list);
      })
      .catch(() => {
        if (!cancelled) slashCommands.set([]);
      });
    return () => {
      cancelled = true;
    };
  });

  const recentList = () =>
    (props.recentSessions ?? []).filter((s) => !s.archived).slice(0, 2);

  return (
    <View
      testID={props.testID ?? "home-screen"}
      style={pageStyle()}
    >
      <Scroll
        style={{ flex: 1 }}
        contentStyle={{
          flexGrow: 1,
          justifyContent: "center",
          alignItems: "center",
          gap: PAGE.gap,
        }}
      >
        <EditorialClock now={props.now} compact={props.compact} />

        <ResearchComposer project={props.project}
          projects={props.projects}
          selectedProjectId={props.selectedProjectId}
          onSelectProject={props.onSelectProject}
          workspaceFiles={props.workspaceFiles}
          slashCommands={slashCommands()}
          selectedBot={props.selectedBot}
          onSelectBot={props.onSelectBot}
          models={props.models}
          selectedModelId={props.selectedModelId}
          onSelectModel={props.onSelectModel}
          onSubmitPrompt={props.onSubmitPrompt}
          submitting={props.submitting}
          client={props.client}
        />

        {/* Quiet recent-session resume strip (Zero Box-in-Box) */}
        <If when={recentList().length > 0 && Boolean(props.onOpenSession)}>
          <View
            testID="home-recent-sessions"
            style={{
              width: "100%",
              maxWidth: 720,
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkSubtle,
              }}
            >
              {homeStr("home.recent")}
            </Text>
            <Each of={recentList()} key={(s) => s.id}>
              {(session) => {
                const colors = () => assistantTheme(session().botId);
                return (
                  <ActionChip
                    testID={`home-resume-${session().id}`}
                    label={session().title}
                    icon={
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colors().fill,
                          borderWidth: 1,
                          borderColor: colors().stroke,
                        }}
                      />
                    }
                    onPress={() => props.onOpenSession?.(session().id)}
                  />
                );
              }}
            </Each>
          </View>
        </If>
      </Scroll>

      {/* Quiet botanical horizon closure (opacity 0.55, 1px hairline) */}
      <MeadowLine testID="home-meadow-line" height={props.compact ? 48 : 64} opacity={0.55} />
    </View>
  );
}
