import { actionError } from "../../i18n/feedback";
import { effect, signal, Text, View } from "nsh";
import { resolveBotMemberInsect } from "../../app/bot-avatar-store";
import type { CanonicalInsectId } from "../../assets/insects/registry";
import type { BotSquadronMember, ModelInfo } from "../../client";
import { language } from "../../i18n";
import { BloubInsectAvatar, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";
import { BotActivitySections } from "./BotActivitySections";
import { BotAvatarPickerRow } from "./BotAvatarPickerRow";
import { BotListRail } from "./BotListRail";
import {
  AssistantModel,
  BotDocLinkButton,
  BotInlineDocEditor,
  countDocStats,
  docFileName,
  docSubtitle,
} from "./BotSquadronParts";
import { BotSwitcherBar, botDisplayName, mapBotStatus, resolveBotDisplayStatus } from "./BotSwitcherBar";
import { opsT } from "./strings";

export { countDocStats };

export interface BotSquadronTabProps {
  bots: readonly BotSquadronMember[];
  active?: boolean;
  hasPendingApprovals?: boolean;
  models?: readonly ModelInfo[];
  onSaveModel?: (id: InsectId, model: string | null) => Promise<void>;
  onSaveBotAvatar?: (id: InsectId, avatar: CanonicalInsectId | null) => Promise<void> | void;
  onOpenAppearanceSettings?: () => void;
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

const NARROW_STAGE_BREAKPOINT = 720;

function normalizeQuoteText(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Hide the secondary handoff quote box when it duplicates `progressText` on the main bot card. */
export function shouldShowBotHandoffQuote(
  progressText: string | undefined,
  handoffSummary: string | undefined,
): boolean {
  const summary = normalizeQuoteText(handoffSummary);
  if (!summary) return false;
  const progress = normalizeQuoteText(progressText);
  if (!progress) return true;
  if (progress === summary || progress.includes(summary)) return false;
  if (summary.includes(progress) && summary.length - progress.length <= 12) return false;
  return true;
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

  const zh = () => language() === "zh";

  return (
    <View testID="ops-bots-tab" style={{ gap: 12 }}>
      <If when={props.bots.length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingVertical: SPACE.md }}>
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
          <If when={useNarrowSwitcher()}>
            <BotSwitcherBar
              bots={props.bots}
              selectedBot={selectedBot()}
              hasPendingApprovals={props.hasPendingApprovals}
              onSelectBot={handleSelectRow}
            />
          </If>

          <If when={!useNarrowSwitcher()}>
            <BotListRail
              bots={props.bots}
              selectedBotId={selectedBot()?.id}
              hasPendingApprovals={props.hasPendingApprovals}
              compact={props.compact}
              onSelectBot={handleSelectRow}
            />
          </If>

          <If when={selectedBot() !== undefined}>
            {() => {
              const bot = () => selectedBot()!;
              const status = () => mapBotStatus(resolveBotDisplayStatus(bot(), { hasPendingApprovals: props.hasPendingApprovals }));
              const runs = () => bot().recentRuns ?? [];
              const handoffs = () => bot().handoffs ?? [];

              return (
                <View testID={`ops-bot-detail-${bot().id}`} style={{ flex: 1, minWidth: 0, gap: 16 }}>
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
                        <BloubInsectAvatar id={bot().id} avatar={resolveBotMemberInsect(bot().id, bot().avatar)} size={44} liveEyes={props.active !== false} activityKind={bot().status === "running" ? "subagent" : undefined} accessibilityLabel={botDisplayName(bot())} />
                        <View style={{ gap: 2, flex: 1, minWidth: 0 }}>
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.lg,
                              lineHeight: 22,
                              fontWeight: "600",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {botDisplayName(bot())}
                          </Text>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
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
                            if (props.onChatWithBot) props.onChatWithBot(bot().id);
                            else props.onSelectBot?.(bot().id);
                          }}
                        >
                          {opsT("botSwitchAction")}
                        </V2Button>
                      </View>
                    </View>

                    <If when={Boolean(bot().progressText)}>
                      <Text testID="ops-bot-progress-text" style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 18, color: palette().inkMuted }}>
                        {bot().progressText}
                      </Text>
                    </If>

                    <If when={shouldShowBotHandoffQuote(bot().progressText, bot().handoffSummary)}>
                      <View testID="ops-bot-handoff-quote" style={{ borderLeftWidth: 2, borderLeftColor: palette().borderStrong, paddingLeft: SPACE.mdOptical, paddingVertical: SPACE.xxs }}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkSubtle }}>
                          {bot().handoffSummary ?? ""}
                        </Text>
                      </View>
                    </If>

                    <Each of={props.models ? [bot()] : []} key={(member) => member.id}>
                      {(member) => (
                        <AssistantModel bot={member()} models={props.models ?? []} save={props.onSaveModel} />
                      )}
                    </Each>
                    <BotAvatarPickerRow bot={bot()} onSaveAvatar={props.onSaveBotAvatar} onOpenAppearanceSettings={props.onOpenAppearanceSettings} />

                    <View style={{ gap: SPACE.sm, paddingTop: SPACE.mdOptical, borderTopWidth: 1, borderTopColor: palette().border }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
                        {opsT("botDocsHeading")}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        <BotDocLinkButton bot={bot()} kind="soul" active={editingKind() === "soul"} onPress={() => handleOpenDoc(bot(), "soul")} />
                        <BotDocLinkButton bot={bot()} kind="memory" active={editingKind() === "memory"} onPress={() => handleOpenDoc(bot(), "memory")} />
                      </View>
                    </View>

                    <If when={editingKind() !== null}>
                      <BotInlineDocEditor
                        kind={editingKind()!}
                        draft={docDraft()}
                        mode={docMode()}
                        saving={savingDoc()}
                        notice={saveNotice()}
                        error={saveError()}
                        unsavedGuardOpen={unsavedGuardOpen()}
                        onModeChange={(m) => docMode.set(m)}
                        onDraftChange={(val) => {
                          docDraft.set(val);
                          if (saveNotice()) saveNotice.set(null);
                          if (saveError()) saveError.set(null);
                        }}
                        onClose={handleCloseInlineDoc}
                        onSave={handleSaveDoc}
                        onDiscardGuard={handleDiscardInlineGuard}
                        onKeepEditing={() => {
                          unsavedGuardOpen.set(false);
                          pendingInlineAction.set(null);
                        }}
                      />
                    </If>
                  </View>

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
