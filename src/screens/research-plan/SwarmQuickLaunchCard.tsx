import { signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE } from "../../theme";
import { buildSwarmPrompt, SWARM_TEMPLATES, type SwarmTemplateSpec } from "./swarm-strings";

export interface SwarmQuickLaunchCardProps {
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly emptyProjectLabel?: string;
  readonly compact?: boolean;
  readonly testID?: string;
}

/**
 * Guided Swarm launchpad card for empty research-plan state or on-demand
 * expansion from `SwarmOverviewBanner`: explains `/swarm <goal>`, provides a
 * goal input + launch button, and 3 curated bilingual research Swarm templates.
 */
export function SwarmQuickLaunchCard(props: SwarmQuickLaunchCardProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const goal = signal("");

  const triggerLaunch = (rawGoal: string, clearCustomGoal: boolean) => {
    if (!props.onLaunchSwarm) return;
    const prompt = buildSwarmPrompt(rawGoal);
    props.onLaunchSwarm(prompt);
    if (clearCustomGoal) goal.set("");
  };

  const launchTemplate = (tpl: SwarmTemplateSpec) => {
    const text = isZh() ? tpl.promptZh : tpl.promptEn;
    triggerLaunch(text, false);
  };

  return (
    <View
      testID={props.testID ?? "swarm-quick-launch-card"}
      style={{
        backgroundColor: p().surfaceSubtle,
        borderWidth: 1,
        borderColor: p().border,
        borderRadius: RADIUS.panel,
        padding: props.compact ? SPACE.md : SPACE.lg,
        gap: SPACE.md,
      }}
    >
      {/* Header & concise explanation */}
      <View style={{ gap: SPACE.xs }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <View
            style={{
              width: 26,
              height: 26,
              borderRadius: RADIUS.tag,
              backgroundColor: p().canvas,
              borderWidth: 1,
              borderColor: p().border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <UiIcon name="layers" size={14} color={p().primary} strokeWidth={1.8} />
          </View>
          <Text style={{ fontSize: 15, fontWeight: "600", color: p().ink }}>
            {isZh() ? "启动多 Bot 科研 Swarm 协作" : "Launch Multi-Bot Research Swarm"}
          </Text>
        </View>
        <If when={Boolean(props.emptyProjectLabel)}>
          <Text testID="swarm-empty-project-label" style={{ fontSize: 12, fontWeight: "600", color: p().inkMuted }}>
            {props.emptyProjectLabel ?? ""}
          </Text>
        </If>
        <Text style={{ fontSize: 12, color: p().inkMuted, lineHeight: 18 }}>
          {isZh()
            ? "使用 /swarm <研究目标> 自动为本次任务动态组建专属一次性协作角色，在实时看板同步派工、进度与交接全过程，并在关键参数冻结时发起人工确认与独立盲审。"
            : "Use /swarm <research goal> to dynamically spawn temporary task-specific roles, follow live briefs and handoffs on the board, confirm frozen parameter cards, and run independent blind review."}
        </Text>
      </View>

      {/* Goal input + primary launch button */}
      <View style={{ gap: 8 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="swarm-launch-goal-input"
          multiline={true}
          value={goal()}
          onChange={(e) => goal.set(e.value)}
          placeholder={
            isZh()
              ? "输入研究目标，例如：复现 PBMC scRNA-seq 文献流程并核查线粒体阈值…"
              : "Describe your research goal, e.g. reproduce PBMC scRNA-seq pipeline and verify QC thresholds…"
          }
          style={{
            ...fieldStyle({ multiline: true }),
            minHeight: props.compact ? 48 : 64,
            fontSize: 13,
            color: p().ink,
            paddingHorizontal: 10,
            paddingVertical: 8,
          }}
        />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <Text style={{ fontSize: 11, color: p().inkSubtle }}>
            {isZh()
              ? "提示：留空点击将打开对话工作区并预填 /swarm"
              : "Tip: launch empty to open the workspace prefilled with /swarm"}
          </Text>
          <V2Button
            testID="swarm-launch-submit-btn"
            variant="primary"
            size="sm"
            disabled={!props.onLaunchSwarm}
            onPress={() => triggerLaunch(goal(), true)}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
              <UiIcon name="bot" size={13} color={p().primaryForeground} strokeWidth={1.8} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: p().primaryForeground }}>
                {isZh() ? "以 /swarm 启动协作" : "Launch with /swarm"}
              </Text>
            </View>
          </V2Button>
        </View>
      </View>

      {/* 3 curated scientific Swarm template chips */}
      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>
          {isZh() ? "高频科研 Swarm 模板（点击一键发起）" : "Curated Research Swarm Templates (1-click launch)"}
        </Text>
        <View
          testID="swarm-template-list"
          style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
        >
          <Each of={SWARM_TEMPLATES} key={(tpl) => tpl.id}>
            {(tpl) => (
              <Button
                testID={`swarm-template-${tpl().id}`}
                disabled={!props.onLaunchSwarm}
                onPress={() => launchTemplate(tpl())}
                style={{
                  flexGrow: 1,
                  flexBasis: 196,
                  paddingHorizontal: SPACE.md,
                  paddingVertical: SPACE.sm,
                  borderRadius: RADIUS.control,
                  backgroundColor: p().canvas,
                  borderWidth: 1,
                  borderColor: p().border,
                  gap: SPACE.xs,
                  alignItems: "flex-start",
                }}
                hoverStyle={{ backgroundColor: p().surfaceHover }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink }}>
                  {isZh() ? tpl().titleZh : tpl().titleEn}
                </Text>
                <Text style={{ fontSize: 11, color: p().inkMuted, lineHeight: 15 }}>
                  {isZh() ? tpl().descZh : tpl().descEn}
                </Text>
              </Button>
            )}
          </Each>
        </View>
      </View>
    </View>
  );
}
