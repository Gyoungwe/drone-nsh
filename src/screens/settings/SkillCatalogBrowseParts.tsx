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
    label: "K-Dense 科研库",
    repo: "K-Dense-AI/scientific-agent-skills",
    description: "开源生信、化学、临床与计算生物学技能（遵循 agentskills.io 规范）",
    license: "MIT",
    kind: "agentskills",
    homepage: "https://github.com/K-Dense-AI/scientific-agent-skills",
  },
  {
    id: "anthropic-life-sciences",
    label: "Anthropic 生命科学",
    repo: "anthropics/life-sciences",
    description: "生命科学插件市场技能与只读 MCP 声明",
    license: "按项核对（无根 LICENSE）",
    kind: "claude-marketplace",
    homepage: "https://github.com/anthropics/life-sciences",
  },
  {
    id: "anthropic-skills",
    label: "Anthropic Skills",
    repo: "anthropics/skills",
    description: "Anthropic 官方参考 agentskills.io 技能",
    license: "Apache-2.0",
    kind: "agentskills",
    homepage: "https://github.com/anthropics/skills",
  },
  {
    id: "openai-skills",
    label: "OpenAI Skills",
    repo: "openai/skills",
    description: "OpenAI 官方 SKILL.md 合集",
    license: "Apache-2.0",
    kind: "agentskills",
    homepage: "https://github.com/openai/skills",
  },
  {
    id: "pi-packages",
    label: "pi.dev",
    repo: "pi.dev/packages",
    description: "Pi 原生科研扩展与技能包",
    license: "按包核对",
    kind: "pi-packages",
    homepage: "https://pi.dev/packages",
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
