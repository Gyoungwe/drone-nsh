import { List, View } from "nsh";
import { Input } from "nsh/base";
import type { ModelInfo } from "../../client";
import { modelRef } from "../../client/model-options";
import {
  ActionChip,
  Checkbox,
  fieldStyle, inputFocusStyle,
  MetaTag,
  Switch,
  V2Button,
} from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { formatContextWindow } from "./helpers";
import { settingsT } from "./strings";

/** Threshold above which an expanded provider's model list switches to native `<List>` virtualization. */
export const VIRTUAL_MODEL_LIST_THRESHOLD = 30;

const CONTEXT_PRESETS = [
  { id: "128k", label: "128K", tokens: 128_000 },
  { id: "200k", label: "200K", tokens: 200_000 },
  { id: "1m", label: "1M", tokens: 1_000_000 },
] as const;

export function shouldVirtualizeProviderModels(count: number): boolean {
  return count > VIRTUAL_MODEL_LIST_THRESHOLD;
}

export interface ProviderModelVirtualListProps {
  readonly providerId: string;
  readonly models: readonly ModelInfo[];
  readonly editingModelRef: () => string | null;
  readonly ctxDraft: () => string;
  readonly visionDraft: () => boolean;
  readonly savingModel: () => boolean;
  readonly onToggleModel: (model: ModelInfo) => void;
  readonly onOpenModelEditor: (model: ModelInfo) => void;
  readonly onCtxDraftChange: (value: string) => void;
  readonly onVisionDraftChange: (value: boolean) => void;
  readonly onCancelEdit: () => void;
  readonly onSaveModelConfig: (model: ModelInfo) => void;
}

/**
 * Renders an expanded provider's model list.
 * Uses NSH native virtualized `<List>` whenever the provider exposes > 30 models
 * so large catalogs (e.g. 200+ models) stay viewport-bounded without creating hundreds of NSViews.
 */
export function ProviderModelVirtualList(props: ProviderModelVirtualListProps) {
  const virtualized = () => shouldVirtualizeProviderModels(props.models.length);

  const renderModelRow = (m: () => ModelInfo) => {
    const ref = () => modelRef(m());
    const isEnabled = () => m().enabled === true;
    const isEditing = () => props.editingModelRef() === ref();

    return (
      <View style={{ gap: 6 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            paddingVertical: 6,
            paddingHorizontal: 10,
            borderRadius: RADIUS.control,
            backgroundColor: isEnabled() ? palette().surface : palette().surfaceSubtle,
            borderWidth: 1,
            borderColor: isEnabled() ? palette().borderStrong : palette().border,
          }}
        >
          <Checkbox
            testID={`settings-model-toggle-${m().id}`}
            checked={isEnabled()}
            label={m().label}
            onCheckedChange={() => props.onToggleModel(m())}
          />

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={Boolean(m().supportsVision)}>
              <MetaTag tone="accent">{settingsT("visionBadge")}</MetaTag>
            </If>
            <MetaTag
              testID={`settings-model-ctx-${m().id}`}
              onPress={() => props.onOpenModelEditor(m())}
            >
              {settingsT("contextWindow", { window: formatContextWindow(m().contextWindow) })}
            </MetaTag>
          </View>
        </View>

        {/* Inline Context Window + Vision Editor */}
        <If when={isEditing()}>
          <View
            testID={`settings-model-editor-${m().id}`}
            style={{
              padding: 10,
              borderRadius: RADIUS.control,
              backgroundColor: palette().surfaceSubtle,
              borderWidth: 1,
              borderColor: palette().border,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
              <Each of={CONTEXT_PRESETS} key={(p) => p.id}>
                {(preset) => (
                  <ActionChip
                    testID={`settings-ctx-preset-${preset().id}`}
                    label={preset().label}
                    active={props.ctxDraft().trim() === String(preset().tokens)}
                    onPress={() => props.onCtxDraftChange(String(preset().tokens))}
                  />
                )}
              </Each>
              <Input focusVisibleStyle={inputFocusStyle()}
                testID={`settings-ctx-input-${m().id}`}
                accessibilityLabel={settingsT("contextWindowLabel")}
                value={props.ctxDraft()}
                onChange={(e) => props.onCtxDraftChange(e.value)}
                style={{ ...fieldStyle({ density: "compact", tone: "surface" }), width: 120 }}
              />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <Switch
                testID={`settings-vision-switch-${m().id}`}
                checked={props.visionDraft()}
                onCheckedChange={(v) => props.onVisionDraftChange(v)}
                label={settingsT("visionToggleLabel")}
              />
              <View style={{ flexDirection: "row", gap: 6 }}>
                <V2Button
                  variant="ghost"
                  size="xs"
                  onPress={props.onCancelEdit}
                >
                  {settingsT("cancelButton")}
                </V2Button>
                <V2Button
                  testID={`settings-model-save-${m().id}`}
                  variant="primary"
                  size="xs"
                  disabled={props.savingModel()}
                  onPress={() => props.onSaveModelConfig(m())}
                >
                  {settingsT("saveButton")}
                </V2Button>
              </View>
            </View>
          </View>
        </If>
      </View>
    );
  };

  return (
    <View testID={`provider-models-list-${props.providerId}`} style={{ gap: 6, paddingLeft: 2 }}>
      <If when={virtualized()}>
        <List
          testID={`provider-models-virtual-list-${props.providerId}`}
          each={props.models}
          keyExtractor={(m) => modelRef(m)}
          estimatedItemSize={44}
          style={{ height: 380 }}
          contentStyle={{ gap: 6, paddingVertical: 2 }}
        >
          {(m) => renderModelRow(m)}
        </List>
      </If>
      <If when={!virtualized()}>
        <Each of={props.models} key={(m) => modelRef(m)}>
          {(m) => renderModelRow(m)}
        </Each>
      </If>
    </View>
  );
}
