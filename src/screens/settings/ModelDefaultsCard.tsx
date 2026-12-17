import { Text, View } from "nsh";
import { ProviderLogo, Select, type SelectOption } from "../../primitives";
import { palette } from "../../theme";
import { SettingsSectionCard } from "./SettingsSectionCard";
import { settingsT } from "./strings";
import { iaT } from "./strings-ia";

export interface ModelDefaultsCardProps {
  readonly options: SelectOption[];
  readonly defaultValue: string | null;
  readonly translationValue: string | null;
  readonly onDefaultChange: (ref: string) => void;
  readonly onTranslationChange: (ref: string) => void;
}

/** Default chat model and literature translation model, picked from enabled models only. */
export function ModelDefaultsCard(props: ModelDefaultsCardProps) {
  return (
    <SettingsSectionCard
      testID="settings-models-defaults-card"
      title={iaT("modelsDefaultsTitle")}
      subtitle={settingsT("modelSelectionHint")}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
            {settingsT("modelLabel")}
          </Text>
          <If when={props.options.length > 0}>
            <Select
              testID="settings-default-model-select"
              label={settingsT("modelLabel")}
              placeholder={settingsT("modelPlaceholder")}
              size="sm"
              triggerWidth={240}
              value={props.defaultValue}
              options={props.options}
              renderLeading={(opt) =>
                opt ? <ProviderLogo providerId={opt.value} name={opt.group ?? opt.label} size={16} /> : null
              }
              renderItem={(opt) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}>
                  <ProviderLogo providerId={opt.value} name={opt.group ?? opt.label} size={16} />
                  <Text
                    style={{
                      fontSize: 13,
                      color: palette().ink,
                      flexShrink: 1,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {opt.label}
                  </Text>
                </View>
              )}
              onChange={props.onDefaultChange}
            />
          </If>
          <If when={props.options.length === 0}>
            <Text testID="settings-default-model-empty" style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("modelEmptyHint")}
            </Text>
          </If>
        </View>

        <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
            {settingsT("translationModelLabel")}
          </Text>
          <If when={props.options.length > 0}>
            <Select
              testID="settings-translation-model-select"
              label={settingsT("translationModelLabel")}
              placeholder={settingsT("modelPlaceholder")}
              size="sm"
              triggerWidth={240}
              value={props.translationValue}
              options={props.options}
              renderLeading={(opt) =>
                opt ? <ProviderLogo providerId={opt.value} name={opt.group ?? opt.label} size={16} /> : null
              }
              renderItem={(opt) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}>
                  <ProviderLogo providerId={opt.value} name={opt.group ?? opt.label} size={16} />
                  <Text
                    style={{
                      fontSize: 13,
                      color: palette().ink,
                      flexShrink: 1,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {opt.label}
                  </Text>
                </View>
              )}
              onChange={props.onTranslationChange}
            />
          </If>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("translationModelDesc")}
          </Text>
        </View>
      </View>
    </SettingsSectionCard>
  );
}
