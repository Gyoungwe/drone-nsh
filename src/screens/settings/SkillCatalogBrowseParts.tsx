import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { RemoteSkillCatalogItem, SkillCatalogSourceInfo } from "../../client";
import {
  CardFrame,
  fieldStyle, inputFocusStyle,
  MetaTag,
  StatusChip,
  V2Button,
} from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { settingsT } from "./strings";

export const DEFAULT_SKILL_CATALOG_SOURCES: readonly SkillCatalogSourceInfo[] = [
  {
    id: "k-dense-scientific",
    label: "K-Dense 全学科科研",
    repo: "K-Dense-AI/scientific-agent-skills",
    description: "生物信息、化学、临床与计算生物学开源技能集（177 项）。",
    license: "MIT",
    kind: "agentskills",
    homepage: "https://github.com/K-Dense-AI/scientific-agent-skills",
    direction: "全学科科研",
    tier: "primary",
  },
  {
    id: "deepmind-science-skills",
    label: "DeepMind 生命科学数据库",
    repo: "google-deepmind/science-skills",
    description: "生命科学数据库技能集（40 项：AlphaFold / AlphaGenome / ChEMBL / ClinVar / Ensembl）。",
    license: "Apache-2.0",
    kind: "agentskills",
    homepage: "https://github.com/google-deepmind/science-skills",
    direction: "生命科学数据库",
    tier: "primary",
  },
  {
    id: "gptomics-bioskills",
    label: "GPTomics bioSkills",
    repo: "GPTomics/bioSkills",
    description: "生信多组学实战流程（60+ 项：RNA-seq / 单细胞 / 变异检测 / 群体遗传）。",
    license: "MIT",
    kind: "agentskills",
    homepage: "https://github.com/GPTomics/bioSkills",
    direction: "生信多组学",
    tier: "primary",
    archived: true,
  },
  {
    id: "nvidia-bionemo",
    label: "NVIDIA BioNeMo",
    repo: "NVIDIA-BioNeMo/bionemo-agent-toolkit",
    description: "NVIDIA 官方生命科学、蛋白设计与 AI 制药技能集（43 项：折叠 / 对接 / 生成化学）。",
    license: "Apache-2.0",
    kind: "agentskills",
    homepage: "https://github.com/NVIDIA-BioNeMo/bionemo-agent-toolkit",
    direction: "生物分子与制药",
    tier: "primary",
    rootPrefix: "verified-plugins/nvidia-bionemo/skills/",
  },
  {
    id: "posit-skills",
    label: "Posit R 与出版制图",
    repo: "posit-dev/skills",
    description: "Posit 官方 R / ggplot2 / Tidyverse / Quarto 统计与出版制图技能集（32 项）。",
    license: "MIT",
    kind: "claude-marketplace",
    homepage: "https://github.com/posit-dev/skills",
    direction: "R 统计与制图",
    tier: "primary",
  },
  {
    id: "ai-research-skills",
    label: "AI-Research-SKILLs",
    repo: "Orchestra-Research/AI-Research-SKILLs",
    description: "AI 与 Bio-ML 微调、评测、可解释性及科研实验工程技能集（96 项）。",
    license: "MIT",
    kind: "claude-marketplace",
    homepage: "https://github.com/Orchestra-Research/AI-Research-SKILLs",
    direction: "AI/ML 实验工程",
    tier: "primary",
  },
  {
    id: "k-dense-writer",
    label: "K-Dense 论文与基金写作",
    repo: "K-Dense-AI/claude-scientific-writer",
    description: "科研论文、基金申请、同行评审与文档写作技能集（26 项）。",
    license: "MIT",
    kind: "claude-marketplace",
    homepage: "https://github.com/K-Dense-AI/claude-scientific-writer",
    direction: "论文与基金写作",
    tier: "primary",
  },
  {
    id: "skills-sh",
    label: "全网检索 skills.sh",
    repo: "skills.sh",
    description: "全网只读技能搜索索引（折叠兜底检索，按需审核安装）。",
    license: "MIT（按上游仓库核对）",
    kind: "skills-sh",
    homepage: "https://skills.sh",
    direction: "全网检索",
    tier: "fallback",
  },
];

export function SkillCatalogBrowseList(props: {
  readonly items: readonly RemoteSkillCatalogItem[];
  readonly onPreviewItem: (item: RemoteSkillCatalogItem) => void;
}) {
  return (
    <Each of={props.items} key={(it) => it.id}>
      {(item) => (
        <View
          testID={`skill-catalog-card-${item().slug}`}
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
          }}
        >
          <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                {item().name}
              </Text>
              <MetaTag>{item().license}</MetaTag>
              <If when={item().hasScripts}>
                <StatusChip testID={`skill-catalog-scripts-badge-${item().slug}`} tone="warn">
                  {settingsT("skillCatalogHasScriptsBadge")}
                </StatusChip>
              </If>
              <If when={item().installed}>
                <StatusChip testID={`skill-catalog-installed-badge-${item().slug}`} tone="ok">
                  {settingsT("skillCatalogInstalledBadge")}
                </StatusChip>
              </If>
            </View>
            <Text
              style={{
                fontSize: 11,
                color: palette().inkMuted,
                lineHeight: 16,
                numberOfLines: 2,
                textOverflow: "ellipsis",
              }}
            >
              {item().description}
            </Text>
          </View>

          <V2Button
            testID={`skill-catalog-preview-btn-${item().slug}`}
            variant={item().installed ? "secondary" : "primary"}
            size="xs"
            onPress={() => props.onPreviewItem(item())}
          >
            {item().installed
              ? settingsT("skillCatalogRepreviewBtn")
              : settingsT("skillCatalogPreviewInstallBtn")}
          </V2Button>
        </View>
      )}
    </Each>
  );
}

export function SkillCatalogCustomPanel(props: {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly onPreview: () => void;
}) {
  return (
    <CardFrame testID="skill-catalog-custom-panel" density="compact">
      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
        {settingsT("skillCatalogCustomLabel")}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="skill-catalog-custom-input"
          value={props.value}
          placeholder={settingsT("skillCatalogCustomPlaceholder")}
          onChange={(e) => props.onChange(e.value)}
          style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
        />
        <V2Button
          testID="skill-catalog-custom-preview-btn"
          variant="primary"
          size="sm"
          disabled={!props.value.trim()}
          onPress={props.onPreview}
        >
          {settingsT("skillCatalogCustomPreviewBtn")}
        </V2Button>
      </View>
      <Text style={{ fontSize: 11, color: palette().inkSubtle, lineHeight: 16 }}>
        {settingsT("skillCatalogCustomHint")}
      </Text>
    </CardFrame>
  );
}
