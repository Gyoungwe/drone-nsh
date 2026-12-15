import { effect, signal, Text, View } from "nsh";
import type { DroneClient, SkillCatalogEntry } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";

export interface SkillTranslateNotice {
  readonly tone: "ok" | "warn" | "err";
  readonly text: string;
}

export interface SkillTranslateControlProps {
  readonly client: DroneClient;
  readonly skills: readonly SkillCatalogEntry[];
  readonly onMergeUpdatedSkills: (updated: readonly SkillCatalogEntry[]) => void;
  readonly onNotice: (notice: SkillTranslateNotice | null) => void;
}

export function SkillTranslateControl(props: SkillTranslateControlProps) {
  const isZh = () => language() === "zh";
  const translating = signal(false);
  const stopping = signal(false);
  const translateTotal = signal(0);
  const translatedDone = signal(0);
  let cancelled = false;
  let disposed = false;
  let inFlight = false;

  effect(() => () => {
    disposed = true;
    cancelled = true;
  });

  const untranslatedCount = () =>
    props.skills.filter((s) => s.summarySource === "original").length;

  const showControl = () =>
    Boolean(props.client.settings.translateSkills) &&
    isZh() &&
    (untranslatedCount() > 0 || translating());

  const handleStartTranslate = async () => {
    if (inFlight || translating() || !props.client.settings.translateSkills) return;
    const initialPending = untranslatedCount();
    if (initialPending <= 0) return;

    inFlight = true;
    cancelled = false;
    stopping.set(false);
    translating.set(true);
    translateTotal.set(initialPending);
    translatedDone.set(0);
    props.onNotice(null);

    let doneCount = 0;
    let hadError = false;
    let completedAll = false;
    let prevRemaining = Number.POSITIVE_INFINITY;
    const maxBatches = Math.min(200, Math.max(20, initialPending + 5));
    try {
      for (let batchIndex = 0; batchIndex < maxBatches && !cancelled && !disposed; batchIndex += 1) {
        const res = await props.client.settings.translateSkills({ batchSize: 16 });
        if (disposed) break;

        if (batchIndex === 0 && res.totalPendingBefore > 0) {
          translateTotal.set(Math.max(initialPending, res.totalPendingBefore));
        }

        if (res.updatedSkills.length > 0) {
          props.onMergeUpdatedSkills(res.updatedSkills);
          doneCount += res.translatedCount > 0 ? res.translatedCount : res.updatedSkills.length;
          translatedDone.set(doneCount);
          if (doneCount > translateTotal()) {
            translateTotal.set(doneCount);
          }
        }

        if (res.error) {
          hadError = true;
          props.onNotice({ tone: "warn", text: res.error });
          break;
        }

        const madeProgress =
          res.updatedSkills.length > 0 &&
          res.translatedCount > 0 &&
          res.remainingCount < prevRemaining;
        prevRemaining = res.remainingCount;

        if (res.remainingCount <= 0 || !madeProgress) {
          completedAll = res.remainingCount <= 0;
          if (doneCount > 0) {
            props.onNotice({
              tone: "ok",
              text: `已完成 ${doneCount} 条技能中文简介翻译并缓存`,
            });
          }
          break;
        }
      }
    } catch (err) {
      hadError = true;
      if (!disposed) {
        props.onNotice({
          tone: "err",
          text: extractErrorMessage(err, "翻译技能简介失败", "Failed to translate skill summaries"),
        });
      }
    } finally {
      inFlight = false;
      if (!disposed) {
        if (cancelled && !completedAll && !hadError && doneCount > 0) {
          props.onNotice({
            tone: "ok",
            text: `已停止翻译，已完成并缓存 ${doneCount} 条技能中文简介`,
          });
        }
        translating.set(false);
        stopping.set(false);
      }
    }
  };

  const handleStopTranslate = () => {
    cancelled = true;
    stopping.set(true);
  };

  return (
    <If when={showControl()}>
      <If when={!translating()}>
        <V2Button
          testID="skills-translate-btn"
          variant="secondary"
          size="xs"
          onPress={() => void handleStartTranslate()}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <UiIcon name="sparkles" size={14} color={palette().inkMuted} />
            <Text style={{ fontSize: 12, color: palette().ink }}>
              {`翻译简介 (${untranslatedCount()})`}
            </Text>
          </View>
        </V2Button>
      </If>
      <If when={translating()}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <V2Button
            testID="skills-translate-progress"
            variant="secondary"
            size="xs"
            busy={true}
            disabled={true}
            onPress={() => {}}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <UiIcon name="sparkles" size={14} color={palette().inkMuted} />
              <Text style={{ fontSize: 12, color: palette().ink }}>
                {`翻译中 ${translatedDone()}/${translateTotal()}…`}
              </Text>
            </View>
          </V2Button>
          <V2Button
            testID="skills-translate-stop-btn"
            variant="ghost"
            size="xs"
            disabled={stopping()}
            onPress={handleStopTranslate}
          >
            {stopping() ? "停止中…" : "停止"}
          </V2Button>
        </View>
      </If>
    </If>
  );
}

export interface SkillZhSummaryBannerProps {
  readonly skill: SkillCatalogEntry;
  readonly testID?: string;
}

export function SkillZhSummaryBanner(props: SkillZhSummaryBannerProps) {
  const isZh = () => language() === "zh";
  const showGeneratedZh = () =>
    isZh() && props.skill.summarySource === "generated" && Boolean(props.skill.summaryZh);

  return (
    <If
      when={showGeneratedZh()}
      else={
        <Text
          testID={props.testID}
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            lineHeight: 18,
            color: palette().ink,
          }}
        >
          {isZh() ? props.skill.summaryZh : props.skill.summaryEn}
        </Text>
      }
    >
      <View
        testID="skill-preview-zh-summary-banner"
        style={{
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          paddingHorizontal: 10,
          paddingVertical: 8,
          gap: 4,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <UiIcon name="sparkles" size={12} color={palette().inkMuted} />
          <Text style={{ fontSize: 10, fontWeight: "600", color: palette().inkSubtle }}>
            中文简介摘要
          </Text>
        </View>
        <Text
          testID={props.testID}
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            lineHeight: 18,
            color: palette().ink,
          }}
        >
          {props.skill.summaryZh}
        </Text>
      </View>
    </If>
  );
}
