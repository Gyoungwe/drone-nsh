import { Text, View } from "nsh";
import { MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

export interface SlideStageToolbarProps {
  readonly title: string;
  readonly bindingMode: "project-bound" | "standalone";
  readonly bindingBadge: string;
  readonly hasReviewPng: boolean;
  readonly hasPptx: boolean;
  readonly viewMode: "svg" | "png";
  readonly annotateMode: boolean;
  readonly svgAnnotateSubmode: "element" | "region";
  readonly exporting: boolean;
  readonly onBack: () => void;
  readonly onViewModeChange: (mode: "svg" | "png") => void;
  readonly onToggleAnnotate: () => void;
  readonly onSvgAnnotateSubmodeChange: (mode: "element" | "region") => void;
  readonly onExportPptx: () => void;
  readonly onOpenPptx: (revealOnly?: boolean) => void;
}

export function SlideStageToolbar(props: SlideStageToolbarProps) {
  return (
    <View
      testID="slide-stage-toolbar"
      style={{
        minHeight: 46,
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 }}>
        <V2Button testID="slide-stage-back" variant="ghost" size="xs" icon="chevron-left" onPress={props.onBack}>
          {st("stage.back")}
        </V2Button>
        <Text
          testID="slide-stage-title"
          style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flexShrink: 1, numberOfLines: 1 }}
        >
          {props.title}
        </Text>
        <MetaTag tone={props.bindingMode === "project-bound" ? "accent" : "default"}>
          {props.bindingBadge}
        </MetaTag>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <If when={props.hasReviewPng}>
          <V2Button
            testID="slide-view-svg-btn"
            variant={props.viewMode === "svg" ? "secondary" : "ghost"}
            size="xs"
            onPress={() => props.onViewModeChange("svg")}
          >
            {st("stage.view.svg")}
          </V2Button>
          <V2Button
            testID="slide-view-png-btn"
            variant={props.viewMode === "png" ? "secondary" : "ghost"}
            size="xs"
            onPress={() => props.onViewModeChange("png")}
          >
            {st("stage.view.png")}
          </V2Button>
        </If>

        <V2Button
          testID="slide-annotate-toggle-btn"
          variant={props.annotateMode ? "primary" : "secondary"}
          size="xs"
          icon="map-pin"
          onPress={props.onToggleAnnotate}
        >
          {props.annotateMode ? st("stage.annotateActive") : st("stage.annotate")}
        </V2Button>

        <If when={props.annotateMode && props.viewMode === "svg"}>
          <V2Button
            testID="slide-annotate-mode-element"
            variant={props.svgAnnotateSubmode === "element" ? "secondary" : "ghost"}
            size="xs"
            onPress={() => props.onSvgAnnotateSubmodeChange("element")}
          >
            {st("stage.annotateMode.element")}
          </V2Button>
          <V2Button
            testID="slide-annotate-mode-region"
            variant={props.svgAnnotateSubmode === "region" ? "secondary" : "ghost"}
            size="xs"
            onPress={() => props.onSvgAnnotateSubmodeChange("region")}
          >
            {st("stage.annotateMode.region")}
          </V2Button>
        </If>

        <V2Button
          testID="slide-export-pptx-btn"
          variant="secondary"
          size="xs"
          disabled={props.exporting}
          busy={props.exporting}
          onPress={props.onExportPptx}
        >
          {props.hasPptx ? st("stage.reexport") : st("stage.export")}
        </V2Button>

        <If when={props.hasPptx}>
          <V2Button testID="slide-open-pptx-btn" variant="primary" size="xs" icon="external-link" onPress={() => props.onOpenPptx(false)}>
            {st("stage.openPptx")}
          </V2Button>
          <V2Button
            testID="slide-reveal-pptx-btn"
            variant="ghost"
            size="xs"
            iconOnly
            accessibilityLabel={st("stage.revealPptx")}
            onPress={() => props.onOpenPptx(true)}
          >
            <UiIcon name="folder-open" size={14} color={palette().inkMuted} />
          </V2Button>
        </If>
      </View>
    </View>
  );
}
