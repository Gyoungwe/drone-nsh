import { Scroll, Text, View } from "nsh";
import type { LiteratureRecord } from "../../client";
import {
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { LazyArtifactWebView } from "./LazyArtifactWebView";
import { verificationLabel, verificationTone } from "./LiteratureTable";
import { lt } from "./strings";

export type AbstractViewMode = "zh" | "en" | "bilingual";

export interface LiteratureDetailPaneProps {
  paper: LiteratureRecord | null;
  loading?: boolean;
  abstractMode: AbstractViewMode;
  previewOpen: boolean;
  previewUrl: string | null;
  previewLoading?: boolean;
  previewError?: string | null;
  onAbstractModeChange: (mode: AbstractViewMode) => void;
  onOpenPreview: (paper: LiteratureRecord) => void;
  onClosePreview: () => void;
  onAskDroneAboutPaper?: (paper: LiteratureRecord) => void;
  testID?: string;
}

/**
 * Right detail pane for an inspected paper:
 * Metadata + DOI verification note + bilingual abstract switcher + zero-idle LazyArtifactWebView.
 */
export function LiteratureDetailPane(props: LiteratureDetailPaneProps) {
  const showZh = () => props.abstractMode === "zh" || props.abstractMode === "bilingual";
  const showEn = () => props.abstractMode === "en" || props.abstractMode === "bilingual";

  const verificationDescription = (paper: LiteratureRecord): string => {
    if (paper.verification === "verified") return lt("lit.verifyVerified");
    if (paper.verification === "conflict") return lt("lit.verifyConflict");
    return lt("lit.verifyPending");
  };

  const openPreviewLabel = (paper: LiteratureRecord): string =>
    paper.previewKind === "pdf" ? lt("lit.btnOpenPdf") : lt("lit.btnOpenHtml");

  return (
    <View
      testID={props.testID ?? "literature-detail-pane"}
      style={{
        flex: 1,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 16,
      }}
    >
      <If when={props.loading}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {lt("lit.loading")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.paper === null}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {lt("lit.emptySelection")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.paper !== null}>
        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14 }}>
          {/* Title & Meta */}
          <View style={{ gap: 6 }}>
            <Text
              testID="lit-detail-title"
              style={{
                fontSize: TYPOGRAPHY.fontSize.lg,
                fontWeight: "600",
                color: palette().ink,
                lineHeight: 22,
              }}
            >
              {props.paper?.title ?? ""}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
              {props.paper?.authors ?? ""}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <MetaTag>{props.paper?.journal ?? ""}</MetaTag>
              <MetaTag>{String(props.paper?.year ?? "")}</MetaTag>
              <MetaTag>{`DOI: ${props.paper?.doi ?? ""}`}</MetaTag>
              <MetaTag tone="accent">
                {(props.paper?.previewKind ?? "pdf").toUpperCase()}
              </MetaTag>
            </View>
          </View>

          {/* DOI Verification Status */}
          <View style={{ gap: 8 }}>
            <StatusChip
              tone={verificationTone(props.paper?.verification ?? "pending")}
              testID="lit-detail-verification"
            >
              {verificationLabel(props.paper?.verification ?? "pending")}
            </StatusChip>
            <If when={props.paper?.verification === "conflict"}>
              <InlineBanner tone="warn" title={lt("lit.verifyTitleConflict")}>
                {props.paper ? verificationDescription(props.paper) : ""}
              </InlineBanner>
            </If>
            <If when={props.paper?.verification === "pending"}>
              <InlineBanner tone="info" title={lt("lit.verifyTitlePending")}>
                {props.paper ? verificationDescription(props.paper) : ""}
              </InlineBanner>
            </If>
            <If when={props.paper?.verification === "verified"}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {props.paper ? verificationDescription(props.paper) : ""}
              </Text>
            </If>
          </View>

          {/* Action Row */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <V2Button
              variant="primary"
              size="sm"
              testID="lit-open-preview-btn"
              onPress={() => {
                if (props.paper) props.onOpenPreview(props.paper);
              }}
            >
              {props.paper ? openPreviewLabel(props.paper) : lt("lit.btnOpenPdf")}
            </V2Button>

            <If when={Boolean(props.onAskDroneAboutPaper)}>
              <V2Button
                variant="secondary"
                size="sm"
                testID="lit-ask-drone-btn"
                onPress={() => {
                  if (props.paper) props.onAskDroneAboutPaper?.(props.paper);
                }}
              >
                {lt("lit.btnAskDrone")}
              </V2Button>
            </If>
          </View>

          {/* Bilingual Abstract Switcher */}
          <View
            style={{
              gap: 10,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
            <Segmented<AbstractViewMode>
              testID="lit-abstract-segmented"
              label={lt("lit.abstractLabel")}
              size="sm"
              value={props.abstractMode}
              onChange={props.onAbstractModeChange}
              options={[
                { value: "zh", label: lt("lit.abstractZh") },
                { value: "en", label: lt("lit.abstractEn") },
                { value: "bilingual", label: lt("lit.abstractBilingual") },
              ]}
            />

            <View
              style={{
                flexDirection: props.abstractMode === "bilingual" ? "row" : "column",
                gap: 10,
              }}
            >
              <If when={showZh()}>
                <View
                  testID="lit-abstract-zh-box"
                  style={{
                    flex: 1,
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                    padding: 12,
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: "600",
                      color: palette().inkSubtle,
                    }}
                  >
                    {lt("lit.zhHeading")}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      color: palette().ink,
                      lineHeight: 20,
                    }}
                  >
                    {props.paper?.abstractZh ?? ""}
                  </Text>
                </View>
              </If>

              <If when={showEn()}>
                <View
                  testID="lit-abstract-en-box"
                  style={{
                    flex: 1,
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                    padding: 12,
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: "600",
                      color: palette().inkSubtle,
                    }}
                  >
                    {lt("lit.enHeading")}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      color: palette().ink,
                      lineHeight: 20,
                    }}
                  >
                    {props.paper?.abstractEn ?? ""}
                  </Text>
                </View>
              </If>
            </View>
          </View>

          {/* Zero-Idle Lazy WebView Artifact Host */}
          <LazyArtifactWebView
            open={props.previewOpen}
            url={props.previewUrl}
            title={props.paper?.title}
            kind={props.paper?.previewKind ?? "pdf"}
            loading={props.previewLoading}
            error={props.previewError}
            openButtonLabel={props.paper ? openPreviewLabel(props.paper) : undefined}
            onOpen={() => {
              if (props.paper) props.onOpenPreview(props.paper);
            }}
            onClose={props.onClosePreview}
            testID="lazy-artifact-webview"
          />
        </Scroll>
      </If>
    </View>
  );
}
