import { pageStyle, PAGE } from "../../theme/page";
import { effect, signal, View } from "nsh";
import { InsetScrollArea } from "../../primitives";
import type { LiteratureRecord, ModelInfo, ProjectSpace, SessionSummary, SlashCommandInfo } from "../../client/types";
import { language } from "../../i18n";
import { MeadowLine } from "../../motion";
import type { InsectId } from "../../theme";
import { withSwarmSlashCommand } from "../conversation/composer-slash-helpers";
import { EditorialClock } from "./EditorialClock";
import { HomeLaunchCards } from "./HomeLaunchCards";
import {
  ResearchComposer,
  type ResearchComposerSubmitPayload,
} from "./ResearchComposer";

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
  /** Optional recent sessions shown in the Continue Research launch card. */
  recentSessions?: readonly SessionSummary[];
  /** Called when a recent session card is clicked. */
  onOpenSession?: (sessionId: string) => void;
  /** Pending knowledge & memory proposals count for the Knowledge launch card. */
  pendingProposalsCount?: number;
  /** Quick jump to Knowledge screen. */
  onOpenKnowledge?: () => void;
  /** Quick jump to Literature screen. */
  onOpenLiterature?: () => void;
  /** Whether this keep-alive screen is currently visible. */
  active?: boolean;
  /** Bumped whenever literature catalog mutates to immediately bypass the 30s SWR window. */
  literatureRevision?: number;
  client?: import("../../client").DroneClient;
  /** Optional fixed date for EditorialClock (useful in tests). */
  now?: Date;
  /** Whether a new session submission is in progress. */
  submitting?: boolean;
  /** Optional one-shot draft prefill (e.g. `/swarm ` launched from ResearchPlanPanel). */
  draftPrefill?: { readonly text: string; readonly seq: number } | null;
  /** Compact/mobile viewport mode. */
  compact?: boolean;
  /** Center stage width in points for responsive launch card stacking. */
  stageWidth?: number;
  testID?: string;
}

const LITERATURE_SWR_TTL_MS = 30_000;

/**
 * Drone v0.41 Research Home Screen:
 * Editorial serif clock & warm greeting -> centered ResearchComposer -> 3 serif launch cards -> MeadowLine.
 */
export function HomeScreen(props: HomeScreenProps) {
  const slashCommands = signal<readonly SlashCommandInfo[]>([]);
  const recentPaper = signal<LiteratureRecord | null>(null);
  const paperCount = signal<number>(0);
  let lastLitFetchAt = 0;
  let lastLitClient: import("../../client").DroneClient | undefined;
  let lastLitRevision: number | undefined;

  const activeProjectCwd = () => {
    const id = props.selectedProjectId;
    return id ? props.projects?.find((p) => p.id === id)?.cwd : undefined;
  };

  effect(() => {
    if (props.active === false) return;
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

  // SWR fetch for Literature launch card summary (invalidates immediately on client/catalog change or error)
  effect(() => {
    if (props.active === false) return;
    const activeClient = props.client;
    const rev = props.literatureRevision;
    if (!activeClient?.literature?.list) return;
    const now = Date.now();
    const fresh =
      lastLitClient === activeClient &&
      lastLitRevision === rev &&
      lastLitFetchAt > 0 &&
      now - lastLitFetchAt < LITERATURE_SWR_TTL_MS;
    if (fresh) return;
    let cancelled = false;
    void activeClient.literature
      .list()
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        lastLitClient = activeClient;
        lastLitRevision = rev;
        lastLitFetchAt = Date.now();
        paperCount.set(list.length);
        recentPaper.set(list[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  });

  return (
    <View
      testID={props.testID ?? "home-screen"}
      style={pageStyle()}
    >
      <InsetScrollArea
        contentStyle={{
          flexGrow: 1,
          justifyContent: "center",
          alignItems: "center",
          gap: PAGE.gap,
        }}
      >
        <EditorialClock
          now={props.now}
          active={props.active}
          compact={props.compact}
          companionBot={props.selectedBot}
        />

        <ResearchComposer
          active={props.active}
          project={props.project}
          projects={props.projects}
          selectedProjectId={props.selectedProjectId}
          onSelectProject={props.onSelectProject}
          workspaceFiles={props.workspaceFiles}
          slashCommands={withSwarmSlashCommand(slashCommands(), language() === "zh")}
          draftPrefill={props.draftPrefill}
          selectedBot={props.selectedBot}
          onSelectBot={props.onSelectBot}
          models={props.models}
          selectedModelId={props.selectedModelId}
          onSelectModel={props.onSelectModel}
          onSubmitPrompt={props.onSubmitPrompt}
          submitting={props.submitting}
          client={props.client}
        />

        <HomeLaunchCards
          recentSessions={props.recentSessions}
          pendingProposalsCount={props.pendingProposalsCount}
          recentPaper={recentPaper()}
          paperCount={paperCount()}
          onOpenSession={props.onOpenSession}
          onOpenKnowledge={props.onOpenKnowledge}
          onOpenLiterature={props.onOpenLiterature}
          compact={props.compact}
          stageWidth={props.stageWidth}
        />
      </InsetScrollArea>

      {/* Quiet botanical horizon closure (opacity 0.55, 1px hairline) */}
      <MeadowLine testID="home-meadow-line" height={props.compact ? 48 : 64} opacity={0.55} />
    </View>
  );
}
