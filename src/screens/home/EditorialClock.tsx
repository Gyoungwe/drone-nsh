import { effect, signal, Text, View } from "nsh";
import { language } from "../../i18n";
import { pad2 } from "../../lib/format";
import { isSurfaceActive, isWindowActive, motionAllowed } from "../../motion";
import { BloubInsectAvatar } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";
import { homeStr, type HomeStringKey } from "./strings";

export interface EditorialClockProps {
  /** Optional fixed date for deterministic rendering/tests. */
  now?: Date;
  /** Whether the hosting keep-alive screen is active (pauses 30s tick while hidden). */
  active?: boolean;
  /** Compact mode slightly reduces hero type scale. */
  compact?: boolean;
  /** Optional selected insect bot shown as a frameless ambient-breathing companion above the clock. */
  companionBot?: InsectId;
  testID?: string;
}

type DayPeriod = "dawn" | "morning" | "afternoon" | "evening" | "night";

function resolveDayPeriod(hour: number): DayPeriod {
  if (hour >= 5 && hour < 9) return "dawn";
  if (hour >= 9 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 22) return "evening";
  return "night";
}

const WEEKDAYS_ZH = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"] as const;
const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function formatEditorialDate(date: Date, lang: "zh" | "en"): string {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  const wd = date.getDay();
  if (lang === "zh") {
    return `${y}年${m + 1}月${d}日 · ${WEEKDAYS_ZH[wd]}`;
  }
  return `${WEEKDAYS_EN[wd]}, ${MONTHS_EN[m]} ${d}, ${y}`;
}

/**
 * Quiet Monochrome v2 editorial clock & time-aware research greeting.
 * Features a restrained astronomical color mark, serif time display (`tabular-nums`),
 * and bilingual period greeting.
 */
export function EditorialClock(props: EditorialClockProps) {
  const tick = signal<Date>(props.now ?? new Date());

  effect(() => {
    if (props.now || props.active === false || !isWindowActive() || !isSurfaceActive()) return;
    tick.set(new Date());
    const timer = setInterval(() => {
      tick.set(new Date());
    }, 30_000);
    return () => clearInterval(timer);
  });

  const currentDate = () => props.now ?? tick();
  const period = (): DayPeriod => resolveDayPeriod(currentDate().getHours());
  const timeText = () => {
    const d = currentDate();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };
  const dateText = () => formatEditorialDate(currentDate(), language());
  const periodLabel = () => homeStr(`period.${period()}` as HomeStringKey);
  const greetingText = () => homeStr(`greeting.${period()}` as HomeStringKey);
  const liveActive = () => props.active !== false && motionAllowed();

  return (
    <View
      testID={props.testID ?? "editorial-clock"}
      style={{
        alignItems: "center",
        gap: props.compact ? SPACE.sm : SPACE.mdOptical,
      }}
    >
      <If when={Boolean(props.companionBot)}>
        <BloubInsectAvatar
          testID="home-companion-avatar"
          id={props.companionBot}
          size={props.compact ? 48 : 60}
          liveEyes={liveActive()}
          ambientBreathing={liveActive()}
        />
      </If>

      {/* Subtle astronomical color mark + period & date line */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <View
          style={{
            width: 14,
            height: 14,
            borderRadius: RADIUS.pill,
            backgroundColor: palette().sun.glow,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
              borderColor: palette().sun.stroke,
              backgroundColor: "transparent",
            }}
          />
        </View>
        <Text
          testID="editorial-clock-period"
          style={{
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: "500",
            color: palette().sun.stroke,
          }}
        >
          {periodLabel()}
        </Text>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().borderStrong }}>
          /
        </Text>
        <Text
          testID="editorial-clock-date"
          style={{
            fontSize: TYPOGRAPHY.fontSize.sm,
            color: palette().inkMuted,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {dateText()}
        </Text>
      </View>

      {/* Editorial serif clock */}
      <Text
        testID="editorial-clock-time"
        style={{
          fontFamily: "Georgia",
          fontSize: props.compact ? 36 : 46,
          fontWeight: "400",
          letterSpacing: -0.8,
          color: palette().ink,
          fontVariant: [...TYPOGRAPHY.tabularNums],
        }}
      >
        {timeText()}
      </Text>

      {/* Warm bilingual research greeting */}
      <Text
        testID="editorial-clock-greeting"
        style={{
          fontFamily: "Georgia",
          fontSize: props.compact ? TYPOGRAPHY.fontSize.md : TYPOGRAPHY.fontSize.lg,
          color: palette().inkMuted,
          textAlign: "center",
        }}
      >
        {greetingText()}
      </Text>
    </View>
  );
}
