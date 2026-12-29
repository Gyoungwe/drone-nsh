import { actionError } from "../i18n/feedback";
import { mapJobState } from "../screens/ops/job-state";
import { batch, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Input, TextView } from "nsh/base";
import { resolveBotMemberInsect } from "./bot-avatar-store";
import type { BotSquadronMember, ComputeJob, SkillCatalogEntry } from "../client";
import { language } from "../i18n";
import { BloubInsectAvatar, fieldStyle, inputFocusStyle, InlineBanner, MetaTag, SlotHeader, StatusChip, V2Button } from "../primitives";
import { countDocStats } from "../screens/ops";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "../screens/ops/doc-preview";
import {
  normalizeSkillRepo,
  resolveSkillRepoUrl,
  sanitizeSkillMarkdown,
} from "../screens/settings/helpers";
import { SkillZhSummaryBanner } from "../screens/settings/SkillTranslateControl";
import { assistantName, assistantTheme, palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../theme";

export interface BotDocEditorSlotProps {
  readonly bot: BotSquadronMember;
  readonly kind: "soul" | "memory";
  readonly requestSeq?: number;
  readonly registerCloseGuard?: (guard: () => boolean) => () => void;
  readonly onSave: (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ) => Promise<BotSquadronMember | void> | void;
  readonly onClose: () => void;
}

type PendingDocGuard =
  | { readonly type: "close" }
  | {
      readonly type: "switch";
      readonly bot: BotSquadronMember;
      readonly kind: "soul" | "memory";
      readonly content: string;
    };

/**
 * Coplanar right-pane Markdown editor & previewer for a squadron insect's `SOUL.md` or `MEMORY.md`.
 */
export function BotDocEditorSlot(props: BotDocEditorSlotProps) {
  const isZh = () => language() === "zh";
  const docContent = (bot: BotSquadronMember, kind: "soul" | "memory") =>
    kind === "soul" ? (bot.soulContent ?? "") : (bot.memoryContent ?? "");

  const activeBot = signal<BotSquadronMember>(props.bot);
  const activeKind = signal<"soul" | "memory">(props.kind);
  const baseline = signal<string>(docContent(props.bot, props.kind));
  const draft = signal<string>(docContent(props.bot, props.kind));
  const mode = signal<"edit" | "preview">("edit");
  const saving = signal<boolean>(false);
  const savedNotice = signal<string | null>(null);
  const saveError = signal<string | null>(null);
  const pendingGuard = signal<PendingDocGuard | null>(null);

  const isDirty = () => draft() !== baseline();

  const applyDocTarget = (bot: BotSquadronMember, kind: "soul" | "memory") => {
    const content = docContent(bot, kind);
    batch(() => {
      activeBot.set(bot);
      activeKind.set(kind);
      baseline.set(content);
      draft.set(content);
      savedNotice.set(null);
      saveError.set(null);
      pendingGuard.set(null);
    });
  };

  let lastPropId = props.bot.id;
  let lastPropKind = props.kind;
  let lastPropSeq = props.requestSeq;
  let lastPropContent = docContent(props.bot, props.kind);
  let propSyncGen = 0;

  effect(() => {
    const nextBot = props.bot;
    const nextKind = props.kind;
    const nextSeq = props.requestSeq;
    const incoming = docContent(nextBot, nextKind);
    const propTargetChanged =
      nextBot.id !== lastPropId || nextKind !== lastPropKind || nextSeq !== lastPropSeq;
    if (!propTargetChanged) {
      const sameActive = untracked(() => nextBot.id === activeBot().id && nextKind === activeKind());
      if (incoming !== lastPropContent && sameActive) {
        lastPropContent = incoming;
        const gen = ++propSyncGen;
        queueMicrotask(() => batch(() => {
          if (gen !== propSyncGen) return;
          activeBot.set(nextBot);
          if (!isDirty()) { baseline.set(incoming); draft.set(incoming); }
        }));
      }
      return;
    }
    lastPropId = nextBot.id;
    lastPropKind = nextKind;
    lastPropSeq = nextSeq;
    lastPropContent = incoming;
    const gen = ++propSyncGen;
    queueMicrotask(() => batch(() => {
      if (gen !== propSyncGen) return;
      if (nextBot.id === activeBot().id && nextKind === activeKind()) {
        activeBot.set(nextBot);
        if (pendingGuard()?.type === "switch") pendingGuard.set(null);
        if (!isDirty()) { baseline.set(incoming); draft.set(incoming); }
        return;
      }
      if (saving() || isDirty()) {
        pendingGuard.set({ type: "switch", bot: nextBot, kind: nextKind, content: incoming });
        return;
      }
      applyDocTarget(nextBot, nextKind);
    }));
  });

  effect(() =>
    props.registerCloseGuard?.(() => {
      if (!saving() && !isDirty()) return true;
      pendingGuard.set({ type: "close" });
      return false;
    }),
  );

  const fileName = () => (activeKind() === "soul" ? "SOUL.md" : "MEMORY.md");
  const subtitleHint = () =>
    activeKind() === "soul"
      ? (isZh() ? "角色说明" : "Role")
      : (isZh() ? "长期记忆" : "Memory");
  const stats = () => countDocStats(draft());
  const accent = () => assistantTheme(activeBot().id);

  let saveSeq = 0;

  const executeSave = async (): Promise<{ ok: boolean; updated?: BotSquadronMember }> => {
    if (saving()) return { ok: false };
    const seq = ++saveSeq;
    const targetBot = activeBot();
    const targetKind = activeKind();
    const contentToSave = draft();
    saving.set(true);
    savedNotice.set(null);
    saveError.set(null);
    try {
      const updated = await Promise.resolve(props.onSave(targetBot.id, targetKind, contentToSave));
      const updatedBot = updated && typeof updated === "object" ? updated : undefined;
      if (activeBot().id !== targetBot.id || activeKind() !== targetKind) {
        return { ok: true, updated: updatedBot };
      }
      const confirmed = updatedBot ? docContent(updatedBot, targetKind) : contentToSave;
      if (updatedBot) {
        activeBot.set(updatedBot);
      }
      baseline.set(confirmed);
      // Only sync draft to confirmed when the user did not keep typing mid-save.
      if (draft() === contentToSave) {
        draft.set(confirmed);
      }
      savedNotice.set(
        isZh()
          ? `已保存 ${fileName()} 并同步编队`
          : `Saved ${fileName()} and synced`,
      );
      return { ok: true, updated: updatedBot };
    } catch (err: unknown) {
      if (activeBot().id === targetBot.id && activeKind() === targetKind) {
        saveError.set(
          actionError(
            err,
            `保存 ${fileName()} 失败，草稿已保留，请检查连接后重试。`,
            `Failed to save ${fileName()}. Your draft is preserved; check the connection and retry.`,
          ),
        );
      }
      return { ok: false };
    } finally {
      if (seq === saveSeq) {
        saving.set(false);
      }
    }
  };

  const handleRequestClose = () => {
    if (saving() || isDirty()) {
      pendingGuard.set({ type: "close" });
      return;
    }
    props.onClose();
  };

  const handleGuardDiscard = () => {
    if (saving()) return;
    const guard = pendingGuard();
    pendingGuard.set(null);
    if (!guard) return;
    if (guard.type === "close") {
      baseline.set(draft());
      props.onClose();
      return;
    }
    applyDocTarget(guard.bot, guard.kind);
  };

  const handleGuardSaveAndContinue = async () => {
    const guard = pendingGuard();
    if (!guard) return;
    const result = await executeSave();
    if (!result.ok) return;
    // If the user dismissed the guard or kept typing new edits mid-save, stay on current doc.
    const latestGuard = pendingGuard();
    if (!latestGuard || isDirty()) return;
    pendingGuard.set(null);
    if (latestGuard.type === "close") {
      props.onClose();
      return;
    }
    const nextBot =
      result.updated && result.updated.id === latestGuard.bot.id
        ? result.updated
        : latestGuard.bot;
    applyDocTarget(nextBot, latestGuard.kind);
  };

  return (
    <View testID="inspector-botdoc-slot" style={{ gap: 10 }}>
      {/* Single clean header row: bot dot + name + filename tag + close */}
      <SlotHeader
        closeID="inspector-botdoc-close"
        onClose={handleRequestClose}
        titleID="inspector-botdoc-title"
        title={assistantName(isZh() ? activeBot().nameZh : activeBot().nameEn, isZh())}
        leading={<BloubInsectAvatar id={activeBot().id} avatar={resolveBotMemberInsect(activeBot().id, activeBot().avatar)} size={22} liveEyes={false} />}
        tag={<MetaTag testID="inspector-botdoc-tag" style={{ flexShrink: 1 }}>{`${fileName()} · ${subtitleHint()}`}</MetaTag>}
      />

      {/* Mode toggle + dirty indicator */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <V2Button
            testID="inspector-botdoc-mode-edit"
            variant={mode() === "edit" ? "primary" : "ghost"}
            size="xs"
            onPress={() => mode.set("edit")}
          >
            {isZh() ? "编辑" : "Edit"}
          </V2Button>
          <V2Button
            testID="inspector-botdoc-mode-preview"
            variant={mode() === "preview" ? "primary" : "ghost"}
            size="xs"
            onPress={() => mode.set("preview")}
          >
            {isZh() ? "预览" : "Preview"}
          </V2Button>
        </View>
        <If when={isDirty()}>
          <View
            testID="inspector-botdoc-dirty"
            style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: RADIUS.pill,
                backgroundColor: palette().warn,
              }}
            />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().warn, fontWeight: "500" }}>
              {isZh() ? "未保存更改" : "Unsaved changes"}
            </Text>
          </View>
        </If>
      </View>

      {/* Unsaved changes guard */}
      <If when={pendingGuard() !== null}>
        <InlineBanner
          testID="inspector-botdoc-unsaved-guard"
          tone="warn"
          title={
            pendingGuard()?.type === "close"
              ? (isZh() ? "关闭前有未保存的更改" : "Unsaved changes before closing")
              : (isZh() ? "切换文档前有未保存的更改" : "Unsaved changes before switching")
          }
          actions={
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <V2Button
                testID="inspector-botdoc-guard-save"
                variant="primary"
                size="xs"
                busy={saving()}
                disabled={saving()}
                onPress={() => void handleGuardSaveAndContinue()}
              >
                {isZh() ? "保存并继续" : "Save & continue"}
              </V2Button>
              <V2Button
                testID="inspector-botdoc-guard-discard"
                variant="secondary"
                size="xs"
                disabled={saving()}
                onPress={handleGuardDiscard}
              >
                {isZh() ? "放弃更改" : "Discard"}
              </V2Button>
              <V2Button
                testID="inspector-botdoc-guard-cancel"
                variant="ghost"
                size="xs"
                disabled={saving()}
                onPress={() => pendingGuard.set(null)}
              >
                {isZh() ? "继续编辑" : "Keep editing"}
              </V2Button>
            </View>
          }
        >
          {isZh()
            ? `当前正在编辑 ${fileName()}，放弃后修改内容将丢失。`
            : `You are editing ${fileName()}. Discarding will lose your edits.`}
        </InlineBanner>
      </If>

      {/* Error banner (never swallows save failures) */}
      <If when={saveError() !== null}>
        <InlineBanner testID="inspector-botdoc-error" tone="err">
          {saveError() ?? ""}
        </InlineBanner>
      </If>

      {/* Edit mode: monospace Markdown editor */}
      <If when={mode() === "edit"}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="inspector-botdoc-input"
          value={draft()}
          multiline={true}
          onChange={(e) => {
            draft.set(e.value);
            if (savedNotice()) savedNotice.set(null);
            if (saveError()) saveError.set(null);
          }}
          style={{
            ...fieldStyle({ multiline: true, tone: "surface" }),
            minHeight: 300,
            paddingHorizontal: SPACE.md,
            paddingVertical: SPACE.sm,
            borderColor: palette().border,
            fontFamily: "monospace",
            fontSize: TYPOGRAPHY.fontSize.xs,
            lineHeight: 18,
          }}
        />
      </If>

      {/* Preview mode: unified Paper Light Markdown typography */}
      <If when={mode() === "preview"}>
        <Scroll
          testID="inspector-botdoc-preview"
          style={{
            minHeight: 300,
            maxHeight: 440,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <TextView
            markdown={
              draft().trim()
                ? sanitizeBotDocPreviewMarkdown(draft())
                : (isZh() ? "*（当前文档为空）*" : "*(Document is empty)*")
            }
            onLinkPress={(e) => openSafePreviewLink(e.url)}
            selectable={true}
            options={{ math: true, alerts: true, links: true }}
            styles={{
              paragraph: { color: palette().ink, fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20 },
            }}
          />
        </Scroll>
      </If>

      {/* Footer: live lines/chars + Save button */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingTop: 2,
        }}
      >
        <Text
          testID="inspector-botdoc-stats"
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            color: palette().inkSubtle,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {isZh()
            ? `${stats().lines} 行 · ${stats().chars} 字`
            : `${stats().lines} lines · ${stats().chars} chars`}
        </Text>
        <V2Button
          testID="inspector-botdoc-save-btn"
          variant="primary"
          size="xs"
          busy={saving()}
          disabled={saving()}
          onPress={() => void executeSave()}
        >
          {saving() ? (isZh() ? "保存中…" : "Saving…") : (isZh() ? "保存" : "Save")}
        </V2Button>
      </View>

      <If when={Boolean(savedNotice())}>
        <InlineBanner testID="inspector-botdoc-saved" tone="ok">
          {savedNotice() ?? ""}
        </InlineBanner>
      </If>
    </View>
  );
}

export interface JobLogPreviewSlotProps {
  readonly result?: boolean;
  readonly job: ComputeJob;
  readonly logText: string;
  readonly onClose: () => void;
}

/**
 * Coplanar right-pane monospace HPC job log inspector.
 */
export function JobLogPreviewSlot(props: JobLogPreviewSlotProps) {
  const isZh = () => language() === "zh";

  return (
    <View testID="inspector-joblog-slot" style={{ gap: 10 }}>
      <SlotHeader closeID="inspector-joblog-close" onClose={props.onClose}
        title={props.job.name}
        leading={<StatusChip tone={mapJobState(props.job.state).tone}>{mapJobState(props.job.state).label}</StatusChip>} />

      <View style={{ gap: SPACE.xs }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
          {props.result ? (isZh() ? "结果文件" : "Result file") : isZh() ? "执行命令" : "Command"}
        </Text>
        <View
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.smOptical,
          }}
        >
          <Text
            testID="inspector-joblog-command"
            style={{
              fontFamily: "monospace",
              fontSize: TYPOGRAPHY.fontSize.dense,
              lineHeight: 16,
              color: palette().ink,
            }}
          >
            {props.job.command ?? props.job.name}
          </Text>
        </View>
      </View>

      <View style={{ gap: SPACE.xs }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
          {props.result ? (isZh() ? "文本预览 · 末尾 32 KiB" : "Text preview · last 32 KiB") : isZh() ? "输出日志" : "Log Output"}
        </Text>
        <Scroll
          style={{
            maxHeight: 360,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
            padding: SPACE.sm,
          }}
        >
          <Text
            testID="inspector-joblog-text"
            style={{
              fontFamily: "monospace",
              fontSize: TYPOGRAPHY.fontSize.dense,
              lineHeight: 16,
              color: palette().ink,
            }}
          >
            {props.logText || (isZh() ? "(暂无日志输出)" : "(No log output yet)")}
          </Text>
        </Scroll>
      </View>
    </View>
  );
}

export interface SkillPreviewSlotProps {
  readonly skill: SkillCatalogEntry;
  readonly onClose: () => void;
}

/**
 * Coplanar right-pane Skill Chinese/English overview & Markdown guide preview.
 */
export function SkillPreviewSlot(props: SkillPreviewSlotProps) {
  const isZh = () => language() === "zh";
  const repoLabel = () => normalizeSkillRepo(props.skill.repo);
  const repoHref = () => resolveSkillRepoUrl(props.skill.repo);
  const safeMarkdown = () => sanitizeSkillMarkdown(props.skill.detailMarkdown);

  return (
    <View testID="inspector-skill-slot" style={{ gap: 10 }}>
      <SlotHeader
        closeID="inspector-skill-close"
        onClose={props.onClose}
        titleID="inspector-skill-name"
        title={props.skill.name}
        tag={
          <If when={Boolean(props.skill.version)}>
            <MetaTag>{"v" + props.skill.version.slice(0, 10)}</MetaTag>
          </If>
        }
      />

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <MetaTag>{repoLabel()}</MetaTag>
        <If when={Boolean(repoHref())}>
          <V2Button
            testID="inspector-skill-repo-btn"
            variant="ghost"
            size="xs"
            onPress={() => {
              const url = repoHref();
              if (url) openSafePreviewLink(url);
            }}
          >
            {isZh() ? "转到仓库 ↗" : "Open Repo ↗"}
          </V2Button>
        </If>
      </View>

      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 10,
          gap: 4,
        }}
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
          {isZh() ? "功能简介" : "Overview"}
        </Text>
        <SkillZhSummaryBanner skill={props.skill} testID="inspector-skill-summary" />
      </View>

      <If when={Boolean(safeMarkdown()) && safeMarkdown() !== (isZh() ? props.skill.summaryZh : props.skill.summaryEn)}>
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: SPACE.mdOptical,
            gap: SPACE.smOptical,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
            {isZh() ? "技能文档 (SKILL.md)" : "Documentation (SKILL.md)"}
          </Text>
          <Scroll
            style={{
              maxHeight: 520,
              borderRadius: RADIUS.control,
              backgroundColor: palette().canvas,
              padding: SPACE.mdOptical,
            }}
          >
            <View testID="inspector-skill-detail">
              <TextView
                markdown={safeMarkdown()}
                onLinkPress={(e) => openSafePreviewLink(e.url)}
                selectable={true}
                options={{ math: true, alerts: true, links: true }}
                styles={{
                  heading1: { fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", lineHeight: 22, color: palette().ink },
                  heading2: { fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", lineHeight: 19, color: palette().ink },
                  heading3: { fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", lineHeight: 18, color: palette().ink },
                  paragraph: { color: palette().ink, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18 },
                }}
              />
            </View>
          </Scroll>
        </View>
      </If>
    </View>
  );
}
