import { Scroll, Text, View } from "nsh";
import type { SlideAssetRefInput, SlideBindingMode } from "../../client/protocol.generated";
import { MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

export type SlideAssetTab = "project_file" | "literature" | "knowledge_note";

export interface SlideAssetPickerSectionProps {
  readonly bindingMode: SlideBindingMode;
  readonly assetTab: SlideAssetTab;
  readonly onAssetTabChange: (tab: SlideAssetTab) => void;
  readonly choices: readonly SlideAssetRefInput[];
  readonly selectedAssets: readonly SlideAssetRefInput[];
  readonly onToggleAsset: (asset: SlideAssetRefInput) => void;
}

export function SlideAssetPickerSection(props: SlideAssetPickerSectionProps) {
  const isSelected = (asset: SlideAssetRefInput) =>
    props.selectedAssets.some((a) => a.kind === asset.kind && a.pathOrId === asset.pathOrId);

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
        {st("newDeck.assetsLabel", { count: props.selectedAssets.length })}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <If when={props.bindingMode === "project-bound"}>
          <V2Button
            testID="slide-asset-tab-project"
            variant={props.assetTab === "project_file" ? "secondary" : "ghost"}
            size="xs"
            onPress={() => props.onAssetTabChange("project_file")}
          >
            {st("newDeck.assets.projectFiles")}
          </V2Button>
        </If>
        <V2Button
          testID="slide-asset-tab-literature"
          variant={props.assetTab === "literature" ? "secondary" : "ghost"}
          size="xs"
          onPress={() => props.onAssetTabChange("literature")}
        >
          {st("newDeck.assets.literature")}
        </V2Button>
        <V2Button
          testID="slide-asset-tab-knowledge"
          variant={props.assetTab === "knowledge_note" ? "secondary" : "ghost"}
          size="xs"
          onPress={() => props.onAssetTabChange("knowledge_note")}
        >
          {st("newDeck.assets.knowledge")}
        </V2Button>
      </View>

      <View
        style={{
          maxHeight: 132,
          borderWidth: 1,
          borderColor: palette().border,
          borderRadius: RADIUS.control,
          backgroundColor: palette().surfaceSubtle,
          padding: 8,
        }}
      >
        <If
          when={props.choices.length > 0}
          else={<Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{st("newDeck.assets.empty")}</Text>}
        >
          <Scroll style={{ maxHeight: 112 }} contentStyle={{ gap: 4 }}>
            <Each of={props.choices} key={(a) => `${a.kind}:${a.pathOrId}`}>
              {(asset) => {
                const checked = () => isSelected(asset());
                return (
                  <PressableRow
                    testID={`slide-asset-pick-${asset().pathOrId}`}
                    selected={checked()}
                    onPress={() => props.onToggleAsset(asset())}
                    style={{ paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}
                  >
                    <UiIcon name={checked() ? "check" : "plus"} size={13} color={checked() ? palette().primary : palette().inkSubtle} />
                    <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1 }}>
                      {asset().label}
                    </Text>
                  </PressableRow>
                );
              }}
            </Each>
          </Scroll>
        </If>
      </View>

      <If when={props.selectedAssets.length > 0}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          <Each of={props.selectedAssets} key={(a) => `${a.kind}:${a.pathOrId}`}>
            {(a) => <MetaTag tone="accent">{a().label}</MetaTag>}
          </Each>
        </View>
      </If>
    </View>
  );
}
