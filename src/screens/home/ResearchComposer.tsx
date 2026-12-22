import { InlineBanner } from "../../primitives";
import { effect, signal, View } from "nsh";
import { ConversationComposer } from "../conversation/ConversationComposer";
import { applyDraftPrefill, withSwarmSlashCommand } from "../conversation/composer-slash-helpers";
import { modelOptions } from "../../client/model-options";
import type { DroneClient, WorkspaceEntry, ModelInfo, ProjectSpace, SlashCommandInfo } from "../../client";
import { language } from "../../i18n";
import { type InsectId } from "../../theme";
import { normalizeScopePath } from "../../app/job-project-scope";
import { filterMentionsForProject, formatMentionsForPrompt, type MentionReference } from "../../app/use-global-asset-index";
import { openLocalAttachment, useFiles } from "../conversation/files";
import type { AttachmentChipItem } from "../conversation/ConversationComposer";

export interface ResearchComposerSubmitPayload {
  text: string;
  botId: InsectId;
  modelId: string;
  thinkingLevel: string;
  attachments: readonly AttachmentChipItem[];
  projectId?: string | null;
  projectCwd?: string;
}

export interface ResearchComposerProps {
  selectedBot: InsectId;
  onSelectBot: (botId: InsectId) => void;
  models: readonly ModelInfo[];
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  onSubmitPrompt: (payload: ResearchComposerSubmitPayload) => void;
  submitting?: boolean;
  client?: DroneClient;
  project?: string;
  projects?: readonly ProjectSpace[];
  selectedProjectId?: string | null;
  onSelectProject?: (project: ProjectSpace | null) => void;
  workspaceFiles?: readonly WorkspaceEntry[];
  slashCommands?: readonly SlashCommandInfo[];
  draftPrefill?: { readonly text: string; readonly seq: number } | null;
  active?: boolean;
  testID?: string;
}

export function ResearchComposer(props: ResearchComposerProps) {
  const draft = signal("");
  let lastPrefillSeq = -1;
  effect(() => {
    const prefill = props.draftPrefill;
    if (!prefill || prefill.seq === lastPrefillSeq) return;
    lastPrefillSeq = prefill.seq;
    draft.update((current) => applyDraftPrefill(current, prefill.text));
  });
  const mentions = signal<readonly MentionReference[]>([]);
  const error = signal<string | null>(null);
  const files = useFiles({ get client() { return props.client; }, sessionId: "home" }, message => error.set(message));
  const thinking = signal("medium");
  const localProjectId = signal<string | null>(null);
  const activeProjects = () => (props.projects ?? []).filter(p => !p.archived);
  const effectiveProjectId = () =>
    props.selectedProjectId !== undefined ? props.selectedProjectId : localProjectId();
  const selectedProject = () => {
    const id = effectiveProjectId();
    return id ? (activeProjects().find(p => p.id === id) ?? null) : null;
  };
  let lastProjectKey = normalizeScopePath(selectedProject()?.cwd);
  const pruneMentionsFor = (cwd: string | undefined) => {
    const next = filterMentionsForProject(mentions(), cwd);
    if (next.length !== mentions().length) mentions.set(next);
  };
  effect(() => {
    const cwd = selectedProject()?.cwd;
    const key = normalizeScopePath(cwd);
    if (key === lastProjectKey) return;
    lastProjectKey = key;
    pruneMentionsFor(cwd);
  });
  const handleSelectProject = (project: ProjectSpace | null) => {
    localProjectId.set(project?.id ?? null);
    lastProjectKey = normalizeScopePath(project?.cwd);
    pruneMentionsFor(project?.cwd);
    props.onSelectProject?.(project);
  };
  const models = () => modelOptions(props.models);
  const model = () => models().find(item => item.value === props.selectedModelId)?.value ?? models()[0]?.value ?? "";
  const busy = () => props.submitting || files.picking();
  let submittingLocal = false;
  const commitSubmit = async (input = draft()) => {
    const chosenProject = selectedProject();
    const rawText = input.trim();
    const currentMentions = filterMentionsForProject(mentions(), chosenProject?.cwd ?? "");
    if ((!rawText && files.attachments().length === 0 && currentMentions.length === 0) || busy() || submittingLocal) return;
    const text = formatMentionsForPrompt(currentMentions, rawText, { targetProjectDir: chosenProject?.cwd ?? "" });
    submittingLocal = true;
    error.set(null);
    const hasProjects = activeProjects().length > 0;
    try {
      await props.onSubmitPrompt({
        text, botId: props.selectedBot, modelId: model(),
        thinkingLevel: thinking(), attachments: files.attachments(),
        ...(hasProjects ? { projectId: chosenProject?.id ?? null, projectCwd: chosenProject?.cwd ?? "" } : {}),
      });
      draft.set("");
      mentions.set([]);
      files.attachments.set([]);
    } catch {
      error.set(language() === "zh" ? "无法开始研究，请检查模型和工作区后重试。" : "Check the model and workspace and try again.");
    } finally {
      submittingLocal = false;
    }
  };

  return (
    <View testID={props.testID ?? "research-composer"} style={{ width: "100%", maxWidth: 720 }}>
      <If when={!!error()}><InlineBanner tone="warn" title={error() ?? ""} /></If>
      <ConversationComposer mode="home" active={props.active} client={props.client} testID="research-composer-card"
        mentions={mentions()}
        onAddMention={(ref) => { if (!mentions().some((m) => m.id === ref.id)) mentions.set([...mentions(), ref]); }}
        onRemoveMention={(id) => mentions.set(mentions().filter((m) => m.id !== id))}
        onPreviewMention={(ref) => { if (ref.path) void openLocalAttachment(ref.path); }}
        project={selectedProject()?.name ?? props.project}
        projects={props.projects}
        selectedProjectId={effectiveProjectId()}
        onSelectProject={props.projects ? handleSelectProject : undefined}
        searchCwd={selectedProject()?.cwd}
        workspaceFiles={props.workspaceFiles}
        slashCommands={withSwarmSlashCommand(props.slashCommands, language() === "zh")}
        draft={draft()} onDraftChange={value => draft.set(value)}
        running={false} queueCount={0} blocked={busy()} attachments={files.attachments()}
        onAddAttachment={() => void files.pick()}
        onDropFiles={(uris) => void files.dropFiles(uris)}
        onRemoveAttachment={files.remove}
        onPreviewAttachment={(att) => void openLocalAttachment(att.path)}
        onSend={() => void commitSubmit()} onAbort={() => {}}
        selectedBot={props.selectedBot} onSelectBot={props.onSelectBot} models={props.models}
        selectedModelId={model()} onSelectModel={props.onSelectModel}
        thinking={thinking()} onThinking={value => thinking.set(value)} />
    </View>
  );
}
