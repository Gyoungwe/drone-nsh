import { colorScheme, Text, View } from "nsh";
import { isBuiltinInsectBot } from "../../app/bot-avatar-store";
import type { ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { BloubInsectAvatar, LabelTooltip, UiIcon } from "../../primitives";
import { accentSoft, assistantInsect, assistantName, assistantTheme, avatarBackgrounds, palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";

const MAX_VISIBLE_BADGES = 5;
export const COMPACT_BADGE_MAX_WIDTH = 164;

export interface BadgeTone {
  readonly fill: string;
  readonly border: string;
  readonly stroke: string;
}

export function isDarkScheme(): boolean {
  try {
    return (palette().scheme as string) === "dark" || colorScheme() === "dark";
  } catch {
    return false;
  }
}

export function badgeTone(id: string, dark = isDarkScheme()): BadgeTone {
  const insect = assistantInsect(id);
  const pair = assistantTheme(insect);
  const p = palette();
  if (dark) {
    const hasDarkPalette = (p.scheme as string) === "dark";
    return {
      fill: hasDarkPalette ? p.surfaceSubtle : p.ink,
      border: hasDarkPalette ? p.borderStrong : p.inkMuted,
      stroke: insect === "dragonfly" ? p.accent : pair.fill,
    };
  }
  if (insect === "dragonfly") {
    return {
      fill: accentSoft(),
      border: p.border,
      stroke: p.accent,
    };
  }
  return {
    fill: avatarBackgrounds[insect],
    border: p.border,
    stroke: pair.stroke,
  };
}

/** Quiet monochrome domain-tag tone aligned 1:1 with Right Inspector `匹配学科域` chips (zero cold blue). */
export function domainBadgeTone(dark = isDarkScheme()): BadgeTone {
  const p = palette();
  if (dark && (p.scheme as string) !== "dark") {
    return { fill: p.ink, border: p.inkMuted, stroke: p.accent };
  }
  return { fill: p.surfaceSubtle, border: p.border, stroke: p.primary };
}

const domains = new Map<string, [InsectId, string, string]>([
  ["literature-web", ["dragonfly", "文献", "Literature"]],
  ["writing-review", ["mantis", "写作审稿", "Writing & Review"]],
  ["stats-ml", ["beetle", "统计", "Statistics"]],
  ["knowledge-base", ["ant", "知识", "Knowledge"]],
  ["data-compute", ["beetle", "计算", "Compute"]],
  ["single-cell-omics", ["beetle", "单细胞", "Single-cell"]],
  ["genomics", ["beetle", "基因组", "Genomics"]],
  ["bio-databases", ["beetle", "生物数据库", "Bio Databases"]],
  ["research-planning", ["bee", "研究规划", "Planning"]],
  ["figures-presentation", ["mantis", "图表", "Figures"]],
  ["proteomics", ["beetle", "蛋白质组", "Proteomics"]],
  ["structural-bio", ["beetle", "结构生物", "Structural Bio"]],
  ["drug-discovery", ["mantis", "药物研发", "Drug Discovery"]],
  ["clinical-epidemiology", ["dragonfly", "临床流病", "Clinical Epi"]],
  ["lab-protocols", ["ant", "实验方案", "Lab Protocols"]],
  ["lab-engineering", ["ant", "实验平台与工程", "Lab Engineering"]],
  ["chem-protein-drug", ["mantis", "蛋白、化学与药物", "Chem, Protein & Drug"]],
  ["imaging-medical", ["dragonfly", "影像与医学", "Imaging & Medical"]],
  ["physics-geo-materials", ["beetle", "物理、地理与材料", "Physics, Geo & Materials"]],
  ["external-apps", ["ant", "外部应用与 MCP", "External Apps & MCP"]],
]);

export function domainDisplayName(domainId: string, zh = language() === "zh"): string | null {
  const match = domains.get(domainId);
  if (!match) return null;
  return zh ? match[1] : match[2];
}

const categories = new Map<string, [string, string]>([
  ["skill", ["技能", "Skill"]],
  ["mcp", ["MCP", "MCP"]],
  ["connector", ["连接器", "Connector"]],
  ["extension-tool", ["工具", "Tool"]],
]);

export interface RouteBadge {
  readonly label: string;
  readonly id: InsectId;
  readonly priority: 0 | 1 | 2;
  readonly colors: BadgeTone;
}

export function badges(steps: readonly ProcessTraceStep[], zh = language() === "zh"): RouteBadge[] {
  const items = new Map<string, InsectId>();
  const priorities = new Map<string, 0 | 1 | 2>();
  let hasToolSearchCapability = false;
  const searchToolLabel = zh ? "查找工具" : "Tool search";
  for (const step of steps) {
    const call = step.capability;
    if (call && categories.has(call.kind)) {
      if (
        call.name.toLowerCase().includes("tool_search") ||
        (call.source?.toLowerCase().includes("tool_search") ?? false)
      ) {
        hasToolSearchCapability = true;
      }
      const prefix =
        step.status === "error"
          ? (zh ? "失败" : "Failed")
          : step.status === "done"
            ? (zh ? "加载" : "Loaded")
            : call.kind === "skill"
              ? (zh ? "正在展开" : "Expanding")
              : (zh ? "正在调用" : "Calling");
      const name = call.kind === "mcp" ? call.source + " · " + call.name : call.name;
      const catPair = categories.get(call.kind)!;
      const catLabel = zh ? catPair[0] : catPair[1];
      const sep = zh ? "：" : ": ";
      const label = `${prefix}${sep}${name} ${catLabel} ×${call.count}`;
      items.set(label, step.status === "error" ? "mantis" : call.kind === "skill" ? "ant" : "beetle");
      priorities.set(label, call.kind === "skill" ? 1 : 2);
      continue;
    }
    for (const domain of step.domains ?? []) {
      const match = domains.get(domain);
      if (match) {
        const domainBadge = zh ? `能力域 · ${match[1]}` : `Domain · ${match[2]}`;
        items.set(domainBadge, match[0]);
        priorities.set(domainBadge, 0);
      }
    }
    if (step.kind === "memory") items.set(zh ? "◇ 记忆" : "◇ Memory", "ant");
    if (step.kind === "knowledge") items.set(zh ? "▤ 知识" : "▤ Knowledge", "ant");
    if (step.label === "执行代码") items.set(zh ? "〈〉代码" : "〈〉Code", "beetle");
    if (step.label === "执行分析") items.set(zh ? "▶ 运行" : "▶ Analysis", "mantis");
    if (step.label === "展开能力") items.set(zh ? "展开能力" : "Expand capability", "bee");
    if (step.label === "查找工具") items.set(searchToolLabel, "bee");
  }
  if (hasToolSearchCapability) items.delete(searchToolLabel);
  const dark = isDarkScheme();
  return Array.from(items, ([label, id]) => {
    const priority = priorities.get(label) ?? 2;
    return {
      label,
      id,
      priority,
      colors: priority === 0 ? domainBadgeTone(dark) : badgeTone(id, dark),
    };
  });
}

/** Stable priority sort for compact headers: domains first, key skills next, then other badges. */
export function prioritizeBadges(items: readonly RouteBadge[]): readonly RouteBadge[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.priority - b.item.priority || a.index - b.index)
    .map((entry) => entry.item);
}

/** Format `主助手 → <child>` only when a real child-bot handoff occurred. */
export function routeName(bot?: string, child?: string, zh = language() === "zh"): string {
  if (!child) return "";
  return [bot, child]
    .filter(Boolean)
    .map((name) => assistantName(name ?? "", zh))
    .join(" → ");
}

export function BadgePill(props: {
  readonly item: RouteBadge;
  readonly compact?: boolean;
  readonly maxWidth?: number;
  readonly testID?: string;
}) {
  const tone = () => (props.item.priority === 0 ? domainBadgeTone() : badgeTone(props.item.id));
  return (
    <View
      testID={props.testID}
      tooltip={<LabelTooltip label={props.item.label} />}
      accessibilityLabel={props.item.label}
      style={{
        backgroundColor: tone().fill,
        borderWidth: 1,
        borderColor: tone().border,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: RADIUS.tag,
        maxWidth: props.maxWidth ?? (props.compact ? COMPACT_BADGE_MAX_WIDTH : "100%"),
        minWidth: 0,
        flexShrink: props.compact ? 0 : 1,
        overflow: "hidden",
      }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: "600",
          color: tone().stroke,
          ...(props.compact ? { numberOfLines: 1, textOverflow: "ellipsis" as const } : {}),
        }}
      >
        {props.item.label}
      </Text>
    </View>
  );
}

export function CountPill(props: {
  readonly count: number;
  readonly tooltipLabel?: string;
  readonly testID?: string;
}) {
  const label = () => `+${props.count}`;
  const colors = () => {
    const p = palette();
    if (isDarkScheme() && (p.scheme as string) !== "dark") {
      return { bg: p.ink, border: p.inkMuted, ink: p.surface };
    }
    return { bg: p.surfaceSubtle, border: p.borderStrong, ink: p.inkMuted };
  };
  return (
    <View
      testID={props.testID}
      tooltip={props.tooltipLabel ? <LabelTooltip label={props.tooltipLabel} /> : undefined}
      accessibilityLabel={props.tooltipLabel ?? label()}
      style={{
        backgroundColor: colors().bg,
        borderWidth: 1,
        borderColor: colors().border,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: RADIUS.pill,
        flexShrink: 0,
      }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: "600",
          fontVariant: [...TYPOGRAPHY.tabularNums],
          color: colors().ink,
          numberOfLines: 1,
        }}
      >
        {label()}
      </Text>
    </View>
  );
}

export function BadgeStrip(props: { readonly items: readonly RouteBadge[]; readonly testID?: string }) {
  return (
    <View
      testID={props.testID ?? "process-all-badges"}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: SPACE.smOptical,
        minWidth: 0,
        maxWidth: "100%",
        paddingBottom: SPACE.xxs,
      }}
    >
      <Each of={props.items} key={(item) => item.label}>
        {(item, index) => <BadgePill item={item()} testID={`process-full-badge-${index()}`} />}
      </Each>
    </View>
  );
}

/** Visual `18px bot -> 18px child` Bloub insect trail replacing redundant `"主助手 → ..."` text. */
export function RouteInsectTrail(props: {
  readonly bot?: string;
  readonly child?: string;
  readonly routeTitle: string;
  readonly maxWidth?: number;
  readonly testID?: string;
}) {
  const showChildName = () => Boolean(props.child && !isBuiltinInsectBot(props.child));
  const childDisplayName = () => assistantName(props.child ?? "", language() === "zh");
  return (
    <View
      testID={props.testID}
      tooltip={<LabelTooltip label={props.routeTitle} />}
      accessibilityLabel={props.routeTitle}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        flexShrink: 1,
        minWidth: 0,
        overflow: "hidden",
        ...(props.maxWidth !== undefined ? { maxWidth: props.maxWidth } : {}),
      }}
    >
      <BloubInsectAvatar id={props.bot ?? "bee"} size={18} liveEyes={false} />
      <UiIcon name="chevron-right" size={11} color={palette().inkSubtle} strokeWidth={1.8} />
      <BloubInsectAvatar id={props.child ?? assistantInsect(props.bot ?? "bee")} size={18} liveEyes={false} />
      <If when={showChildName()}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: badgeTone(props.child ?? props.bot ?? "bee").stroke,
            numberOfLines: 1,
            textOverflow: "ellipsis",
            flexShrink: 1,
          }}
        >
          {childDisplayName()}
        </Text>
      </If>
    </View>
  );
}

export function RouteBadges(props: { steps: readonly ProcessTraceStep[]; bot?: string; child?: string }) {
  const route = () => routeName(props.bot, props.child);
  const allBadges = () => badges(props.steps);
  const visibleBadges = () => allBadges().slice(0, MAX_VISIBLE_BADGES);
  const overflowCount = () => Math.max(0, allBadges().length - MAX_VISIBLE_BADGES);
  return (
    <View
      testID="turn-route"
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: SPACE.smOptical,
        flexShrink: 1,
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      <If when={!!route()}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: badgeTone(props.bot ?? "bee").stroke,
            numberOfLines: 1,
            textOverflow: "ellipsis",
            maxWidth: "100%",
          }}
        >
          {route()}
        </Text>
      </If>
      <Each of={visibleBadges()} key={(item) => item.label}>
        {(item) => <BadgePill item={item()} compact={true} />}
      </Each>
      <If when={overflowCount() > 0}>
        <CountPill testID="turn-route-overflow" count={overflowCount()} />
      </If>
    </View>
  );
}
