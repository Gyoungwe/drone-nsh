import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { modelOptions } from "../../client/model-options";
import type { DroneClient, ModelInfo } from "../../client";
import { language } from "../../i18n";
import { Select, V2Button } from "../../primitives";
import { assistantInsect, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { homeStr } from "./strings";
import { BotSelect } from "./BotSelect";
import { useFiles } from "../conversation/files";
import type { AttachmentChipItem } from "../conversation/ConversationComposer";

const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const names = ["关闭", "最低", "低", "中", "高", "特高", "最大"];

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
  compact?: boolean;
  testID?: string;
}

export function ResearchComposer(props: ResearchComposerProps) {
  const draft = signal("");
  const focused = signal(false);
  const isComposing = signal(false);
  const error = signal<string | null>(null);
  const files = useFiles({ get client() { return props.client; }, sessionId: "home" }, message => error.set(message));
  const thinking = signal("medium");
  const thinkingOptions = () => levels.map((value, index) => ({
    value, label: language() === "zh" ? "思考 · " + names[index] : "Thinking · " + value,
  }));
  const models = () => modelOptions(props.models);
  const model = () => models().find(item => item.value === props.selectedModelId)?.value ?? models()[0]?.value ?? "";
  const busy = () => props.submitting || files.picking() || isComposing();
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
      <View testID="research-composer-card" style={{
        borderRadius: RADIUS.panel, borderWidth: 1, borderColor: focused() ? palette().borderStrong : palette().border,
        backgroundColor: palette().surface, padding: props.compact ? 12 : 16, gap: 12,
      }}>
        <If when={files.attachments().length > 0}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Each of={files.attachments()} key={file => file.id}>
              {file => (
                <V2Button variant="secondary" size="sm" testID={`attachment-remove-${file().id}`}
                  accessibilityLabel={`移除附件 ${file().name}`} onPress={() => files.remove(file().id)}>
                  {`${file().name}   ×`}
                </V2Button>
              )}
            </Each>
          </View>
        </If>
        <Input testID="research-composer-input" accessibilityLabel={homeStr("composer.placeholder")}
          value={draft()} placeholder={homeStr("composer.placeholder")} multiline={true}
          submitBehavior="submit" returnKeyType="send"
          onFocus={() => focused.set(true)} onBlur={() => focused.set(false)}
          onChange={event => draft.set(event.value)}
          onCompositionChange={event => isComposing.set(event.composing)}
          onSubmit={event => void commitSubmit(event.text)}
          style={{ minHeight: props.compact ? 68 : 84, maxHeight: 200, fontSize: TYPOGRAPHY.fontSize.md,
            lineHeight: 21, color: palette().ink, backgroundColor: "transparent" }}
        />
        <If when={isComposing() || !!error()}>
          <Text style={{ fontSize: 12, color: palette().warn }}>
            {isComposing() ? homeStr("composer.composing") : error()}
          </Text>
        </If>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8,
          paddingTop: 10, borderTopWidth: 1, borderTopColor: palette().border }}>
          <V2Button size="sm" variant="secondary" testID="composer-attach-btn"
            accessibilityLabel="添加附件" disabled={files.picking() || props.submitting} onPress={() => void files.pick()}>＋</V2Button>
          <BotSelect value={assistantInsect(props.selectedBot)} onChange={props.onSelectBot} />
          <Select testID="composer-model-select" label={homeStr("composer.modelLabel")} size="sm"
            value={model()} options={models()} placeholder="暂无可用模型"
            disabled={!models().length} onChange={value => props.onSelectModel(value)} />
          <Select testID="composer-thinking-select" label="思考强度" size="sm"
            value={thinking()} options={thinkingOptions()} onChange={value => thinking.set(value)} />
          <View style={{ flexGrow: 1 }} />
          <V2Button testID="composer-submit-btn" variant="primary" size={props.compact ? "touch" : "sm"}
            disabled={!draft().trim() || busy()} busy={props.submitting} onPress={() => void commitSubmit()}>
            {homeStr("composer.submit")}
          </V2Button>
        </View>
      </View>
    </View>
  );
}
