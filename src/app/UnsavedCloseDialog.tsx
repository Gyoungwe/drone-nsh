import { signal, Text, View } from "nsh";
import { language } from "../i18n";
import { EditorialModal, type EditorialModalAction } from "../primitives";
import { palette, RADIUS, scaledFontSize } from "../theme";

export type PanelSaveHandler = () => Promise<boolean> | boolean;

const panelSaveHandlers = new Map<string, PanelSaveHandler>();

/** Register an async save callback for a panel key (used by "Save & Close" on unsaved dirty panels). */
export function registerPanelSaveHandler(panelKey: string, handler: PanelSaveHandler): () => void {
  panelSaveHandlers.set(panelKey, handler);
  return () => {
    if (panelSaveHandlers.get(panelKey) === handler) {
      panelSaveHandlers.delete(panelKey);
    }
  };
}

/** Attempt to save all specified dirty panels. Fails closed if any dirty panel lacks a handler or fails to save. */
export async function saveDirtyPanels(panelKeys: readonly string[]): Promise<boolean> {
  for (const key of panelKeys) {
    const handler = panelSaveHandlers.get(key);
    if (!handler) return false;
    try {
      const ok = await handler();
      if (!ok) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** Clear all registered save handlers (for test isolation). */
export function clearPanelSaveHandlersForTests(): void {
  panelSaveHandlers.clear();
}

export interface UnsavedCloseDialogProps {
  readonly open: boolean;
  readonly dirtyPanelLabels: readonly string[];
  readonly scope?: "window" | "panel" | "app";
  readonly action?: "close" | "dock-back";
  readonly onSaveAndClose: () => Promise<void> | void;
  readonly onDiscardAndClose: () => void;
  readonly onCancel: () => void;
  readonly testID?: string;
}

/**
 * Orca `#67551` 3-choice unsaved-changes guard modal:
 * Save & Close / Discard & Close / Cancel — never silently drops edits.
 */
export function UnsavedCloseDialog(props: UnsavedCloseDialogProps) {
  const saving = signal(false);
  const isZh = () => language() === "zh";

  const isDockBack = () => props.action === "dock-back";
  const title = () => {
    if (isDockBack()) return isZh() ? "归位前有未保存的更改" : "Unsaved Changes Before Docking Back";
    if (props.scope === "app") return isZh() ? "退出前有未保存的更改" : "Unsaved Changes Before Quitting";
    if (props.scope === "panel") return isZh() ? "关闭前有未保存的更改" : "Unsaved Changes in Panel";
    return isZh() ? "副窗有未保存的更改" : "Unsaved Changes in Window";
  };

  const subtitle = () =>
    isDockBack()
      ? (isZh()
        ? "以下面板包含尚未保存的编辑内容。请先保存再归位、放弃改动归位或取消："
        : "The following panels have unsaved edits. Save before docking back, discard changes, or cancel:")
      : (isZh()
        ? "以下面板包含尚未保存的编辑内容。请选择保存、放弃改动或取消关闭："
        : "The following panels have unsaved edits. Save them, discard changes, or cancel:");

  const handleSave = async () => {
    if (saving()) return;
    saving.set(true);
    try {
      await props.onSaveAndClose();
    } finally {
      saving.set(false);
    }
  };

  const actions = (): readonly EditorialModalAction[] => [
    {
      id: "unsaved-cancel",
      label: isZh() ? "取消" : "Cancel",
      variant: "secondary",
      disabled: saving(),
      onPress: props.onCancel,
    },
    {
      id: "unsaved-discard",
      label: isDockBack()
        ? (isZh() ? "放弃改动归位" : "Discard & Dock Back")
        : (isZh() ? "放弃改动关闭" : "Discard & Close"),
      variant: "destructive",
      disabled: saving(),
      onPress: props.onDiscardAndClose,
    },
    {
      id: "unsaved-save",
      label: saving()
        ? (isZh() ? "正在保存…" : "Saving…")
        : isDockBack()
          ? (isZh() ? "保存并归位" : "Save & Dock Back")
          : (isZh() ? "保存并关闭" : "Save & Close"),
      variant: "primary",
      disabled: saving(),
      onPress: () => void handleSave(),
    },
  ];

  return (
    <EditorialModal
      testID={props.testID ?? "unsaved-close-dialog"}
      open={props.open}
      title={title()}
      subtitle={subtitle()}
      tone="danger"
      size="sm"
      closeOnBackdropClick={false}
      closeOnEscape={true}
      onClose={props.onCancel}
      actions={actions()}
    >
      <View
        style={{
          gap: 6,
          padding: 10,
          borderRadius: RADIUS.control,
          backgroundColor: palette().surfaceSubtle,
          borderWidth: 1,
          borderColor: palette().border,
        }}
      >
        <Each of={props.dirtyPanelLabels} key={(item) => item}>
          {(label) => (
            <Text style={{ fontSize: scaledFontSize(12.5), color: palette().ink }}>
              {`• ${label()}`}
            </Text>
          )}
        </Each>
      </View>
    </EditorialModal>
  );
}
