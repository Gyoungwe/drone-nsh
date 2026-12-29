import { Scroll, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type { BotSquadronMember, ModelInfo } from "../../client";
import { modelOptions } from "../../client/model-options";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, InlineBanner, Select, UiIcon, V2Button } from "../../primitives";
import { textStats } from "../../text";
import { palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "./doc-preview";
import { opsT } from "./strings";

const FOLLOW_DEFAULT = "default";

export function countDocStats(content: string | undefined): { lines: number; chars: number } {
  return textStats(content ?? "", "drop-one");
}

export function docFileName(kind: "soul" | "memory"): string {
  return kind === "soul" ? "SOUL.md" : "MEMORY.md";
}

export function docSubtitle(kind: "soul" | "memory"): string {
  return kind === "soul" ? opsT("botRoleDoc") : opsT("botMemoryDoc");
}

export function AssistantModel(props: {
  bot: BotSquadronMember;
  models: readonly ModelInfo[];
  save?: (id: InsectId, model: string | null) => Promise<void>;
}) {
  const saving = signal(false);
  const failed = signal(false);
  const options = () => [
    { value: FOLLOW_DEFAULT, label: opsT("botModelDefault") },
    ...modelOptions(props.models),
  ];
  const supported = () => Boolean(props.save) && props.bot.model !== undefined;
  const fallback = () =>
    props.bot.modelFallback ||
    Boolean(props.bot.model && !options().some((o) => o.value === props.bot.model));
  const current = () => (fallback() ? FOLLOW_DEFAULT : props.bot.model ?? FOLLOW_DEFAULT);

  const select = async (value: string) => {
    if (!props.save || saving() || !supported() || value === current()) return;
    saving.set(true);
    failed.set(false);
    try {
      await props.save(props.bot.id, value === FOLLOW_DEFAULT ? null : value);
    } catch {
      failed.set(true);
    } finally {
      saving.set(false);
    }
  };

  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{opsT("botModel")}</Text>
      <View style={{ maxWidth: 440 }}>
        <Select
          testID="bot-model-select"
          label={opsT("botModel")}
          size="sm"
          value={current()}
          options={options()}
          disabled={!supported() || saving()}
          searchable={options().length > 10}
          onChange={(value) => void select(value)}
        />
      </View>
      <If when={!supported() || failed() || fallback() || options().length === 1}>
        <Text testID="bot-model-note" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
          {!supported()
            ? opsT("botModelUnsupported")
            : failed()
              ? opsT("botModelError")
              : fallback()
                ? opsT("botModelFallback")
                : opsT("botModelEmpty")}
        </Text>
      </If>
    </View>
  );
}

export function BotDocLinkButton(props: {
  bot: BotSquadronMember;
  kind: "soul" | "memory";
  active: boolean;
  onPress: () => void;
}) {
  const content = () => (props.kind === "soul" ? props.bot.soulContent : props.bot.memoryContent);
  const stats = () => countDocStats(content());
  const file = () => docFileName(props.kind);
  const sub = () => docSubtitle(props.kind);

  return (
    <Button
      testID={props.kind === "soul" ? "ops-bot-doc-soul" : "ops-bot-doc-memory"}
      accessibilityLabel={`${file()} ${sub()}`}
      onPress={props.onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.smOptical,
        paddingHorizontal: SPACE.mdOptical,
        paddingVertical: SPACE.smOptical,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: props.active ? palette().ink : palette().border,
        backgroundColor: props.active ? palette().surfaceSubtle : palette().canvas,
      }}
    >
      <UiIcon
        name={props.kind === "soul" ? "file-text" : "sparkles"}
        size={12}
        color={palette().inkSubtle}
        strokeWidth={1.7}
      />
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.xs,
          fontWeight: "600",
          fontFamily: "monospace",
          color: palette().info,
          textDecorationLine: "underline",
        }}
      >
        {file()}
      </Text>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>{sub()}</Text>
      <Text
        testID={props.kind === "soul" ? "ops-bot-doc-soul-stats" : "ops-bot-doc-memory-stats"}
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          color: palette().inkSubtle,
          fontVariant: [...TYPOGRAPHY.tabularNums],
        }}
      >
        {opsT("botDocStats", { lines: stats().lines, chars: stats().chars })}
      </Text>
    </Button>
  );
}

export interface BotInlineDocEditorProps {
  readonly kind: "soul" | "memory";
  readonly draft: string;
  readonly mode: "edit" | "preview";
  readonly saving: boolean;
  readonly notice: string | null;
  readonly error: string | null;
  readonly unsavedGuardOpen: boolean;
  readonly onModeChange: (mode: "edit" | "preview") => void;
  readonly onDraftChange: (value: string) => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
  readonly onDiscardGuard: () => void;
  readonly onKeepEditing: () => void;
}

export function BotInlineDocEditor(props: BotInlineDocEditorProps) {
  const zh = () => language() === "zh";
  const draftStats = () => countDocStats(props.draft);

  return (
    <View
      testID="ops-bot-doc-editor"
      style={{
        marginTop: 4,
        padding: 12,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        backgroundColor: palette().canvas,
        gap: 8,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            fontFamily: "monospace",
            color: palette().ink,
          }}
        >
          {opsT("botDocEditing", {
            file: `${docFileName(props.kind)} · ${docSubtitle(props.kind)}`,
          })}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <V2Button
            testID="ops-bot-doc-mode-edit"
            variant={props.mode === "edit" ? "primary" : "ghost"}
            size="xs"
            onPress={() => props.onModeChange("edit")}
          >
            {zh() ? "编辑" : "Edit"}
          </V2Button>
          <V2Button
            testID="ops-bot-doc-mode-preview"
            variant={props.mode === "preview" ? "primary" : "ghost"}
            size="xs"
            onPress={() => props.onModeChange("preview")}
          >
            {zh() ? "预览" : "Preview"}
          </V2Button>
          <V2Button
            testID="ops-bot-doc-close-btn"
            variant="ghost"
            size="xs"
            onPress={props.onClose}
          >
            {opsT("botDocCancel")}
          </V2Button>
        </View>
      </View>

      <If when={props.unsavedGuardOpen}>
        <InlineBanner
          testID="ops-bot-doc-unsaved-guard"
          tone="warn"
          title={zh() ? "有未保存更改，确认关闭？" : "Discard unsaved edits?"}
          actions={
            <View style={{ flexDirection: "row", gap: 6 }}>
              <V2Button
                testID="ops-bot-doc-guard-discard"
                variant="secondary"
                size="xs"
                disabled={props.saving}
                onPress={props.onDiscardGuard}
              >
                {zh() ? "放弃" : "Discard"}
              </V2Button>
              <V2Button
                testID="ops-bot-doc-guard-cancel"
                variant="ghost"
                size="xs"
                onPress={props.onKeepEditing}
              >
                {zh() ? "继续编辑" : "Keep editing"}
              </V2Button>
            </View>
          }
        />
      </If>

      <If when={props.error !== null}>
        <InlineBanner testID="ops-bot-doc-error-banner" tone="err">
          {props.error ?? ""}
        </InlineBanner>
      </If>

      <If when={props.mode === "edit"}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="ops-bot-doc-textarea"
          multiline={true}
          value={props.draft}
          onChange={(e) => props.onDraftChange(e.value)}
          style={{
            ...fieldStyle({ multiline: true, tone: "surface" }),
            minHeight: 112,
            padding: 10,
            borderColor: palette().border,
            fontFamily: "monospace",
            fontSize: TYPOGRAPHY.fontSize.xs,
          }}
        />
      </If>

      <If when={props.mode === "preview"}>
        <Scroll
          testID="ops-bot-doc-preview"
          style={{
            minHeight: 112,
            maxHeight: 240,
            padding: 10,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <TextView
            markdown={
              props.draft.trim()
                ? sanitizeBotDocPreviewMarkdown(props.draft)
                : (zh() ? "*（空文档）*" : "*(Empty)*")
            }
            onLinkPress={(e) => openSafePreviewLink(e.url)}
            selectable={true}
            options={{ math: true, alerts: true, links: true }}
            styles={{ paragraph: { color: palette().ink, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18 } }}
          />
        </Scroll>
      </If>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text
          testID="ops-bot-doc-live-stats"
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            color: palette().inkSubtle,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {opsT("botDocStats", {
            lines: draftStats().lines,
            chars: draftStats().chars,
          })}
        </Text>
        <V2Button
          testID="ops-bot-doc-save-btn"
          variant="primary"
          size="xs"
          busy={props.saving}
          disabled={props.saving}
          onPress={props.onSave}
        >
          {props.saving ? opsT("botDocSaving") : opsT("botDocSave")}
        </V2Button>
      </View>

      <If when={props.notice !== null}>
        <InlineBanner testID="ops-bot-doc-saved-banner" tone="ok">
          {props.notice ?? ""}
        </InlineBanner>
      </If>
    </View>
  );
}
