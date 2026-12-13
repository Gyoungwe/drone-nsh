import { opsT } from "../screens/ops/strings";
import { effect, Scroll, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import type { BotSquadronMember, ComputeJob, SkillCatalogEntry } from "../client";
import { language } from "../i18n";
import { MetaTag, StatusChip, V2Button, type StatusTone } from "../primitives";
import { countDocStats } from "../screens/ops";
import { assistantName, assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../theme";

export interface BotDocEditorSlotProps {
  readonly bot: BotSquadronMember;
  readonly kind: "soul" | "memory";
  readonly onSave: (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ) => Promise<void> | void;
  readonly onClose: () => void;
}

/**
 * Coplanar right-pane Markdown editor for a squadron insect's `SOUL.md` or `MEMORY.md`.
 */
export function BotDocEditorSlot(props: BotDocEditorSlotProps) {
  const isZh = () => language() === "zh";
  const initialContent = () =>
    props.kind === "soul" ? (props.bot.soulContent ?? "") : (props.bot.memoryContent ?? "");

  const draft = signal<string>(initialContent());
  const saving = signal<boolean>(false);
  const savedNotice = signal<string | null>(null);

  effect(() => {
    void props.bot.id;
    void props.kind;
    draft.set(initialContent());
    savedNotice.set(null);
  });

  const fileName = () => (props.kind === "soul" ? opsT("botRoleDoc") : opsT("botMemoryDoc"));
  const stats = () => countDocStats(draft());
  const accent = () => assistantTheme(props.bot.id);

  const handleSave = () => {
    if (saving()) return;
    saving.set(true);
    savedNotice.set(null);
    void Promise.resolve(props.onSave(props.bot.id, props.kind, draft()))
      .then(() => {
        savedNotice.set(isZh() ? "已保存并同步编队" : "Saved and synced");
      })
      .catch(() => {})
      .finally(() => {
        saving.set(false);
      });
  };

  return (
    <View testID="inspector-botdoc-slot" style={{ gap: 10 }}>
      {/* Header row: insect dot + name + file tag + close */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: accent().stroke,
            }}
          />
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: palette().ink,
              flexShrink: 1,
              numberOfLines: 1,
            }}
          >
            {assistantName(isZh() ? props.bot.nameZh : props.bot.nameEn, isZh())}
          </Text>
          <MetaTag>{fileName()}</MetaTag>
        </View>
        <V2Button
          testID="inspector-botdoc-close"
          variant="ghost"
          size="xs"
          onPress={props.onClose}
        >
          {isZh() ? "关闭" : "Close"}
        </V2Button>
      </View>

      {/* Multiline Markdown editor */}
      <Input
        testID="inspector-botdoc-input"
        value={draft()}
        multiline={true}
        onChange={(e) => {
          draft.set(e.value);
          savedNotice.set(null);
        }}
        style={{
          minHeight: 280,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().canvas,
          fontFamily: "monospace",
          fontSize: 11,
          lineHeight: 17,
          color: palette().ink,
        }}
      />

      {/* Footer: live lines/chars + Save button */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text
          testID="inspector-botdoc-stats"
          style={{
            fontSize: 11,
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
          disabled={saving()}
          onPress={handleSave}
        >
          {saving() ? (isZh() ? "保存中…" : "Saving…") : (isZh() ? "保存" : "Save")}
        </V2Button>
      </View>

      <If when={Boolean(savedNotice())}>
        <Text
          testID="inspector-botdoc-saved"
          style={{ fontSize: 11, color: palette().ok, fontWeight: "500" }}
        >
          {savedNotice() ?? ""}
        </Text>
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

function mapJobTone(state: ComputeJob["state"]): StatusTone {
  if (state === "running") return "working";
  if (state === "succeeded") return "ok";
  if (state === "failed" || state === "cancelled") return "err";
  return "idle";
}

function mapJobStateLabel(state: ComputeJob["state"], zh: boolean): string {
  switch (state) {
    case "running":
      return zh ? "运行中" : "Running";
    case "succeeded":
      return zh ? "已完成" : "Succeeded";
    case "failed":
      return zh ? "失败" : "Failed";
    case "cancelled":
      return zh ? "已取消" : "Cancelled";
    default:
      return zh ? "排队中" : "Queued";
  }
}

/**
 * Coplanar right-pane monospace HPC job log inspector.
 */
export function JobLogPreviewSlot(props: JobLogPreviewSlotProps) {
  const isZh = () => language() === "zh";

  return (
    <View testID="inspector-joblog-slot" style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
          <StatusChip tone={mapJobTone(props.job.state)}>
            {mapJobStateLabel(props.job.state, isZh())}
          </StatusChip>
          <Text
            style={{
              flex: 1,
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.job.name}
          </Text>
        </View>
        <V2Button
          testID="inspector-joblog-close"
          variant="ghost"
          size="xs"
          onPress={props.onClose}
        >
          {isZh() ? "关闭" : "Close"}
        </V2Button>
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 10, fontWeight: "600", color: palette().inkSubtle }}>
          {props.result ? (isZh() ? "结果文件" : "Result file") : isZh() ? "执行命令" : "Command"}
        </Text>
        <View
          style={{
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
            paddingHorizontal: 8,
            paddingVertical: 6,
          }}
        >
          <Text
            testID="inspector-joblog-command"
            style={{
              fontFamily: "monospace",
              fontSize: 11,
              lineHeight: 16,
              color: palette().ink,
            }}
          >
            {props.job.command ?? props.job.name}
          </Text>
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 10, fontWeight: "600", color: palette().inkSubtle }}>
          {props.result ? (isZh() ? "文本预览 · 末尾 32 KiB" : "Text preview · last 32 KiB") : isZh() ? "输出日志" : "Log Output"}
        </Text>
        <Scroll
          style={{
            maxHeight: 360,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
            padding: 8,
          }}
        >
          <Text
            testID="inspector-joblog-text"
            style={{
              fontFamily: "monospace",
              fontSize: 11,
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

  return (
    <View testID="inspector-skill-slot" style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
          <Text
            testID="inspector-skill-name"
            style={{
              flexShrink: 1,
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.skill.name}
          </Text>
          <If when={Boolean(props.skill.version)}><MetaTag>{`v${props.skill.version.slice(0,10)}`}</MetaTag></If>
        </View>
        <V2Button
          testID="inspector-skill-close"
          variant="ghost"
          size="xs"
          onPress={props.onClose}
        >
          {isZh() ? "关闭" : "Close"}
        </V2Button>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <MetaTag>{props.skill.repo}</MetaTag>
      </View>

      <View
        style={{
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().canvas,
          padding: 10,
          gap: 4,
        }}
      >
        <Text style={{ fontSize: 10, fontWeight: "600", color: palette().inkSubtle }}>
          {isZh() ? "功能简介" : "Overview"}
        </Text>
        <Text
          testID="inspector-skill-summary"
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            lineHeight: 18,
            color: palette().ink,
          }}
        >
          {isZh() ? props.skill.summaryZh : props.skill.summaryEn}
        </Text>
      </View>

      <If when={Boolean(props.skill.detailMarkdown) && props.skill.detailMarkdown !== (isZh() ? props.skill.summaryZh : props.skill.summaryEn)}>
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 10, fontWeight: "600", color: palette().inkSubtle }}>
            {isZh() ? "技能详情" : "Documentation"}
          </Text>
          <Scroll
            style={{
              maxHeight: 360,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().canvas,
              padding: 10,
            }}
          >
            <View testID="inspector-skill-detail">
              <TextView
                markdown={props.skill.detailMarkdown}
                selectable={true}
                options={{ math: true, alerts: true, links: true }}
                styles={{ paragraph: { color: palette().ink, fontSize: 12, lineHeight: 18 } }}
              />
            </View>
          </Scroll>
        </View>
      </If>
    </View>
  );
}
