import { Image, Scroll, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  artifactBasename,
  clearStagedCommentRefsForSession,
  getStagedCommentRefsForSession,
  removeStagedCommentRef,
  requestJumpToComment,
} from "../../app/artifact-comments-store";
import { resolveWorkspaceFilePath } from "../projects/project-helpers";
import { homeStr } from "../home/strings";
import { language } from "../../i18n";
import { BotSelect } from "../home/BotSelect";
import { CloseButton, fieldStyle, inputFocusStyle, InlineBanner, PressableRow, Select, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { abbreviateFileName } from "./attachment-format";
import { CommentRefChip } from "./CommentRefChip";
import { ComposerModelSelect } from "./ComposerModelSelect";
import { classifyAttachmentKind, isImageAttachment } from "./files";
import { MentionChipsStrip, MentionPickerPopover } from "./MentionPickerPopover";
import { MAX_PENDING_QUEUE } from "./PendingQueueBar";
import { ct } from "./strings";


import { createComposerState, type ConversationComposerProps } from "./composer-state";
export type { AttachmentChipItem, ConversationComposerProps } from "./composer-state";

export function ConversationComposer(props: ConversationComposerProps) {
  const {
    setInputRef, slashSourceBadge, DEFAULT_PROJECT_VALUE,
    isComposing, drop, home, child,
    focused, mentionDismissed, mentionKind, activeMention,
    mentionOpen, assetIndex, handleSelectMention, commands,
    clampedSlashIndex, thinkingOptions, canSubmit, isQueueFull,
    modelOptions, effectiveModelId, showVisionWarning, showThinkingSelect,
    enqueueLabel, handleDraftInput, handleAttachmentPress, activeProjects,
    showProjectPicker, projectOptions, effectiveProjectValue,
  } = createComposerState(props);
  const activeCommentRefs = () =>
    home() || child() ? [] : getStagedCommentRefsForSession(props.sessionId);
  const effectiveCanSubmit = () =>
    canSubmit() || (!props.blocked && !isComposing() && activeCommentRefs().length > 0);
  const showChipsRow = () => (props.mentions?.length ?? 0) > 0 || activeCommentRefs().length > 0;
  return (
    <View style={{ gap: 6 }} {...drop.viewProps}>
      <If when={showVisionWarning()}>
        <InlineBanner testID="composer-vision-warning" tone="warn" title={ct("conv.visionUnsupportedTitle")}>
          {ct("conv.visionUnsupportedHint")}
        </InlineBanner>
      </If>
      <View
        testID={props.testID ?? "conversation-composer"}
        style={{
          backgroundColor: palette().popover,
          borderRadius: RADIUS.panel,
          borderStyle: drop.highlighted() ? "dashed" : "solid",
          borderWidth: 1,
          borderColor: drop.highlighted() ? palette().primary : focused() ? palette().borderStrong : palette().border,
          ...(drop.highlighted() ? { backgroundColor: palette().surfaceSubtle } : {}),
          paddingHorizontal: 12, paddingVertical: 10, gap: 8,
        }}
      >
      <If when={drop.highlighted()}>
        <View testID="composer-drop-hint" style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.control, backgroundColor: palette().chips.paper.bg }}>
          <Text style={{ fontSize: 12, fontWeight: "500", color: palette().chips.paper.fg }}>{drop.hintText()}</Text>
        </View>
      </If>
      {/* Lightweight attachment preview strip (abbreviated hyperlink pills) */}
      <If when={props.attachments.length > 0}>
        <View testID="composer-attachments" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <Each of={props.attachments} key={(att) => att.id}>
            {(att) => (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <If when={isImageAttachment(att())}>
                  <Image src={"file://" + encodeURI(att().path)} style={{ width: 44, height: 44, borderRadius: RADIUS.tag }} />
                </If>
                <PressableRow
                  testID={`attachment-chip-${att().id}`}
                  radius={RADIUS.pill}
                  onPress={() => handleAttachmentPress(att())}
                  style={{ height: 26, paddingHorizontal: 10, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().infoSurface, flexDirection: "row", alignItems: "center", gap: 5 }}
                >
                  <UiIcon name={isImageAttachment(att()) ? "image" : "file-text"} size={11} color={palette().info} strokeWidth={1.7} />
                  <Text style={{ fontSize: 11, fontWeight: "500", color: palette().info, textDecorationLine: "underline" }}>{abbreviateFileName(att().name)}</Text>
                </PressableRow>
                <If when={Boolean(props.onRemoveAttachment)}>
                  <CloseButton testID={`attachment-remove-${att().id}`} accessibilityLabel={`移除 ${att().name}`} onPress={() => props.onRemoveAttachment?.(att().id)} />
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={props.draft.startsWith("/") && commands().length > 0}>
        <View
          testID="composer-commands"
          style={{
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
            paddingBottom: 6,
          }}
        >
          <Scroll style={{ maxHeight: 240 }} contentStyle={{ gap: 3 }}>
            <Each of={commands()} key={item => item.name}>
              {item => {
                const isSelected = () => commands()[clampedSlashIndex()]?.name === item().name;
                return (
                <Button
                  testID={"slash-" + item().name}
                  onPress={() => item().run()}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().borderStrong : "transparent",
                    backgroundColor: isSelected() ? palette().surfaceHover : palette().surfaceSubtle,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        fontFamily: "monospace",
                        color: palette().ink,
                        flexShrink: 0,
                      }}
                    >
                      {"/" + item().name + (item().argumentHint ? " " + item().argumentHint : "")}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: palette().inkMuted,
                        flex: 1,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {item().description}
                    </Text>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 1,
                      borderRadius: RADIUS.tag,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      flexShrink: 0,
                    }}
                  >
                    <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                      {slashSourceBadge(item().source)}
                    </Text>
                  </View>
                </Button>
                );
              }}
            </Each>
          </Scroll>
          <View
            testID="composer-commands-hint"
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              paddingTop: 4,
              paddingHorizontal: 4,
            }}
          >
            <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
              {ct("conv.slashKeyHint")}
            </Text>
          </View>
        </View>
      </If>
      <If when={showChipsRow()}>
        <View testID="composer-chips-row" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <MentionChipsStrip
            mentions={props.mentions ?? []}
            onPreview={props.onPreviewMention}
            onRemove={props.onRemoveMention}
          />
          <CommentRefChip
            refs={activeCommentRefs()}
            onRemove={(id) => removeStagedCommentRef(id, props.sessionId)}
            onClearAll={() => clearStagedCommentRefsForSession(props.sessionId)}
            onJumpToComment={(ref) => {
              requestJumpToComment(ref);
              const fullPath = props.workspacePath
                ? resolveWorkspaceFilePath(props.workspacePath, ref.relativePath)
                : ref.relativePath;
              const name = artifactBasename(ref.relativePath);
              props.onPreviewAttachment?.({ id: `cmt:${ref.id}`, name, path: fullPath, kind: classifyAttachmentKind(name || fullPath) });
            }}
          />
        </View>
      </If>
      <MentionPickerPopover
        open={mentionOpen()}
        active={props.active}
        loading={assetIndex.loading()}
        groups={assetIndex.groups()}
        items={assetIndex.items()}
        activeKind={activeMention()?.parsed.kind ?? mentionKind()}
        prefixLocked={activeMention()?.parsed.kind !== null}
        onChangeKind={(next) => mentionKind.set(next)}
        onSelect={handleSelectMention}
        onDismiss={() => mentionDismissed.set(true)}
      />
      <Input focusVisibleStyle={inputFocusStyle()}
        ref={setInputRef}
        testID={home() ? "research-composer-input" : child() ? "subagent-input" : "conversation-input"}
        onFocus={() => focused.set(true)} onBlur={() => focused.set(false)}
        value={props.draft}
        multiline={true}
        submitBehavior="submit"
        returnKeyType="send"
        placeholder={
          home() ? homeStr("composer.placeholder") : child() ? ct("conv.subagentPlaceholder") : props.running
            ? ct("conv.inputPlaceholderRunning", { max: MAX_PENDING_QUEUE })
            : ct("conv.inputPlaceholder")
        }
        onChange={(e) => handleDraftInput(e.value)}
        onCompositionChange={(e) => isComposing.set(e.composing)}
        onSubmit={() => {
          if (!isComposing() && !mentionOpen() && effectiveCanSubmit()) props.onSend();
        }}
        style={{
          ...fieldStyle({ multiline: true }),
          minHeight: home() ? 66 : 46, maxHeight: 140,
          borderWidth: 0, paddingHorizontal: 0, paddingVertical: 0,
          backgroundColor: "transparent", fontSize: 14, lineHeight: 21,
        }}
      />

      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 8,
          rowGap: 6,
          columnGap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 }}>
          <If when={!child() && showProjectPicker()}>
            <Select
              testID="composer-project-select"
              label={language() === "zh" ? "选择项目" : "Select project"}
              size="sm"
              fitContent={true}
              maxTriggerWidth={172}
              triggerHeight={30}
              value={effectiveProjectValue()}
              options={projectOptions()}
              onChange={(value) => {
                const chosen = value === DEFAULT_PROJECT_VALUE
                  ? null
                  : (activeProjects().find(p => p.id === value) ?? null);
                props.onSelectProject?.(chosen);
              }}
            />
          </If>
          <If when={Boolean(props.selectedBot && props.onSelectBot)}>
            <BotSelect
              testID={home() ? "composer-bot-select" : "conversation-bot-select"}
              value={props.selectedBot ?? "bee"}
              onChange={value => props.onSelectBot?.(value)}
            />
          </If>
        </View>

        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 6,
            marginLeft: "auto",
            flexShrink: 1,
            minWidth: 0,
          }}
        >
          <If when={home() || Boolean(props.onSelectModel)}>
            <ComposerModelSelect
              home={home()}
              value={effectiveModelId()}
              options={modelOptions()}
              onChange={value => props.onSelectModel?.(value)}
            />
          </If>
          <If when={showThinkingSelect()}>
            <Select
              testID="composer-thinking-select"
              label="思考强度"
              size="sm"
              fitContent={true}
              maxTriggerWidth={language() === "zh" ? 120 : 156}
              triggerHeight={30}
              value={props.thinking ?? "medium"}
              options={thinkingOptions()}
              onChange={value => props.onThinking?.(value)}
            />
          </If>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <If when={Boolean(props.onAddAttachment)}>
              <V2Button variant="secondary" size="sm" iconOnly={true} height={30} testID="composer-attach-btn" accessibilityLabel="添加附件" onPress={() => props.onAddAttachment?.()}>
                ＋
              </V2Button>
            </If>
            <If when={props.running}>
              <V2Button variant="destructive" size="sm" height={30} testID="composer-stop-btn" onPress={props.onAbort}>
                {ct("conv.stop")}
              </V2Button>
            </If>
            <V2Button variant={isQueueFull() ? "secondary" : "primary"} size="sm" height={30} testID={home() ? "composer-submit-btn" : child() ? "subagent-send-btn" : "composer-send-btn"} disabled={!effectiveCanSubmit()} onPress={props.onSend}>
              {home() ? homeStr("composer.submit") : child() ? ct("conv.subagentSend") : props.running ? enqueueLabel() : ct("conv.send")}
            </V2Button>
          </View>
        </View>
      </View>
      </View>
    </View>
  );
}
