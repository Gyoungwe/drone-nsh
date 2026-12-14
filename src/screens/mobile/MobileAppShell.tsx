import { safeArea, signal, View } from "nsh";
import type {
  DroneClient,
  KnowledgeProposal,
  MemoryProposal,
  ModelInfo,
  ProjectSpace,
  SessionSummary,
} from "../../client";
import { language } from "../../i18n";
import { palette } from "../../theme";
import { MobileTabBar, type MobileTabItem } from "../shell/MobileTabBar";
import { normalizeProjectCwd } from "../shell/sidebar-projects";
import type { MobileTabId } from "./constants";
import { MobileChatView } from "./MobileChatView";
import { MobileHostFilesSheet } from "./MobileHostFilesSheet";
import { MobileKnowledgeView } from "./MobileKnowledgeView";
import { MobileLiteratureView } from "./MobileLiteratureView";
import { MobileProjectsView } from "./MobileProjectsView";
import { MobileSessionsSheet } from "./MobileSessionsSheet";

export interface MobileAppShellProps {
  readonly client: DroneClient;
  readonly sessions: readonly SessionSummary[];
  readonly projects: readonly ProjectSpace[];
  readonly activeSessionId: string | null;
  readonly activeCwd: string;
  readonly models: readonly ModelInfo[];
  readonly selectedModelId: string;
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly knowledgeProposals?: readonly KnowledgeProposal[];
  readonly onSelectSession: (sessionId: string) => void;
  readonly onNewSession: () => Promise<SessionSummary | string | null | undefined> | void;
  readonly onNewSessionInProject?: (cwd: string) => Promise<SessionSummary | string | null | undefined> | void;
  readonly onSelectModel?: (ref: string) => void;
  readonly onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => Promise<unknown> | void;
  readonly onResolveKnowledgeProposal?: (
    id: string,
    decision: "accept" | "reject",
  ) => Promise<unknown> | void;
  readonly displayCwd?: (cwd: string) => string;
  /** True when mounted inside desktop `MobilePreviewModal` (safe areas handled by frame chrome). */
  readonly inPreviewFrame?: boolean;
  readonly initialTab?: MobileTabId;
  readonly testID?: string;
}

/**
 * Dedicated iPhone 16 Pro (393×852 pt) mobile shell shared identically between
 * native narrow/iOS viewports and the desktop `MobilePreviewModal` live frame.
 */
export function MobileAppShell(props: MobileAppShellProps) {
  const isZh = () => language() === "zh";
  const activeTab = signal<MobileTabId>(props.initialTab ?? "chat");
  const sessionsSheetOpen = signal(false);
  const hostFilesSheetOpen = signal(false);
  const hostFilesTarget = signal<{ cwd: string; label?: string } | null>(null);

  const activeSession = () =>
    props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;

  const activeProject = () => {
    const norm = normalizeProjectCwd(activeSession()?.cwd || props.activeCwd);
    return props.projects.find((p) => !p.archived && normalizeProjectCwd(p.cwd) === norm) ?? null;
  };

  const pendingProposalsCount = () =>
    (props.memoryProposals ?? []).filter((p) => p.status === "pending").length +
    (props.knowledgeProposals ?? []).filter((p) => p.status === "pending").length;

  const tabs = (): readonly MobileTabItem[] => [
    { id: "chat", label: isZh() ? "对话" : "Chat" },
    { id: "projects", label: isZh() ? "项目" : "Projects" },
    { id: "knowledge", label: isZh() ? "知识" : "Knowledge", badgeCount: pendingProposalsCount() },
    { id: "literature", label: isZh() ? "文献" : "Literature" },
  ];

  const openHostFilesFor = (cwd: string, label?: string) => {
    hostFilesTarget.set({ cwd, label });
    hostFilesSheetOpen.set(true);
  };

  const currentHostFilesCwd = () =>
    hostFilesTarget()?.cwd || activeSession()?.cwd || props.activeCwd;

  const currentHostFilesLabel = () =>
    hostFilesTarget()?.label ||
    activeProject()?.name ||
    (props.displayCwd ? props.displayCwd(currentHostFilesCwd()) : undefined);

  const handleEnterProjectChat = (project: ProjectSpace) => {
    const norm = normalizeProjectCwd(project.cwd);
    const matching = props.sessions
      .filter((s) => !s.archived && normalizeProjectCwd(s.cwd) === norm)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (matching.length > 0) {
      props.onSelectSession(matching[0]!.id);
    } else if (props.onNewSessionInProject) {
      void props.onNewSessionInProject(project.cwd);
    } else {
      void props.onNewSession();
    }
    activeTab.set("chat");
  };

  return (
    <View
      testID={props.testID ?? "mobile-app-shell"}
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        backgroundColor: palette().canvas,
        position: "relative",
        overflow: "hidden",
        paddingTop: props.inPreviewFrame ? 0 : safeArea().top,
      }}
    >
      {/* Active Mobile Tab View */}
      <View style={{ flex: 1, minHeight: 0 }}>
        <If when={activeTab() === "chat"}>
          <MobileChatView
            client={props.client}
            activeSessionId={props.activeSessionId}
            activeSession={activeSession()}
            activeProjectName={activeProject()?.name}
            models={props.models}
            selectedModelId={props.selectedModelId}
            onSelectModel={props.onSelectModel}
            onOpenSessions={() => sessionsSheetOpen.set(true)}
            onOpenHostFiles={() =>
              openHostFilesFor(activeSession()?.cwd || props.activeCwd, activeProject()?.name)
            }
            onNewSession={props.onNewSession}
          />
        </If>

        <If when={activeTab() === "projects"}>
          <MobileProjectsView
            projects={props.projects}
            sessions={props.sessions}
            activeCwd={props.activeCwd}
            onEnterProjectChat={handleEnterProjectChat}
            onOpenProjectFiles={(project) => openHostFilesFor(project.cwd, project.name)}
          />
        </If>

        <If when={activeTab() === "knowledge"}>
          <MobileKnowledgeView
            client={props.client}
            memoryProposals={props.memoryProposals}
            knowledgeProposals={props.knowledgeProposals}
            onResolveMemoryProposal={props.onResolveMemoryProposal}
            onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
          />
        </If>

        <If when={activeTab() === "literature"}>
          <MobileLiteratureView client={props.client} />
        </If>
      </View>

      {/* Streamlined 4-Tab Bottom Navigation Bar (44pt+ thumb targets) */}
      <MobileTabBar
        testID="mobile-tab-bar"
        tabs={tabs()}
        activeTabId={activeTab()}
        onSelectTab={(id) => activeTab.set(id as MobileTabId)}
        inPreviewFrame={props.inPreviewFrame}
      />

      {/* In-Frame Sessions Switcher Drawer */}
      <MobileSessionsSheet
        open={sessionsSheetOpen()}
        contained={props.inPreviewFrame}
        onClose={() => sessionsSheetOpen.set(false)}
        sessions={props.sessions}
        projects={props.projects}
        activeSessionId={props.activeSessionId}
        onSelectSession={(sid) => {
          props.onSelectSession(sid);
          activeTab.set("chat");
        }}
        onNewSession={() => {
          void props.onNewSession();
          activeTab.set("chat");
        }}
        onNewSessionInProject={
          props.onNewSessionInProject
            ? (cwd) => {
                void props.onNewSessionInProject?.(cwd);
                activeTab.set("chat");
              }
            : undefined
        }
      />

      {/* In-Frame Host Files Remote Browser Drawer */}
      <MobileHostFilesSheet
        open={hostFilesSheetOpen()}
        contained={props.inPreviewFrame}
        onClose={() => hostFilesSheetOpen.set(false)}
        client={props.client}
        rootCwd={currentHostFilesCwd()}
        rootLabel={currentHostFilesLabel()}
      />
    </View>
  );
}
