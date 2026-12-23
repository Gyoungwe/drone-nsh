import { signal, View } from "nsh";
import { language } from "../../i18n";
import { menuSeparatorStyle, PopoverCard, V2Button } from "../../primitives";
import { lt } from "./strings";

export interface DetailActionMenuProps {
  readonly localPdf: boolean;
  readonly hasDoi: boolean;
  readonly canAskSession: boolean;
  readonly canSaveToVault: boolean;
  readonly savingVault: boolean;
  readonly canEdit: boolean;
  readonly editing: boolean;
  readonly canDelete: boolean;
  readonly confirmDelete: boolean;
  readonly onOpenPdf: () => void;
  readonly onOpenBrowser: () => void;
  readonly onAskDrone: () => void;
  readonly onSaveToVault: () => void;
  readonly onAskCurrentSession: () => void;
  readonly onAskNewSession: () => void;
  readonly onCopyBibtex: () => void;
  readonly onCopyDoi: () => void;
  readonly onEditMeta: () => void;
  readonly onRequestDelete: () => void;
  readonly testID?: string;
}

/**
 * Single-row 36px editorial action bar for LiteratureDetailPane:
 * - 1 solid primary CTA ("阅读 PDF" when local PDF exists, otherwise "文献问答")
 * - 2 lightweight secondary buttons ("文献问答"/"打开原文", "沉淀为笔记")
 * - 1 "⋯" more popover menu housing session bridge, BibTeX/DOI copy, edit, and red delete.
 */
export function DetailActionMenu(props: DetailActionMenuProps) {
  const menuOpen = signal<boolean>(false);
  const zh = () => language() === "zh";

  const runAndClose = (fn: () => void) => {
    menuOpen.set(false);
    fn();
  };

  return (
    <View
      testID={props.testID ?? "lit-detail-action-bar"}
      style={{
        minHeight: 36,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
      }}
    >
      {/* 1. Sole Solid Primary CTA (T13) */}
      <If when={props.localPdf}>
        <V2Button
          variant="primary"
          size="sm"
          testID="lit-open-preview-btn"
          onPress={props.onOpenPdf}
        >
          {zh() ? "阅读 PDF" : "Read PDF"}
        </V2Button>
      </If>
      <If when={!props.localPdf}>
        <V2Button
          variant="primary"
          size="sm"
          testID="lit-ask-drone-btn"
          onPress={props.onAskDrone}
        >
          {zh() ? "文献问答" : "Ask Paper"}
        </V2Button>
      </If>

      {/* 2. Two Lightweight Secondary Actions */}
      <If when={props.localPdf}>
        <V2Button
          variant="ghost"
          size="sm"
          testID="lit-ask-drone-btn"
          onPress={props.onAskDrone}
        >
          {zh() ? "文献问答" : "Ask Paper"}
        </V2Button>
      </If>
      <If when={!props.localPdf}>
        <V2Button
          variant="ghost"
          size="sm"
          testID="lit-open-browser-btn"
          onPress={props.onOpenBrowser}
        >
          {zh() ? "打开原文" : "Open Source"}
        </V2Button>
      </If>

      <If when={props.canSaveToVault}>
        <V2Button
          variant="ghost"
          size="sm"
          testID="lit-save-to-vault-btn"
          disabled={props.savingVault}
          onPress={props.onSaveToVault}
        >
          {props.savingVault
            ? lt("lit.savingToVault")
            : zh()
              ? "沉淀为笔记"
              : "Save Note"}
        </V2Button>
      </If>

      {/* 3. Overflow "⋯" Popover Menu */}
      <PopoverCard
        open={menuOpen()}
        onOpenChange={(next) => menuOpen.set(next)}
        placement="bottom"
        testID="lit-detail-more-menu"
        trigger={
          <V2Button
            variant={menuOpen() ? "secondary" : "ghost"}
            size="sm"
            testID="lit-detail-more-trigger"
            accessibilityLabel={zh() ? "更多文献操作" : "More paper actions"}
          >
            ⋯
          </V2Button>
        }
      >
        <View style={{ minWidth: 184, gap: 2 }}>
          <If when={props.canAskSession}>
            <ActionMenuItem
              testID="lit-ask-current-session-btn"
              label={zh() ? "引用到当前会话" : "Reference in Current Chat"}
              onPress={() => runAndClose(props.onAskCurrentSession)}
            />
            <ActionMenuItem
              testID="lit-ask-new-session-btn"
              label={zh() ? "新建文献研究会话" : "New Research Session"}
              onPress={() => runAndClose(props.onAskNewSession)}
            />
            <View style={menuSeparatorStyle()} />
          </If>

          <ActionMenuItem
            testID="lit-copy-bibtex-btn"
            label={lt("lit.btnCopyBibtex")}
            onPress={() => runAndClose(props.onCopyBibtex)}
          />

          <If when={props.hasDoi}>
            <ActionMenuItem
              testID="lit-copy-doi-btn"
              label={lt("lit.btnCopyDoi")}
              onPress={() => runAndClose(props.onCopyDoi)}
            />
          </If>

          <If when={props.canEdit && !props.editing}>
            <ActionMenuItem
              testID="lit-edit-meta-btn"
              label={zh() ? "编辑信息" : "Edit Metadata"}
              onPress={() => runAndClose(props.onEditMeta)}
            />
          </If>

          <If when={props.canDelete && !props.confirmDelete}>
            <View style={menuSeparatorStyle()} />
            <ActionMenuItem
              testID="lit-delete-btn"
              label={zh() ? "删除文献" : "Delete Paper"}
              danger={true}
              onPress={() => runAndClose(props.onRequestDelete)}
            />
          </If>
        </View>
      </PopoverCard>
    </View>
  );
}

function ActionMenuItem(props: {
  readonly testID: string;
  readonly label: string;
  readonly danger?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <V2Button
      variant={props.danger ? "destructive" : "ghost"}
      size="sm"
      testID={props.testID}
      accessibilityLabel={props.label}
      onPress={props.onPress}
    >
      {props.label}
    </V2Button>
  );
}
