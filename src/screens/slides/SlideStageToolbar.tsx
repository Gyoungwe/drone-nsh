import { effect, Scroll, signal, Text, View } from "nsh";
import { InlineBanner, MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";
import type { SlideHistoryNotice } from "./use-slide-edit-history";

export interface SlideStageToolbarProps {
  readonly title: string;
  readonly bindingMode: "project-bound" | "standalone";
  readonly bindingBadge: string;
  readonly hasReviewPng: boolean;
  readonly hasPptx: boolean;
  readonly viewMode: "svg" | "png";
  readonly editMode?: boolean;
  readonly annotateMode: boolean;
  readonly svgAnnotateSubmode: "element" | "region";
  readonly exporting: boolean;
  readonly onBack: () => void;
  readonly onViewModeChange: (mode: "svg" | "png") => void;
  readonly onToggleEdit?: () => void;
  readonly onToggleAnnotate: () => void;
  readonly onSvgAnnotateSubmodeChange: (mode: "element" | "region") => void;
  readonly onExportPptx: () => void;
  readonly onOpenPptx: (revealOnly?: boolean) => void;
  /** Wave 2B history & undo/redo hooks. */
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly headRevId?: string;
  readonly historyOpen?: boolean;
  readonly historyBusy?: boolean;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly onToggleHistory?: () => void;
}

export function SlideStageToolbar(props: SlideStageToolbarProps) {
  return (
    <View
      testID="slide-stage-toolbar"
      style={{
        minHeight: 44,
        minWidth: 0,
        maxWidth: "100%",
        paddingHorizontal: SPACE.md,
        paddingVertical: SPACE.smOptical,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.xs,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 1, minWidth: 0, maxWidth: "100%" }}>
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

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs, flexShrink: 1, minWidth: 0, maxWidth: "100%" }}>
        <If when={props.hasReviewPng && !props.editMode}>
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

        <If when={Boolean(props.onToggleEdit)}>
          <V2Button
            testID="slide-edit-toggle-btn"
            variant={props.editMode ? "primary" : "secondary"}
            size="xs"
            icon="pencil"
            onPress={props.onToggleEdit}
          >
            {props.editMode ? st("stage.editActive") : st("stage.edit")}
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

        <If when={Boolean(props.onUndo)}>
          <V2Button
            testID="slide-undo-btn"
            variant="ghost"
            size="xs"
            iconOnly
            disabled={!props.canUndo || Boolean(props.historyBusy)}
            accessibilityLabel={st("stage.undo")}
            onPress={props.onUndo}
          >
            <UiIcon name="undo-2" size={14} color={palette().inkMuted} />
          </V2Button>
        </If>

        <If when={Boolean(props.onRedo)}>
          <V2Button
            testID="slide-redo-btn"
            variant="ghost"
            size="xs"
            iconOnly
            disabled={!props.canRedo || Boolean(props.historyBusy)}
            accessibilityLabel={st("stage.redo")}
            onPress={props.onRedo}
          >
            <UiIcon name="redo-2" size={14} color={palette().inkMuted} />
          </V2Button>
        </If>

        <If when={Boolean(props.onToggleHistory)}>
          <V2Button
            testID="slide-history-toggle-btn"
            variant={props.historyOpen ? "primary" : "secondary"}
            size="xs"
            icon="clock"
            onPress={props.onToggleHistory}
          >
            {props.headRevId ? st("stage.historyRev", { rev: props.headRevId }) : st("stage.history")}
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

/** Sleek single-line export/history notice banner with collapsible warnings so the 16:9 canvas is never crushed. */
export function SlideNoticeBanner(props: {
  readonly notice: SlideHistoryNotice;
  readonly onOpenPptx: (revealOnly?: boolean) => void;
  readonly onDismiss?: () => void;
}) {
  const warningsExpanded = signal(false);
  effect(() => { void props.notice; queueMicrotask(() => warningsExpanded.set(false)); });
  const warnCount = () => props.notice.warnings?.length ?? 0;
  const titleText = () => props.notice.detail ? `${props.notice.title} · ${props.notice.detail}` : props.notice.title;
  return (
    <View style={{ paddingHorizontal: SPACE.md, paddingTop: SPACE.xs }}>
      <InlineBanner
        testID="slide-history-notice-banner"
        tone={props.notice.tone}
        title={titleText()}
        actions={
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs }}>
            <If when={warnCount() > 0}>
              <V2Button testID="slide-notice-warnings-toggle" variant="ghost" size="xs" onPress={() => warningsExpanded.set(!warningsExpanded())}>
                {warningsExpanded() ? st("export.warningsHide") : st("export.warningsShow", { count: warnCount() })}
              </V2Button>
            </If>
            <If when={Boolean(props.notice.canOpenPptx)}>
              <V2Button testID="slide-notice-open-pptx-btn" variant="primary" size="xs" icon="external-link" onPress={() => props.onOpenPptx(false)}>{st("stage.openPptx")}</V2Button>
              <V2Button testID="slide-notice-reveal-pptx-btn" variant="ghost" size="xs" iconOnly accessibilityLabel={st("stage.revealPptx")} onPress={() => props.onOpenPptx(true)}>
                <UiIcon name="folder-open" size={14} color={palette().inkMuted} />
              </V2Button>
            </If>
            <If when={Boolean(props.onDismiss)}>
              <V2Button testID="slide-notice-dismiss-btn" variant="ghost" size="xs" onPress={props.onDismiss}>{st("export.dismiss")}</V2Button>
            </If>
          </View>
        }
      >
        <If when={warningsExpanded() && warnCount() > 0}>
          <Scroll testID="slide-notice-warnings-list" style={{ maxHeight: 96 }}>
            <View style={{ gap: SPACE.xxs }}>
              <Each of={props.notice.warnings ?? []} key="index">
                {(warn) => <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().warn }}>{warn()}</Text>}
              </Each>
            </View>
          </Scroll>
        </If>
      </InlineBanner>
    </View>
  );
}
