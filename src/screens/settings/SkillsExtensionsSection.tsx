import { View } from "nsh";
import type { BuiltinExtensionInfo, DroneClient, LocalExtensionEntry, SkillCatalogEntry } from "../../client";
import { ResourceExtensionShelf } from "./ResourceExtensionShelf";
import { SHELF_GAP } from "./ResourceShelfParts";
import { ResourceSkillShelf } from "./ResourceSkillShelf";

export interface SkillsExtensionsSectionProps {
  readonly client: DroneClient;
  readonly skills: readonly SkillCatalogEntry[];
  readonly builtinExtensions: readonly BuiltinExtensionInfo[];
  readonly localExtensions: readonly LocalExtensionEntry[];
  readonly searchQuery: string;
  readonly onSkillsChange: (next: SkillCatalogEntry[]) => void;
  readonly onBuiltinExtensionsChange: (next: BuiltinExtensionInfo[]) => void;
  readonly onLocalExtensionsChange: (next: LocalExtensionEntry[]) => void;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  readonly onOpenUsageStats?: () => void;
  readonly activeProjectCwd?: string;
  readonly initialExpandedRepos?: readonly string[];
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
}

/**
 * Compatibility wrapper: the 资源库 now shows Skill and 拓展 as separate shelves
 * (`ResourceSkillShelf`, `ResourceExtensionShelf`); this stacks both for older hosts.
 */
export function SkillsExtensionsSection(props: SkillsExtensionsSectionProps) {
  return (
    <View style={{ gap: SHELF_GAP * 2 }}>
      <ResourceSkillShelf
        client={props.client}
        skills={props.skills}
        searchQuery={props.searchQuery}
        onSkillsChange={props.onSkillsChange}
        onPreviewSkill={props.onPreviewSkill}
        onOpenUsageStats={props.onOpenUsageStats}
        activeProjectCwd={props.activeProjectCwd}
        initialExpandedRepos={props.initialExpandedRepos}
        initialCatalogOpen={props.initialCatalogOpen}
        initialCatalogPreviewSpec={props.initialCatalogPreviewSpec}
      />
      <ResourceExtensionShelf
        client={props.client}
        builtinExtensions={props.builtinExtensions}
        localExtensions={props.localExtensions}
        searchQuery={props.searchQuery}
        onBuiltinExtensionsChange={props.onBuiltinExtensionsChange}
        onLocalExtensionsChange={props.onLocalExtensionsChange}
      />
    </View>
  );
}
