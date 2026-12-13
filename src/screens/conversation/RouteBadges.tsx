import { Text, View } from "nsh";
import type { ProcessTraceStep } from "../../client";
import { assistantName, assistantTheme, type InsectId } from "../../theme";
import { language } from "../../i18n";

const domains = new Map<string, [InsectId, string]>([
  ["literature-web", ["dragonfly", "§ 文献"]],
  ["writing-review", ["mantis", "✎ 写作审稿"]],
  ["stats-ml", ["beetle", "∑ 统计"]],
  ["knowledge-base", ["ant", "▤ 知识"]],
  ["data-compute", ["beetle", "〈〉计算"]],
  ["single-cell-omics", ["beetle", "◉ 单细胞"]],
  ["genomics", ["beetle", "◉ 基因组"]],
  ["bio-databases", ["beetle", "▤ 生物数据库"]],
  ["research-planning", ["bee", "◎ 研究规划"]],
  ["figures-presentation", ["mantis", "▥ 图表"]],
]);

const categories = new Map([
  ["skill", "技能"], ["mcp", "MCP"], ["connector", "连接器"], ["extension-tool", "工具"],
]);

export function badges(steps: readonly ProcessTraceStep[]) {
  const items = new Map<string, InsectId>();
  for (const step of steps) {
    const call = step.capability;
    if (call && categories.has(call.kind)) {
      const prefix = step.status === "error" ? "失败" : step.status === "done" ? "加载"
        : call.kind === "skill" ? "正在展开" : "正在调用";
      const name = call.kind === "mcp" ? call.source + " · " + call.name : call.name;
      items.set(prefix + "：" + name + " " + categories.get(call.kind) + " ×" + call.count,
        step.status === "error" ? "mantis" : call.kind === "skill" ? "ant" : "beetle");
      continue;
    }
    for (const domain of step.domains ?? []) {
      const match = domains.get(domain);
      if (match) items.set(match[1], match[0]);
    }
    if (step.kind === "memory") items.set("◇ 记忆", "ant");
    if (step.kind === "knowledge") items.set("▤ 知识", "ant");
    if (step.label === "执行代码") items.set("〈〉代码", "beetle");
    if (step.label === "执行分析") items.set("▶ 运行", "mantis");
    if (step.label === "展开能力" || step.label === "查找工具") items.set(step.label, "bee");
  }
  return Array.from(items, ([label, id]) => ({ label, colors: assistantTheme(id) }));
}

export function RouteBadges(props: { steps: readonly ProcessTraceStep[]; bot?: string; child?: string }) {
  const route = () => [props.bot, props.child].filter(Boolean)
    .map(name => assistantName(name ?? "", language() === "zh")).join(" → ");
  return (
    <View testID="turn-route" style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 5 }}>
      <If when={!!route()}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: assistantTheme(props.bot ?? "bee").stroke }}>{route()}</Text>
      </If>
      <Each of={badges(props.steps)} key={item => item.label}>
        {item => (
          <View style={{ backgroundColor: item().colors.fill, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: item().colors.stroke }}>{item().label}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}
