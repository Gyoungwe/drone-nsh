import { Scroll, Text, View, type ViewRef } from "nsh";
import { Input } from "nsh/base";
import { language } from "../../i18n";
import { pathBasename } from "../../lib/format";
import {
  ActionChip,
  EditorialModal,
  InlineBanner,
  V2Button,
} from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { FormattedImportError } from "./bibtex";
import { lt } from "./strings";

export interface LiteratureImportModalProps {
  open: boolean;
  paths: readonly string[];
  query: string;
  category: string;
  quickCategories: readonly string[];
  submitting: boolean;
  error: FormattedImportError | null;
  errorRef: (node: ViewRef | null) => void;
  errorMessageRef: ViewRef | null;
  restoreFocus: () => void;
  onClose: () => void;
  onChoosePaths: (folder: boolean) => void;
  onDropFiles: (uris: readonly string[]) => void;
  onRemovePath: (path: string) => void;
  onClearPaths: () => void;
  onQueryChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onSubmit: () => void;
}

const fileBasename = (filePath: string) => pathBasename(filePath, { stripTrailing: false });

/**
 * Multi-file PDF / DOI / Title Import Modal with explicit file list and zero-swallow error reporting.
 */
export function LiteratureImportModal(props: LiteratureImportModalProps) {
  const zh = () => language() === "zh";

  return (
    <EditorialModal
      open={props.open}
      title={lt("lit.importModalTitle")}
      subtitle={lt("lit.importModalSubtitle")}
      size="md"
      testID="lit-import-modal"
      restoreFocus={props.restoreFocus}
      onClose={props.onClose}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            variant="ghost"
            size="sm"
            testID="lit-import-cancel-btn"
            onPress={props.onClose}
          >
            {lt("lit.importCancel")}
          </V2Button>
          <V2Button
            variant="primary"
            size="sm"
            testID="lit-import-submit-btn"
            disabled={props.submitting}
            onPress={props.onSubmit}
          >
            {props.submitting ? lt("lit.importSubmitting") : lt("lit.importSubmit")}
          </V2Button>
        </View>
      }
    >
      <View
        style={{ gap: 10 }}
        onFileDrop={(event) => {
          props.onDropFiles(event.uris);
        }}
      >
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: SPACE.mdOptical,
            padding: SPACE.lg,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
          }}
        >
          <V2Button
            size="sm"
            variant="secondary"
            testID="lit-pick-pdf"
            onPress={() => props.onChoosePaths(false)}
          >
            {zh() ? "选择 PDF" : "Select PDFs"}
          </V2Button>
          <V2Button
            size="sm"
            variant="secondary"
            testID="lit-pick-folder"
            onPress={() => props.onChoosePaths(true)}
          >
            {zh() ? "选择文件夹" : "Select folder"}
          </V2Button>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkMuted }}>
            {props.paths.length
              ? `${props.paths.length}${zh() ? " 项已选择" : " selected"}`
              : zh()
                ? "或拖放 PDF 文件到这里"
                : "or drop PDF files here"}
          </Text>
        </View>

        {/* Explicit Multi-file Selection List */}
        <If when={props.paths.length > 0}>
          <View
            testID="lit-import-selected-list"
            style={{
              gap: 6,
              padding: 10,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkMuted }}>
                {lt("lit.importSelectedFiles", { count: props.paths.length })}
              </Text>
              <V2Button
                variant="ghost"
                size="xs"
                testID="lit-import-clear-paths"
                onPress={props.onClearPaths}
              >
                {lt("lit.importClearSelected")}
              </V2Button>
            </View>
            <Scroll style={{ maxHeight: 112 }} contentStyle={{ gap: 4 }}>
              <Each of={props.paths} key={(item) => item}>
                {(item, idx) => (
                  <View
                    testID={`lit-import-file-item-${idx()}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingHorizontal: SPACE.sm,
                      paddingVertical: SPACE.smOptical,
                      borderRadius: RADIUS.tag,
                      backgroundColor: palette().surface,
                      borderWidth: 1,
                      borderColor: palette().border,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          fontWeight: "600",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {fileBasename(item())}
                      </Text>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.dense,
                          color: palette().inkSubtle,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item()}
                      </Text>
                    </View>
                    <V2Button
                      variant="ghost"
                      size="xs"
                      testID={`lit-import-remove-${idx()}`}
                      onPress={() => props.onRemovePath(item())}
                    >
                      ×
                    </V2Button>
                  </View>
                )}
              </Each>
            </Scroll>
          </View>
        </If>

        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {lt("lit.importQueryLabel")}
          </Text>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="lit-import-query-input"
            accessibilityDescribedBy={props.error ? props.errorMessageRef : null}
            value={props.query}
            placeholder={lt("lit.importQueryPlaceholder")}
            onChange={(e) => props.onQueryChange(e.value)}
            onSubmit={props.onSubmit}
            style={fieldStyle()}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {lt("lit.importCategoryLabel")}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Each of={props.quickCategories} key={(cat) => cat}>
              {(cat) => (
                <ActionChip
                  testID={`lit-import-cat-${cat()}`}
                  label={cat()}
                  onPress={() => props.onCategoryChange(cat())}
                />
              )}
            </Each>
          </View>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="lit-import-category-input"
            accessibilityDescribedBy={props.error ? props.errorMessageRef : null}
            value={props.category}
            placeholder={lt("lit.importCategoryPlaceholder")}
            onChange={(e) => props.onCategoryChange(e.value)}
            style={fieldStyle({ density: "compact" })}
          />
        </View>

        {/* Zero-Swallow Error Banner with Secondary Host Reason */}
        <If when={props.error !== null}>
          <InlineBanner
            tone="err"
            title={lt("lit.importModalTitle")}
            bannerRef={props.errorRef}
            testID="lit-import-error"
          >
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, lineHeight: 18 }}>
                {props.error?.summary ?? ""}
              </Text>
              <If when={Boolean(props.error?.detail)}>
                <Text
                  testID="lit-import-error-detail"
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontFamily: "Menlo",
                    color: palette().inkMuted,
                    lineHeight: 16,
                  }}
                >
                  {props.error?.detail ?? ""}
                </Text>
              </If>
            </View>
          </InlineBanner>
        </If>
      </View>
    </EditorialModal>
  );
}
