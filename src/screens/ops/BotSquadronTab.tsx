import { textStats } from "../../text";
import { actionError } from "../../i18n/feedback";
import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type { BotSquadronMember, ModelInfo } from "../../client";
import { language } from "../../i18n";
import { modelOptions } from "../../client/model-options";
import { InlineBanner, Select, StatusChip, V2Button } from "../../primitives";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { BotActivitySections } from "./BotActivitySections";
import { BotSwitcherBar, botDisplayName, mapBotStatus } from "./BotSwitcherBar";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "./doc-preview";
import { opsT } from "./strings";

export interface BotSquadronTabProps {
  bots: readonly BotSquadronMember[];
  models?: readonly ModelInfo[];
  onSaveModel?: (id: InsectId, model: string | null) => Promise<void>;
  compact?: boolean;
  /** Center stage width in points; switches to top compact switcher below 720. */
  stageWidth?: number;
  onSelectBot?: (botId: InsectId) => void;
  /** Primary CTA: switch active bot AND navigate to its conversation. */
  onChatWithBot?: (botId: InsectId) => void;
  onEditBotDoc?: (bot: BotSquadronMember, kind: "soul" | "memory") => void;
  onSaveBotDoc?: (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ) => Promise<BotSquadronMember | void> | void;
}

const FOLLOW_DEFAULT = "default";
const NARROW_STAGE_BREAKPOINT = 720;

function AssistantModel(props: {
  bot: BotSquadronMember;
  models: readonly ModelInfo[];
  save: BotSquadronTabProps["onSaveModel"];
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
      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{opsT("botModel")}</Text>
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
        <Text testID="bot-model-note" style={{ fontSize: 12, color: palette().inkMuted }}>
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

export function countDocStats(content: string | undefined): { lines: number; chars: number } {
  return textStats(content ?? "", "drop-one");
}

function docFileName(kind: "soul" | "memory"): string {
  return kind === "soul" ? "SOUL.md" : "MEMORY.md";
}

function docSubtitle(kind: "soul" | "memory"): string {
  return kind === "soul" ? opsT("botRoleDoc") : opsT("botMemoryDoc");
}

export function BotSquadronTab(props: BotSquadronTabProps) {
  const selectedBotId = signal<InsectId>("bee");
  const editingKind = signal<"soul" | "memory" | null>(null);
  const docBaseline = signal<string>("");
  const docDraft = signal<string>("");
  const docMode = signal<"edit" | "preview">("edit");
  const savingDoc = signal<boolean>(false);
  const saveNotice = signal<string | null>(null);
  const saveError = signal<string | null>(null);
  const unsavedGuardOpen = signal<boolean>(false);
  const pendingInlineAction = signal<
    | { readonly type: "close" }
    | { readonly type: "bot"; readonly bot: BotSquadronMember }
    | { readonly type: "doc"; readonly bot: BotSquadronMember; readonly kind: "soul" | "memory" }
    | null
  >(null);

  const useNarrowSwitcher = () =>
    props.stageWidth !== undefined && props.stageWidth > 0 && props.stageWidth < NARROW_STAGE_BREAKPOINT;
  const isStacked = () => Boolean(props.compact) || useNarrowSwitcher();

  effect(() => {
    const list = props.bots;
    if (list.length > 0 && !list.some((b) => b.id === selectedBotId())) {
      selectedBotId.set(list[0]!.id);
    }
  });

  const selectedBot = (): BotSquadronMember | undefined =>
    props.bots.find((b) => b.id === selectedBotId()) ?? props.bots[0];

  const isInlineDirty = () => editingKind() !== null && docDraft() !== docBaseline();

  const applySelectRow = (bot: BotSquadronMember) => {
    selectedBotId.set(bot.id);
    editingKind.set(null);
    saveNotice.set(null);
    saveError.set(null);
    unsavedGuardOpen.set(false);
    pendingInlineAction.set(null);
    props.onSelectBot?.(bot.id);
  };

  const applyOpenInlineDoc = (bot: BotSquadronMember, kind: "soul" | "memory") => {
    const content = kind === "soul" ? (bot.soulContent ?? "") : (bot.memoryContent ?? "");
    selectedBotId.set(bot.id);
    editingKind.set(kind);
    docBaseline.set(content);
    docDraft.set(content);
    docMode.set("edit");
    saveNotice.set(null);
    saveError.set(null);
    unsavedGuardOpen.set(false);
    pendingInlineAction.set(null);
  };

  const handleSelectRow = (bot: BotSquadronMember) => {
    if (bot.id !== selectedBotId() && (savingDoc() || isInlineDirty())) {
      pendingInlineAction.set({ type: "bot", bot });
      unsavedGuardOpen.set(true);
      return;
    }
    applySelectRow(bot);
  };

  const handleOpenDoc = (bot: BotSquadronMember, kind: "soul" | "memory") => {
    if (props.onEditBotDoc) {
      saveNotice.set(null);
      saveError.set(null);
      unsavedGuardOpen.set(false);
      props.onEditBotDoc(bot, kind);
      return;
    }
    if ((savingDoc() || isInlineDirty()) && (bot.id !== selectedBotId() || kind !== editingKind())) {
      pendingInlineAction.set({ type: "doc", bot, kind });
      unsavedGuardOpen.set(true);
      return;
    }
    applyOpenInlineDoc(bot, kind);
  };

  const handleCloseInlineDoc = () => {
    if (savingDoc() || isInlineDirty()) {
      pendingInlineAction.set({ type: "close" });
      unsavedGuardOpen.set(true);
      return;
    }
    editingKind.set(null);
    saveNotice.set(null);
    saveError.set(null);
    pendingInlineAction.set(null);
  };

  const handleDiscardInlineGuard = () => {
    if (savingDoc()) return;
    const action = pendingInlineAction();
    unsavedGuardOpen.set(false);
    pendingInlineAction.set(null);
    if (action?.type === "bot") {
      applySelectRow(action.bot);
      return;
    }
    if (action?.type === "doc") {
      applyOpenInlineDoc(action.bot, action.kind);
      return;
    }
    editingKind.set(null);
    saveNotice.set(null);
    saveError.set(null);
  };

  let inlineSaveSeq = 0;

  const handleSaveDoc = () => {
    const bot = selectedBot();
    const kind = editingKind();
    if (!bot || !kind || savingDoc()) return;
    const seq = ++inlineSaveSeq;
    const contentToSave = docDraft();
    const filename = `${docFileName(kind)} · ${docSubtitle(kind)}`;
    savingDoc.set(true);
    saveNotice.set(null);
    saveError.set(null);
    void Promise.resolve(props.onSaveBotDoc?.(bot.id, kind, contentToSave))
      .then((updated) => {
        if (selectedBot()?.id !== bot.id || editingKind() !== kind) return;
        const confirmed =
          updated && typeof updated === "object"
            ? kind === "soul"
              ? (updated.soulContent ?? "")
              : (updated.memoryContent ?? "")
            : contentToSave;
        docBaseline.set(confirmed);
        if (docDraft() === contentToSave) {
          docDraft.set(confirmed);
          unsavedGuardOpen.set(false);
          pendingInlineAction.set(null);
        }
        saveNotice.set(opsT("botDocSaved", { file: filename }));
      })
      .catch((err: unknown) => {
        if (selectedBot()?.id !== bot.id || editingKind() !== kind) return;
        saveError.set(
          actionError(
            err,
            `保存 ${docFileName(kind)} 失败，草稿已保留，请重试。`,
            `Failed to save ${docFileName(kind)}. Your draft is preserved.`,
          ),
        );
      })
      .finally(() => {
        if (seq === inlineSaveSeq) {
          savingDoc.set(false);
        }
      });
  };

  const draftStats = () => countDocStats(docDraft());
  const zh = () => language() === "zh";

  const renderDocLink = (bot: BotSquadronMember, kind: "soul" | "memory") => {
    const content = kind === "soul" ? bot.soulContent : bot.memoryContent;
    const stats = countDocStats(content);
    const active = editingKind() === kind;
    const file = docFileName(kind);
    const sub = docSubtitle(kind);

    return (
      <Button
        testID={kind === "soul" ? "ops-bot-doc-soul" : "ops-bot-doc-memory"}
        accessibilityLabel={`${file} ${sub}`}
        onPress={() => handleOpenDoc(bot, kind)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: active ? palette().ink : palette().border,
          backgroundColor: active ? palette().surfaceSubtle : palette().canvas,
        }}
      >
        <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
          {kind === "soul" ? "≡" : "◇"}
        </Text>
        <Text
          style={{
            fontSize: 12,
            fontWeight: "600",
            fontFamily: "monospace",
            color: palette().info,
            textDecorationLine: "underline",
          }}
        >
          {file}
        </Text>
        <Text style={{ fontSize: 11, color: palette().inkMuted }}>{sub}</Text>
        <Text
          testID={kind === "soul" ? "ops-bot-doc-soul-stats" : "ops-bot-doc-memory-stats"}
          style={{
            fontSize: 11,
            color: palette().inkSubtle,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {opsT("botDocStats", { lines: stats.lines, chars: stats.chars })}
        </Text>
      </Button>
    );
  };

  return (
    <View testID="ops-bots-tab" style={{ gap: 12 }}>
      <If when={props.bots.length === 0}>
        <Text style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 12 }}>
          {opsT("botEmpty")}
        </Text>
      </If>

      <If when={props.bots.length > 0}>
        <View
          style={{
            flexDirection: isStacked() ? "column" : "row",
            alignItems: isStacked() ? "stretch" : "flex-start",
            gap: isStacked() ? 12 : 16,
          }}
        >
          {/* Narrow (< 720px): Single-row Paper Light compact switcher */}
          <If when={useNarrowSwitcher()}>
            <BotSwitcherBar
              bots={props.bots}
              selectedBot={selectedBot()}
              onSelectBot={handleSelectRow}
            />
          </If>

          {/* Wide (>= 720px) or drawer compact list: single-layer hairline list */}
          <If when={!useNarrowSwitcher()}>
            <View
              testID="ops-bot-list"
              style={{
                width: props.compact ? "100%" : 236,
                flexShrink: 0,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                paddingVertical: 4,
              }}
            >
              <Each of={props.bots} key={(b) => b.id}>
                {(bot, idx) => {
                  const colors = () => assistantTheme(bot().id);
                  const status = () => mapBotStatus(bot().status);
                  const isSelected = () => selectedBot()?.id === bot().id;

                  return (
                    <Button
                      testID={`ops-bot-row-${bot().id}`}
                      accessibilityLabel={botDisplayName(bot())}
                      onPress={() => handleSelectRow(bot())}
                      style={{
                        borderTopWidth: idx() === 0 ? 0 : 1,
                        borderTopColor: palette().border,
                        backgroundColor: isSelected() ? palette().surfaceSubtle : "transparent",
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 9, flex: 1, minWidth: 0 }}>
                        <View
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: RADIUS.pill,
                            backgroundColor: colors().fill,
                            borderWidth: 1.5,
                            borderColor: colors().stroke,
                            flexShrink: 0,
                          }}
                        />
                        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: isSelected() ? "600" : "500",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {botDisplayName(bot())}
                          </Text>
                          <Text
                            style={{
                              fontSize: 11,
                              color: palette().inkSubtle,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {bot().role.replaceAll(/\bbots?\b/gi, zh() ? "助手" : "assistant")}
                          </Text>
                        </View>
                      </View>
                      <View
                        testID={`ops-bot-dot-${bot().id}`}
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: RADIUS.pill,
                          backgroundColor: status().dotColor,
                          flexShrink: 0,
                        }}
                      />
                    </Button>
                  );
                }}
              </Each>
            </View>
          </If>

          {/* Right/Main detail surface */}
          <If when={selectedBot() !== undefined}>
            {() => {
              const bot = () => selectedBot()!;
              const colors = () => assistantTheme(bot().id);
              const status = () => mapBotStatus(bot().status);
              const runs = () => bot().recentRuns ?? [];
              const handoffs = () => bot().handoffs ?? [];

              return (
                <View
                  testID={`ops-bot-detail-${bot().id}`}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    gap: 16,
                  }}
                >
                  {/* Summary, Model & SOUL/MEMORY Document Links */}
                  <View
                    style={{
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      padding: 16,
                      gap: 12,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 180 }}>
                        <View
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: RADIUS.pill,
                            backgroundColor: colors().fill,
                            borderWidth: 1.5,
                            borderColor: colors().stroke,
                            flexShrink: 0,
                          }}
                        />
                        <View style={{ gap: 2, flex: 1, minWidth: 0 }}>
                          <Text
                            style={{
                              fontSize: 15,
                              fontWeight: "600",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {botDisplayName(bot())}
                          </Text>
                          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                            {bot().role.replaceAll(/\bbots?\b/gi, zh() ? "助手" : "assistant")}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        <StatusChip tone={status().tone}>{status().label}</StatusChip>
                        <V2Button
                          testID="ops-bot-chat-btn"
                          variant="primary"
                          size="sm"
                          onPress={() => {
                            if (props.onChatWithBot) {
                              props.onChatWithBot(bot().id);
                            } else {
                              props.onSelectBot?.(bot().id);
                            }
                          }}
                        >
                          {opsT("botSwitchAction")}
                        </V2Button>
                      </View>
                    </View>

                    <If when={Boolean(bot().progressText)}>
                      <Text style={{ fontSize: 12.5, lineHeight: 18, color: palette().inkMuted }}>
                        {bot().progressText}
                      </Text>
                    </If>

                    <If when={Boolean(bot().handoffSummary)}>
                      <View
                        style={{
                          borderLeftWidth: 2,
                          borderLeftColor: palette().borderStrong,
                          paddingLeft: 10,
                          paddingVertical: 2,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, lineHeight: 17, color: palette().inkSubtle }}>
                          {bot().handoffSummary ?? ""}
                        </Text>
                      </View>
                    </If>

                    <Each of={props.models ? [bot()] : []} key={(member) => member.id}>
                      {(member) => (
                        <AssistantModel
                          bot={member()}
                          models={props.models ?? []}
                          save={props.onSaveModel}
                        />
                      )}
                    </Each>

                    {/* SOUL.md & MEMORY.md File Hyperlinks */}
                    <View style={{ gap: 7, paddingTop: 10, borderTopWidth: 1, borderTopColor: palette().border }}>
                      <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                        {opsT("botDocsHeading")}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        {renderDocLink(bot(), "soul")}
                        {renderDocLink(bot(), "memory")}
                      </View>
                    </View>

                    {/* Inline Doc Editor Fallback (when no coplanar right inspector is wired) */}
                    <If when={editingKind() !== null}>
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
                              fontSize: 12,
                              fontWeight: "600",
                              fontFamily: "monospace",
                              color: palette().ink,
                            }}
                          >
                            {opsT("botDocEditing", {
                              file: `${docFileName(editingKind()!)} · ${docSubtitle(editingKind()!)}`,
                            })}
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <V2Button
                              testID="ops-bot-doc-mode-edit"
                              variant={docMode() === "edit" ? "primary" : "ghost"}
                              size="xs"
                              onPress={() => docMode.set("edit")}
                            >
                              {zh() ? "编辑" : "Edit"}
                            </V2Button>
                            <V2Button
                              testID="ops-bot-doc-mode-preview"
                              variant={docMode() === "preview" ? "primary" : "ghost"}
                              size="xs"
                              onPress={() => docMode.set("preview")}
                            >
                              {zh() ? "预览" : "Preview"}
                            </V2Button>
                            <V2Button
                              testID="ops-bot-doc-close-btn"
                              variant="ghost"
                              size="xs"
                              onPress={handleCloseInlineDoc}
                            >
                              {opsT("botDocCancel")}
                            </V2Button>
                          </View>
                        </View>

                        <If when={unsavedGuardOpen()}>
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
                                  disabled={savingDoc()}
                                  onPress={handleDiscardInlineGuard}
                                >
                                  {zh() ? "放弃" : "Discard"}
                                </V2Button>
                                <V2Button
                                  testID="ops-bot-doc-guard-cancel"
                                  variant="ghost"
                                  size="xs"
                                  onPress={() => {
                                    unsavedGuardOpen.set(false);
                                    pendingInlineAction.set(null);
                                  }}
                                >
                                  {zh() ? "继续编辑" : "Keep editing"}
                                </V2Button>
                              </View>
                            }
                          />
                        </If>

                        <If when={saveError() !== null}>
                          <InlineBanner testID="ops-bot-doc-error-banner" tone="err">
                            {saveError() ?? ""}
                          </InlineBanner>
                        </If>

                        <If when={docMode() === "edit"}>
                          <Input
                            testID="ops-bot-doc-textarea"
                            multiline={true}
                            value={docDraft()}
                            onChange={(e) => {
                              docDraft.set(e.value);
                              if (saveNotice()) saveNotice.set(null);
                              if (saveError()) saveError.set(null);
                            }}
                            style={{
                              minHeight: 112,
                              padding: 10,
                              borderRadius: RADIUS.control,
                              borderWidth: 1,
                              borderColor: palette().border,
                              backgroundColor: palette().surface,
                              color: palette().ink,
                              fontFamily: "monospace",
                              fontSize: 12,
                            }}
                          />
                        </If>

                        <If when={docMode() === "preview"}>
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
                                docDraft().trim()
                                  ? sanitizeBotDocPreviewMarkdown(docDraft())
                                  : (zh() ? "*（空文档）*" : "*(Empty)*")
                              }
                              onLinkPress={(e) => openSafePreviewLink(e.url)}
                              selectable={true}
                              options={{ math: true, alerts: true, links: true }}
                              styles={{ paragraph: { color: palette().ink, fontSize: 12, lineHeight: 18 } }}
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
                              fontSize: 11,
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
                            busy={savingDoc()}
                            disabled={savingDoc()}
                            onPress={handleSaveDoc}
                          >
                            {savingDoc() ? opsT("botDocSaving") : opsT("botDocSave")}
                          </V2Button>
                        </View>

                        <If when={saveNotice() !== null}>
                          <InlineBanner testID="ops-bot-doc-saved-banner" tone="ok">
                            {saveNotice() ?? ""}
                          </InlineBanner>
                        </If>
                      </View>
                    </If>
                  </View>

                  {/* Recent Runs & Assistant Handoffs */}
                  <BotActivitySections runs={runs()} handoffs={handoffs()} />
                </View>
              );
            }}
          </If>
        </View>
      </If>
    </View>
  );
}
