import { signal, Text, View } from "nsh";
import { ConversationComposer } from "../conversation/ConversationComposer";
import { modelOptions } from "../../client/model-options";
import type { DroneClient, WorkspaceEntry, ModelInfo } from "../../client";
import { language } from "../../i18n";
import { palette, type InsectId } from "../../theme";
import { useFiles } from "../conversation/files";
import type { AttachmentChipItem } from "../conversation/ConversationComposer";

export interface ResearchComposerSubmitPayload {
  text: string;
  botId: InsectId;
  modelId: string;
  thinkingLevel: string;
  attachments: readonly AttachmentChipItem[];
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
  workspaceFiles?: readonly WorkspaceEntry[];
  compact?: boolean;
  testID?: string;
}

export function ResearchComposer(props: ResearchComposerProps) {
  const draft = signal("");
  const error = signal<string | null>(null);
  const files = useFiles({ get client() { return props.client; }, sessionId: "home" }, message => error.set(message));
  const thinking = signal("medium");
  const models = () => modelOptions(props.models);
  const model = () => models().find(item => item.value === props.selectedModelId)?.value ?? models()[0]?.value ?? "";
  const busy = () => props.submitting || files.picking();
  const commitSubmit = async (input = draft()) => {
    const text = input.trim();
    if (!text || busy()) return;
    error.set(null);
    try {
      await props.onSubmitPrompt({
        text, botId: props.selectedBot, modelId: model(),
        thinkingLevel: thinking(), attachments: files.attachments(),
      });
    } catch {
      error.set(language() === "zh" ? "无法开始研究，请检查模型和工作区后重试。" : "Check the model and workspace and try again.");
    }
  };

  return (
    <View testID={props.testID ?? "research-composer"} style={{ width: "100%", maxWidth: 720 }}>
      <If when={!!error()}><Text style={{ color: palette().warn, fontSize: 12 }}>{error()}</Text></If>
      <ConversationComposer mode="home" testID="research-composer-card" project={props.project}
        workspaceFiles={props.workspaceFiles} draft={draft()} onDraftChange={value => draft.set(value)}
        running={false} queueCount={0} blocked={busy()} attachments={files.attachments()}
        onAddAttachment={() => void files.pick()} onRemoveAttachment={files.remove}
        onSend={() => void commitSubmit()} onAbort={() => {}}
        selectedBot={props.selectedBot} onSelectBot={props.onSelectBot} models={props.models}
        selectedModelId={model()} onSelectModel={props.onSelectModel}
        thinking={thinking()} onThinking={value => thinking.set(value)} />
    </View>
  );
}
