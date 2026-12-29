import { signal, Storage, Text, View } from "nsh";
import { language } from "../../i18n";
import { PopoverCard, Segmented, V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { editorialSansFont } from "../../theme/editorial-markdown";

export type ReaderFontSizePref = "sm" | "md" | "lg";
export type ReaderLineHeightPref = "compact" | "comfortable" | "relaxed";
export type ReaderMeasurePref = "standard" | "wide";

export interface ReaderTypographyPrefs {
  readonly fontSize: ReaderFontSizePref;
  readonly lineHeight: ReaderLineHeightPref;
  readonly measure: ReaderMeasurePref;
}

export interface ReaderTypographyMetrics {
  readonly titleSize: number;
  readonly titleLineHeight: number;
  readonly sectionSize: number;
  readonly sectionLineHeight: number;
  readonly sectionMarginTop: number;
  readonly sectionMarginBottom: number;
  readonly bodySize: number;
  readonly bodyLineHeight: number;
  readonly bodyLineRatio: number;
  readonly paragraphGap: number;
  readonly metaSize: number;
  readonly metaLineHeight: number;
  readonly codeSize: number;
  readonly codeLineHeight: number;
  readonly maxWidth: number;
}

export const READER_TYPOGRAPHY_STORAGE_KEY = "drone.literature.readerTypography";

export const DEFAULT_READER_TYPOGRAPHY: ReaderTypographyPrefs = {
  fontSize: "md",
  lineHeight: "comfortable",
  measure: "standard",
};

const BODY_FONT_PX: Record<ReaderFontSizePref, number> = { sm: 15, md: 16, lg: 18 };
const LINE_HEIGHT_RATIO: Record<ReaderLineHeightPref, number> = { compact: 1.52, comfortable: 1.65, relaxed: 1.8 };
const MEASURE_MAX_WIDTH: Record<ReaderMeasurePref, number> = { standard: 680, wide: 720 };

const prefsSignal = signal<ReaderTypographyPrefs>(DEFAULT_READER_TYPOGRAPHY);
let hydrated = false;

export function parseReaderTypographyPrefs(raw: string | null | undefined): ReaderTypographyPrefs {
  if (!raw) return DEFAULT_READER_TYPOGRAPHY;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    return {
      fontSize: p.fontSize === "sm" || p.fontSize === "md" || p.fontSize === "lg" ? p.fontSize : "md",
      lineHeight: p.lineHeight === "compact" || p.lineHeight === "comfortable" || p.lineHeight === "relaxed" ? p.lineHeight : "comfortable",
      measure: p.measure === "standard" || p.measure === "wide" ? p.measure : "standard",
    };
  } catch {
    return DEFAULT_READER_TYPOGRAPHY;
  }
}

export function hydrateReaderTypography(): void {
  if (hydrated) return;
  hydrated = true;
  try {
    void Storage.getItem(READER_TYPOGRAPHY_STORAGE_KEY)
      .then((raw) => { if (raw) prefsSignal.set(parseReaderTypographyPrefs(raw)); })
      .catch(() => {});
  } catch { /* ignore in restricted test envs */ }
}

export function readerTypographyPrefs(): ReaderTypographyPrefs {
  hydrateReaderTypography();
  return prefsSignal();
}

export function updateReaderTypographyPrefs(
  patch: Partial<ReaderTypographyPrefs>,
  options?: { persist?: boolean },
): ReaderTypographyPrefs {
  const next: ReaderTypographyPrefs = { ...prefsSignal(), ...patch };
  prefsSignal.set(next);
  if (options?.persist !== false) {
    try { void Storage.setItem(READER_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(next)).catch(() => {}); } catch { /* ignore */ }
  }
  return next;
}

export function resetReaderTypographyForTests(prefs: ReaderTypographyPrefs = DEFAULT_READER_TYPOGRAPHY): void {
  hydrated = true;
  prefsSignal.set(prefs);
}

/** Resolve golden academic reading typography metrics (Readwise Reader / Zotero 7 / Apple Books). */
export function resolveReaderTypographyMetrics(
  prefs: ReaderTypographyPrefs = readerTypographyPrefs(),
  overrideFontSize?: ReaderFontSizePref,
): ReaderTypographyMetrics {
  const fontSize = overrideFontSize ?? prefs.fontSize;
  const bodySize = BODY_FONT_PX[fontSize] ?? BODY_FONT_PX.md;
  const bodyLineRatio = LINE_HEIGHT_RATIO[prefs.lineHeight] ?? LINE_HEIGHT_RATIO.comfortable;
  const titleSize = fontSize === "lg" ? 24 : 22;
  const sectionSize = fontSize === "lg" ? 16 : 15;
  const metaSize = 13;
  const codeSize = Math.max(12, bodySize - 2);
  return {
    titleSize,
    titleLineHeight: Math.round(titleSize * 1.24),
    sectionSize,
    sectionLineHeight: Math.round(sectionSize * 1.32),
    sectionMarginTop: 24,
    sectionMarginBottom: 8,
    bodySize,
    bodyLineHeight: Math.round(bodySize * bodyLineRatio),
    bodyLineRatio,
    paragraphGap: 14,
    metaSize,
    metaLineHeight: Math.round(metaSize * 1.4),
    codeSize,
    codeLineHeight: codeSize + 8,
    maxWidth: MEASURE_MAX_WIDTH[prefs.measure] ?? MEASURE_MAX_WIDTH.standard,
  };
}

export interface ReaderTypographyPopoverProps {
  readonly focusMode?: boolean;
  readonly onToggleFocusMode?: () => void;
  readonly onFontSizeChange?: (size: ReaderFontSizePref) => void;
  readonly testID?: string;
}

/** Minimalist `Aa` typography popover for Literature Detail & Refined Text views. */
export function ReaderTypographyPopover(props: ReaderTypographyPopoverProps) {
  const open = signal<boolean>(false);
  const zh = () => language() === "zh";
  const prefs = () => readerTypographyPrefs();
  const labelStyle = () => ({
    fontFamily: editorialSansFont(),
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontWeight: "500" as const,
    color: palette().inkMuted,
  });

  return (
    <PopoverCard
      open={open()}
      onOpenChange={(next) => open.set(next)}
      placement="bottom"
      testID={props.testID ?? "lit-typography-popover"}
      trigger={
        <V2Button
          variant={open() ? "secondary" : "ghost"}
          size="xs"
          testID="lit-typography-trigger"
          accessibilityLabel={zh() ? "阅读排版设置" : "Reading typography settings"}
        >
          Aa
        </V2Button>
      }
    >
      <View style={{ width: 248, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {zh() ? "阅读排版" : "Typography"}
          </Text>
          <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {`${BODY_FONT_PX[prefs().fontSize]}px · ${MEASURE_MAX_WIDTH[prefs().measure]}px`}
          </Text>
        </View>

        <View style={{ gap: SPACE.smOptical }}>
          <Text style={labelStyle()}>{zh() ? "字号" : "Font Size"}</Text>
          <Segmented<ReaderFontSizePref>
            testID="lit-typo-font-size"
            label={zh() ? "字号" : "Font Size"}
            size="sm"
            value={prefs().fontSize}
            onChange={(val) => { updateReaderTypographyPrefs({ fontSize: val }); props.onFontSizeChange?.(val); }}
            options={[
              { value: "sm", label: zh() ? "小" : "S", testID: "lit-typo-size-sm" },
              { value: "md", label: zh() ? "中" : "M", testID: "lit-typo-size-md" },
              { value: "lg", label: zh() ? "大" : "L", testID: "lit-typo-size-lg" },
            ]}
          />
        </View>

        <View style={{ gap: SPACE.smOptical }}>
          <Text style={labelStyle()}>{zh() ? "行距" : "Line Height"}</Text>
          <Segmented<ReaderLineHeightPref>
            testID="lit-typo-line-height"
            label={zh() ? "行距" : "Line Height"}
            size="sm"
            value={prefs().lineHeight}
            onChange={(val) => updateReaderTypographyPrefs({ lineHeight: val })}
            options={[
              { value: "compact", label: zh() ? "紧凑" : "Tight", testID: "lit-typo-lh-compact" },
              { value: "comfortable", label: zh() ? "舒适" : "Cozy", testID: "lit-typo-lh-comfortable" },
              { value: "relaxed", label: zh() ? "宽松" : "Loose", testID: "lit-typo-lh-relaxed" },
            ]}
          />
        </View>

        <View style={{ gap: SPACE.smOptical }}>
          <Text style={labelStyle()}>{zh() ? "栏宽" : "Measure"}</Text>
          <Segmented<ReaderMeasurePref>
            testID="lit-typo-measure"
            label={zh() ? "栏宽" : "Measure"}
            size="sm"
            value={prefs().measure}
            onChange={(val) => updateReaderTypographyPrefs({ measure: val })}
            options={[
              { value: "standard", label: zh() ? "标准" : "Standard", testID: "lit-typo-measure-standard" },
              { value: "wide", label: zh() ? "宽栏" : "Wide", testID: "lit-typo-measure-wide" },
            ]}
          />
        </View>

        <If when={Boolean(props.onToggleFocusMode)}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8, borderTopWidth: 1, borderTopColor: palette().border }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink }}>
                {zh() ? "专注模式" : "Focus Mode"}
              </Text>
              <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                {zh() ? "收起左侧文献列表" : "Collapse left paper list"}
              </Text>
            </View>
            <V2Button
              variant={props.focusMode ? "primary" : "secondary"}
              size="xs"
              testID="lit-typography-focus-toggle"
              onPress={() => props.onToggleFocusMode?.()}
            >
              {props.focusMode ? (zh() ? "已开启" : "On") : (zh() ? "开启" : "Off")}
            </V2Button>
          </View>
        </If>
      </View>
    </PopoverCard>
  );
}
