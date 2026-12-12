import { effect, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { BotRunRecord, BotSquadronMember, ModelInfo } from "../../client";
import { language } from "../../i18n";
import { modelOptions } from "../../client/model-options";
import { InlineBanner, Select, MetaTag, StatusChip, V2Button, type StatusTone } from "../../primitives";
import { assistantName, assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { opsT } from "./strings";

export interface BotSquadronTabProps {
  bots: readonly BotSquadronMember[];
  models?: readonly ModelInfo[];
  onSaveModel?: (id: InsectId, model: string | null) => Promise<void>;
  compact?: boolean;
  onSelectBot?: (botId: InsectId) => void;
  onEditBotDoc?: (bot: BotSquadronMember, kind: "soul" | "memory") => void;
  onSaveBotDoc?: (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ) => Promise<BotSquadronMember | void> | void;
}

const FOLLOW_DEFAULT = "default";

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
  const fallback = () => props.bot.modelFallback ||
    Boolean(props.bot.model && !options().some(o => o.value === props.bot.model));
  const current = () => fallback() ? FOLLOW_DEFAULT : props.bot.model ?? FOLLOW_DEFAULT;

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
        <Select testID="bot-model-select" label={opsT("botModel")} size="sm"
          value={current()} options={options()} disabled={!supported() || saving()}
          searchable={options().length > 10} onChange={value => void select(value)} />
      </View>
      <If when={!supported() || failed() || fallback() || options().length === 1}>
        <Text testID="bot-model-note" style={{ fontSize: 12, color: palette().inkMuted }}>
          {!supported() ? opsT("botModelUnsupported") : failed() ? opsT("botModelError") :
            fallback() ? opsT("botModelFallback") : opsT("botModelEmpty")}
        </Text>
      </If>
    </View>
  );
}

function mapBotStatus(status: BotSquadronMember["status"]): {
  tone: StatusTone;
  label: string;
  dotColor: string;
} {
  switch (status) {
    case "running":
      return { tone: "working", label: opsT("botStatusRunning"), dotColor: palette().info };
    case "completed":
      return { tone: "ok", label: opsT("botStatusCompleted"), dotColor: palette().ok };
    case "blocked":
      return { tone: "warn", label: opsT("botStatusBlocked"), dotColor: palette().warn };
    default:
      return { tone: "idle", label: opsT("botStatusIdle"), dotColor: palette().idle };
  }
}

function mapRunStatusDot(status: BotRunRecord["status"]): string {
  if (status === "running") return palette().info;
  if (status === "blocked") return palette().warn;
  return palette().ok;
}

export function countDocStats(content: string | undefined): { lines: number; chars: number } {
  const text = content ?? "";
  if (text.length === 0) return { lines: 0, chars: 0 };
  const normalized = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = normalized.length === 0 ? 0 : normalized.split("\n").length;
  return { lines, chars: text.length };
}

export function BotSquadronTab(props: BotSquadronTabProps) {
  const selectedBotId = signal<InsectId>("bee");
  const editingKind = signal<"soul" | "memory" | null>(null);
  const docDraft = signal<string>("");
  const savingDoc = signal<boolean>(false);
  const saveNotice = signal<string | null>(null);

  effect(() => {
    const list = props.bots;
    if (list.length > 0 && !list.some((b) => b.id === selectedBotId())) {
      selectedBotId.set(list[0]!.id);
    }
  });

  const selectedBot = (): BotSquadronMember | undefined =>
    props.bots.find((b) => b.id === selectedBotId()) ?? props.bots[0];

  const handleSelectRow = (bot: BotSquadronMember) => {
    selectedBotId.set(bot.id);
    editingKind.set(null);
    saveNotice.set(null);
    props.onSelectBot?.(bot.id);
  };

  const handleOpenDoc = (bot: BotSquadronMember, kind: "soul" | "memory") => {
    saveNotice.set(null);
    if (props.onEditBotDoc) {
      props.onEditBotDoc(bot, kind);
      return;
    }
    const content = kind === "soul" ? (bot.soulContent ?? "") : (bot.memoryContent ?? "");
    editingKind.set(kind);
    docDraft.set(content);
  };

  const handleSaveDoc = () => {
    const bot = selectedBot();
    const kind = editingKind();
    if (!bot || !kind) return;
    const filename = kind === "soul" ? opsT("botRoleDoc") : opsT("botMemoryDoc");
    savingDoc.set(true);
    saveNotice.set(null);
    void Promise.resolve(props.onSaveBotDoc?.(bot.id, kind, docDraft()))
      .then(() => {
        saveNotice.set(opsT("botDocSaved", { file: filename }));
      })
      .finally(() => {
        savingDoc.set(false);
      });
  };

  const botPrimaryName = (bot: BotSquadronMember) =>
    assistantName(language() === "zh" ? bot.nameZh : bot.nameEn, language() === "zh");

  const targetBotName = (botId: InsectId) => {
    const colors = assistantTheme(botId);
    return language() === "zh" ? colors.labelZh : colors.labelEn;
  };

  const draftStats = () => countDocStats(docDraft());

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
            flexDirection: props.compact ? "column" : "row",
            alignItems: "flex-start",
            gap: 14,
          }}
        >
          {/* Left compact 5-insect list */}
          <View
            testID="ops-bot-list"
            style={{
              width: props.compact ? "100%" : 204,
              flexShrink: 0,
              gap: 6,
            }}
          >
            <Each of={props.bots} key={(b) => b.id}>
              {(bot) => {
                const colors = () => assistantTheme(bot().id);
                const status = () => mapBotStatus(bot().status);
                const isSelected = () => selectedBot()?.id === bot().id;

                return (
                  <Button
                    testID={`ops-bot-row-${bot().id}`}
                    accessibilityLabel={botPrimaryName(bot())}
                    onPress={() => handleSelectRow(bot())}
                    style={{
                      borderRadius: RADIUS.overlay,
                      borderWidth: 1,
                      borderColor: isSelected() ? palette().ink : palette().border,
                      backgroundColor: isSelected() ? palette().surfaceSubtle : palette().surface,
                      paddingHorizontal: 11,
                      paddingVertical: 9,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colors().fill,
                          borderWidth: 1.5,
                          borderColor: colors().stroke,
                          flexShrink: 0,
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: isSelected() ? "600" : "500",
                          color: palette().ink,
                          flex: 1,
                        }}
                      >
                        {botPrimaryName(bot())}
                      </Text>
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

          {/* Right/Main detail card */}
          <If when={selectedBot() !== undefined}>
            {() => {
              const bot = () => selectedBot()!;
              const colors = () => assistantTheme(bot().id);
              const status = () => mapBotStatus(bot().status);
              const soulStats = () => countDocStats(bot().soulContent);
              const memoryStats = () => countDocStats(bot().memoryContent);
              const runs = () => bot().recentRuns ?? [];
              const handoffs = () => bot().handoffs ?? [];

              return (
                <View
                  testID={`ops-bot-detail-${bot().id}`}
                  style={{
                    flex: 1,
                    width: props.compact ? "100%" : undefined,
                    gap: 12,
                  }}
                >
                  {/* Summary & Action Header Card */}
                  <View
                    style={{
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      padding: 14,
                      gap: 10,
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
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 9, flex: 1 }}>
                        <View
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: RADIUS.pill,
                            backgroundColor: colors().fill,
                            borderWidth: 1.5,
                            borderColor: colors().stroke,
                          }}
                        />
                        <View style={{ gap: 2, flex: 1 }}>
                          <Text style={{ fontSize: 15, fontWeight: "600", color: palette().ink }}>
                            {botPrimaryName(bot())}
                          </Text>
                          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                            {bot().role.replace(/\bbots?\b/gi, language() === "zh" ? "助手" : "assistant")}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <StatusChip tone={status().tone}>{status().label}</StatusChip>
                        <V2Button
                          testID="ops-bot-chat-btn"
                          variant="secondary"
                          size="sm"
                          onPress={() => props.onSelectBot?.(bot().id)}
                        >
                          {opsT("botSwitchAction")}
                        </V2Button>
                      </View>
                    </View>

                    <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                      {bot().progressText}
                    </Text>

                    <If when={Boolean(bot().handoffSummary)}>
                      <View
                        style={{
                          borderLeftWidth: 2,
                          borderLeftColor: palette().borderStrong,
                          paddingLeft: 10,
                          paddingVertical: 2,
                        }}
                      >
                        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                          {bot().handoffSummary ?? ""}
                        </Text>
                      </View>
                    </If>

                    <Each of={props.models ? [bot()] : []} key={member => member.id}>
                      {member => <AssistantModel bot={member()} models={props.models ?? []} save={props.onSaveModel} />}
                    </Each>

                    {/* SOUL.md & MEMORY.md Hyperlinks */}
                    <View style={{ gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: palette().border }}>
                      <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                        {opsT("botDocsHeading")}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        <Button
                          testID="ops-bot-doc-soul"
                          accessibilityLabel={opsT("botRoleDoc")}
                          onPress={() => handleOpenDoc(bot(), "soul")}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: RADIUS.control,
                            borderWidth: 1,
                            borderColor:
                              editingKind() === "soul" ? palette().ink : palette().border,
                            backgroundColor:
                              editingKind() === "soul"
                                ? palette().surfaceSubtle
                                : palette().canvas,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              fontFamily: "monospace",
                              color: palette().info,
                              textDecorationLine: "underline",
                            }}
                          >
                            {opsT("botRoleDoc")}
                          </Text>
                          <Text
                            testID="ops-bot-doc-soul-stats"
                            style={{
                              fontSize: 11,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {opsT("botDocStats", {
                              lines: soulStats().lines,
                              chars: soulStats().chars,
                            })}
                          </Text>
                        </Button>

                        <Button
                          testID="ops-bot-doc-memory"
                          accessibilityLabel={opsT("botMemoryDoc")}
                          onPress={() => handleOpenDoc(bot(), "memory")}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: RADIUS.control,
                            borderWidth: 1,
                            borderColor:
                              editingKind() === "memory" ? palette().ink : palette().border,
                            backgroundColor:
                              editingKind() === "memory"
                                ? palette().surfaceSubtle
                                : palette().canvas,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              fontFamily: "monospace",
                              color: palette().info,
                              textDecorationLine: "underline",
                            }}
                          >
                            {opsT("botMemoryDoc")}
                          </Text>
                          <Text
                            testID="ops-bot-doc-memory-stats"
                            style={{
                              fontSize: 11,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {opsT("botDocStats", {
                              lines: memoryStats().lines,
                              chars: memoryStats().chars,
                            })}
                          </Text>
                        </Button>
                      </View>
                    </View>

                    {/* Inline Doc Editor Fallback */}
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
                              file: editingKind() === "soul" ? opsT("botRoleDoc") : opsT("botMemoryDoc"),
                            })}
                          </Text>
                          <V2Button
                            testID="ops-bot-doc-close-btn"
                            variant="ghost"
                            size="xs"
                            onPress={() => {
                              editingKind.set(null);
                              saveNotice.set(null);
                            }}
                          >
                            {opsT("botDocCancel")}
                          </V2Button>
                        </View>

                        <Input
                          testID="ops-bot-doc-textarea"
                          multiline={true}
                          value={docDraft()}
                          onChange={(e) => {
                            docDraft.set(e.value);
                            if (saveNotice()) saveNotice.set(null);
                          }}
                          style={{
                            minHeight: 104,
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

                  {/* Recent Runs Card */}
                  <View
                    testID="ops-bot-runs-card"
                    style={{
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      padding: 14,
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                      {opsT("botRunsHeading")}
                    </Text>
                    <If when={runs().length === 0}>
                      <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                        {opsT("botRunsEmpty")}
                      </Text>
                    </If>
                    <Each of={runs()} key={(r) => r.id}>
                      {(run) => (
                        <View
                          testID={`ops-bot-run-${run().id}`}
                          style={{
                            borderRadius: RADIUS.control,
                            borderWidth: 1,
                            borderColor: palette().border,
                            backgroundColor: palette().canvas,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            gap: 4,
                          }}
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                              <View
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: RADIUS.pill,
                                  backgroundColor: mapRunStatusDot(run().status),
                                  flexShrink: 0,
                                }}
                              />
                              <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, flex: 1 }}>
                                {run().taskTitle}
                              </Text>
                            </View>
                            <Text
                              style={{
                                fontSize: 11,
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {`${run().startedAt} · ${run().durationText}`}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                            {run().summary}
                          </Text>
                        </View>
                      )}
                    </Each>
                  </View>

                  {/* Assistant Handoffs Card */}
                  <View
                    testID="ops-bot-handoffs-card"
                    style={{
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      padding: 14,
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                      {opsT("botHandoffsHeading")}
                    </Text>
                    <If when={handoffs().length === 0}>
                      <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                        {opsT("botHandoffsEmpty")}
                      </Text>
                    </If>
                    <Each of={handoffs()} key={(h) => h.id}>
                      {(ho) => {
                        const targetColor = () => assistantTheme(ho().toBotId);
                        return (
                          <View
                            testID={`ops-bot-handoff-${ho().id}`}
                            style={{
                              borderRadius: RADIUS.control,
                              borderWidth: 1,
                              borderColor: palette().border,
                              backgroundColor: palette().canvas,
                              paddingHorizontal: 10,
                              paddingVertical: 8,
                              gap: 4,
                            }}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                                <View
                                  style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: RADIUS.pill,
                                    backgroundColor: targetColor().fill,
                                    borderWidth: 1,
                                    borderColor: targetColor().stroke,
                                  }}
                                />
                                <MetaTag>
                                  {opsT("botHandoffTo", { bot: targetBotName(ho().toBotId) })}
                                </MetaTag>
                                <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, flex: 1 }}>
                                  {ho().title}
                                </Text>
                              </View>
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: palette().inkSubtle,
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                }}
                              >
                                {ho().at}
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                              {ho().summary}
                            </Text>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </View>
              );
            }}
          </If>
        </View>
      </If>
    </View>
  );
}
