import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { Text, View, type ViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import type { KnowledgeVaultInfo } from "../../client";
import { language } from "../../i18n";
import {
  EditorialModal,
  InlineBanner,
  InlineCount,
  MetaTag,
  Segmented,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { kt } from "./strings";

export type TidyMode = "auto-fix" | "check-only";

export interface KnowledgeModalsProps {
  // Modal 1: Create New Note
  createNoteOpen: boolean;
  onCloseCreateNote: () => void;
  restoreCreateFocus: () => void;
  newNotePath: string;
  onNewNotePathChange: (val: string) => void;
  newNoteTitle: string;
  onNewNoteTitleChange: (val: string) => void;
  newNoteTags: string;
  onNewNoteTagsChange: (val: string) => void;
  newNoteContent: string;
  onNewNoteContentChange: (val: string) => void;
  newNoteError: string | null;
  noteErrorRef: ViewRef | null;
  onNoteErrorRef: (node: ViewRef | null) => void;
  creatingNote: boolean;
  onSubmitCreateNote: () => void;

  // Modal 2: Bind / Switch Vault
  vaultModalOpen: boolean;
  onCloseVaultModal: () => void;
  restoreVaultFocus: () => void;
  vaults: readonly KnowledgeVaultInfo[];
  bindVaultName: string;
  onBindVaultNameChange: (val: string) => void;
  bindVaultPath: string;
  onBindVaultPathChange: (val: string) => void;
  bindVaultError: string | null;
  vaultErrorRef: ViewRef | null;
  onVaultErrorRef: (node: ViewRef | null) => void;
  bindingVault: boolean;
  pickingVaultFolder: boolean;
  onPickVaultFolder?: () => void;
  onSwitchVault: (vault: KnowledgeVaultInfo) => void;
  onSubmitBindVault: () => void;

  // Modal 3: Post-Bind Tidy Prompt
  tidyPromptOpen: boolean;
  onCloseTidyPrompt: () => void;
  newlyBoundVault: KnowledgeVaultInfo | null;
  tidyMode: TidyMode;
  onTidyModeChange: (mode: TidyMode) => void;
  tidyRunning: boolean;
  onConfirmRunTidy: () => void;
}

export function KnowledgeModals(props: KnowledgeModalsProps) {
  const isZh = () => language() === "zh";

  return (
    <View>
      {/* Modal 1: Create New Note */}
      <EditorialModal
        open={props.createNoteOpen}
        testID="knowledge-create-note-modal"
        restoreFocus={props.restoreCreateFocus}
        title={kt("kb.newNoteModalTitle")}
        subtitle={kt("kb.newNoteModalSub")}
        onClose={props.onCloseCreateNote}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="knowledge-new-note-cancel-btn"
              variant="ghost"
              size="sm"
              disabled={props.creatingNote}
              onPress={props.onCloseCreateNote}
            >
              {kt("kb.cancel")}
            </V2Button>
            <V2Button
              testID="knowledge-new-note-submit-btn"
              variant="primary"
              size="sm"
              disabled={props.creatingNote}
              busy={props.creatingNote}
              onPress={props.onSubmitCreateNote}
            >
              {isZh() ? "创建并打开" : "Create Note"}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <If when={props.newNoteError !== null}>
            <InlineBanner
              bannerRef={props.onNoteErrorRef}
              testID="knowledge-new-note-error"
              tone="err"
              title={props.newNoteError ?? ""}
            />
          </If>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "相对路径（含 .md）" : "Relative Path (.md)"}
            </Text>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="knowledge-new-note-path-input"
              accessibilityDescribedBy={props.newNoteError ? props.noteErrorRef : null}
              value={props.newNotePath}
              placeholder="findings/spatial-qc-summary.md"
              onChange={(e) => props.onNewNotePathChange(e.value)}
              style={{ ...fieldStyle(), fontFamily: "monospace" }}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "笔记标题" : "Note Title"}
            </Text>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="knowledge-new-note-title-input"
              value={props.newNoteTitle}
              placeholder={isZh() ? "例如：空间转录组质控阈值记录" : "e.g. Spatial QC Thresholds"}
              onChange={(e) => props.onNewNoteTitleChange(e.value)}
              style={fieldStyle()}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "标签（逗号分隔，可选）" : "Tags (comma-separated, optional)"}
            </Text>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="knowledge-new-note-tags-input"
              value={props.newNoteTags}
              placeholder={isZh() ? "空间转录组, QC" : "spatial, qc"}
              onChange={(e) => props.onNewNoteTagsChange(e.value)}
              style={fieldStyle({ density: "compact" })}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "初始正文（可选）" : "Initial Content (optional)"}
            </Text>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="knowledge-new-note-content-input"
              multiline={true}
              value={props.newNoteContent}
              placeholder={isZh() ? "支持 Markdown 与公式…" : "Markdown content…"}
              onChange={(e) => props.onNewNoteContentChange(e.value)}
              style={{ ...fieldStyle({ multiline: true }), minHeight: 72 }}
            />
          </View>
        </View>
      </EditorialModal>

      {/* Modal 2: Bind / Switch Vault */}
      <EditorialModal
        open={props.vaultModalOpen}
        testID="knowledge-vault-modal"
        restoreFocus={props.restoreVaultFocus}
        title={kt("kb.vaultModalTitle")}
        subtitle={kt("kb.vaultModalSub")}
        onClose={props.onCloseVaultModal}
      >
        <View style={{ gap: 12 }}>
          <If when={props.bindVaultError !== null}>
            <InlineBanner
              bannerRef={props.onVaultErrorRef}
              testID="knowledge-vault-error"
              tone="err"
              title={props.bindVaultError ?? ""}
            />
          </If>

          {/* Existing Vaults */}
          <If when={props.vaults.length > 0}>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                {isZh() ? "已有知识库" : "Available Knowledge Bases"}
              </Text>
              <Each of={props.vaults} key={(v) => v.id}>
                {(vault) => (
                  <Button
                    testID={`knowledge-vault-item-${vault().id}`}
                    selected={vault().active}
                    onPress={() => props.onSwitchVault(vault())}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: 10,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: vault().active ? palette().borderStrong : palette().border,
                      backgroundColor: vault().active ? palette().surfaceHover : palette().canvas,
                      gap: 8,
                    }}
                  >
                    <View style={{ gap: 2, flex: 1, minWidth: 0 }}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontWeight: "600",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {vault().name}
                      </Text>
                      <Text
                        style={{
                          fontSize: 11,
                          fontFamily: "monospace",
                          color: palette().inkSubtle,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {vault().path}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <InlineCount count={vault().noteCount} />
                      <If when={vault().active}>
                        <MetaTag tone="accent">{isZh() ? "当前" : "Active"}</MetaTag>
                      </If>
                    </View>
                  </Button>
                )}
              </Each>
            </View>
          </If>

          {/* Add Knowledge Base Folder Form */}
          <View
            style={{
              paddingTop: props.vaults.length > 0 ? 10 : 0,
              borderTopWidth: props.vaults.length > 0 ? 1 : 0,
              borderTopColor: palette().border,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
              {isZh() ? "添加知识库目录" : "Add Knowledge Base Folder"}
            </Text>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="knowledge-vault-name-input"
              accessibilityDescribedBy={props.bindVaultError ? props.vaultErrorRef : null}
              value={props.bindVaultName}
              placeholder={isZh() ? "知识库名称（例如：空间组学知识库）" : "Knowledge base name…"}
              onChange={(e) => props.onBindVaultNameChange(e.value)}
              style={fieldStyle()}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Input focusVisibleStyle={inputFocusStyle()}
                testID="knowledge-vault-path-input"
                accessibilityDescribedBy={props.bindVaultError ? props.vaultErrorRef : null}
                value={props.bindVaultPath}
                placeholder="/research/spatial-omics-kb"
                onChange={(e) => props.onBindVaultPathChange(e.value)}
                style={{ ...fieldStyle(), fontFamily: "monospace", flex: 1 }}
              />
              <If when={Boolean(props.onPickVaultFolder)}>
                <V2Button
                  testID="knowledge-vault-pick-btn"
                  variant="secondary"
                  size="sm"
                  disabled={props.pickingVaultFolder || props.bindingVault}
                  busy={props.pickingVaultFolder}
                  onPress={() => props.onPickVaultFolder?.()}
                >
                  {kt("kb.pickFolder")}
                </V2Button>
              </If>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <V2Button
                testID="knowledge-vault-cancel-btn"
                variant="ghost"
                size="sm"
                onPress={props.onCloseVaultModal}
              >
                {isZh() ? "关闭" : "Close"}
              </V2Button>
              <V2Button
                testID="knowledge-vault-bind-btn"
                variant="primary"
                size="sm"
                disabled={props.bindingVault}
                busy={props.bindingVault}
                onPress={props.onSubmitBindVault}
              >
                {kt("kb.bindAndSwitch")}
              </V2Button>
            </View>
          </View>
        </View>
      </EditorialModal>

      {/* Modal 3: Post-Bind Tidy Prompt */}
      <EditorialModal
        open={props.tidyPromptOpen}
        testID="knowledge-tidy-prompt-modal"
        restoreFocus={props.restoreVaultFocus}
        title={kt("kb.tidyPromptTitle")}
        subtitle={
          props.newlyBoundVault
            ? `${props.newlyBoundVault.name} (${props.newlyBoundVault.path}) · ${kt("kb.tidyPromptSub")}`
            : kt("kb.tidyPromptSub")
        }
        onClose={props.onCloseTidyPrompt}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="knowledge-tidy-prompt-skip-btn"
              variant="ghost"
              size="sm"
              onPress={props.onCloseTidyPrompt}
            >
              {kt("kb.tidyPromptSkip")}
            </V2Button>
            <V2Button
              testID="knowledge-tidy-prompt-run-btn"
              variant="primary"
              size="sm"
              disabled={props.tidyRunning}
              busy={props.tidyRunning}
              onPress={props.onConfirmRunTidy}
            >
              {kt("kb.tidyPromptRun")}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {isZh() ? "选择整理方式" : "Select Tidy Mode"}
          </Text>
          <Segmented<TidyMode>
            testID="knowledge-tidy-mode-segmented"
            size="sm"
            label={isZh() ? "整理方式" : "Tidy mode"}
            value={props.tidyMode}
            onChange={props.onTidyModeChange}
            options={[
              { value: "auto-fix", label: kt("kb.tidyModeAuto") },
              { value: "check-only", label: kt("kb.tidyModeCheck") },
            ]}
          />
        </View>
      </EditorialModal>
    </View>
  );
}
