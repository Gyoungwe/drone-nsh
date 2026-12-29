import { Text, View } from "nsh";
import { ProviderLogo, Select } from "../../primitives";
import { palette, SPACE } from "../../theme";
import { ct } from "./strings";

export interface ComposerModelOption {
  readonly value: string;
  readonly label: string;
  readonly group?: string;
}

export interface ComposerModelSelectProps {
  readonly home: boolean;
  readonly value: string;
  readonly options: readonly ComposerModelOption[];
  readonly maxTriggerWidth?: number;
  readonly onChange: (value: string) => void;
}

export function ComposerModelSelect(props: ComposerModelSelectProps) {
  return (
    <Select
      testID={props.home ? "composer-model-select" : "conversation-model-select"}
      label={ct("conv.modelLabel")}
      size="sm"
      fitContent={true}
      maxTriggerWidth={props.maxTriggerWidth ?? 260}
      triggerHeight={30}
      value={props.value}
      placeholder="暂无可用模型"
      disabled={!props.options.length}
      options={props.options}
      renderLeading={(opt) =>
        opt ? (
          <ProviderLogo
            providerId={opt.value}
            name={opt.group ?? opt.label}
            size={16}
            testID={props.home ? "composer-model-logo" : "conversation-model-logo"}
          />
        ) : null
      }
      renderItem={(opt) => (
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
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
      onChange={props.onChange}
    />
  );
}
