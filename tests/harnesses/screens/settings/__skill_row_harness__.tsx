import { mount, View } from "nsh";
import type { SkillCatalogEntry } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { SkillRowItem } from "../../../../src/screens/settings/SkillRepoUpdateBar";
import { applyDroneTheme, palette } from "../../../../src/theme";

const base = { repo: "local", version: "1.0.0", summarySource: "original" as const, detailMarkdown: "" };
const SKILLS: SkillCatalogEntry[] = [
  { ...base, id: "bulk-rnaseq", name: "bulk-rnaseq", summaryZh: "差异表达分析", summaryEn: "DE analysis", source: "user", removable: true, usageCount: 7 },
  { ...base, id: "show-me", name: "show-me", summaryZh: "可视化讲解", summaryEn: "Visual explainer", source: "auto", removable: false, usageCount: 2 },
  { ...base, id: "core-plan", name: "core-plan", summaryZh: "内置规划", summaryEn: "Built-in planning", source: "builtin", removable: false, usageCount: 0 },
];

export default function SkillRowHarness() {
  applyDroneTheme();
  setLanguage("zh");
  return (
    <View style={{ flex: 1, width: 640, padding: 16, backgroundColor: palette().canvas }}>
      {SKILLS.map((skill, index) => (
        <SkillRowItem
          skill={skill}
          index={index}
          rowTestID={`row-${skill.id}`}
          updating={false}
          removable={skill.removable === true}
          onSelect={() => {}}
          onUpdate={() => {}}
          onRequestRemove={() => {}}
        />
      ))}
    </View>
  );
}

mount(() => <SkillRowHarness />);
