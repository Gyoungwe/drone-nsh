import { Text, View } from "nsh";
import type { UpdateCheckInterval, UpdatePreferences, UpdatePreferencesPatch } from "../../client";
import { Select, Switch, type SelectOption } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface UpdatePreferencesRowProps {
  readonly preferences: UpdatePreferences;
  readonly disabled: boolean;
  readonly isZh: boolean;
  readonly onChange: (patch: UpdatePreferencesPatch) => void;
}

export function UpdatePreferencesRow(props: UpdatePreferencesRowProps) {
  const intervalOptions = (): readonly SelectOption[] =>
    props.isZh
      ? [
          { value: "auto", label: "自动 (30分钟)" },
          { value: "hours", label: "每 4 小时" },
          { value: "daily", label: "每天" },
          { value: "manual", label: "手动" },
        ]
      : [
          { value: "auto", label: "Auto (30 min)" },
          { value: "hours", label: "Every 4 hours" },
          { value: "daily", label: "Daily" },
          { value: "manual", label: "Manual" },
        ];

  return (
    <View
      testID="updates-preferences-row"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 12,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().paperTint,
      }}
    >
      <Switch
        testID="updates-auto-download-switch"
        checked={props.preferences.autoDownloadUpdates}
        disabled={props.disabled}
        label={props.isZh ? "后台自动下载更新" : "Background Auto-Download"}
        accessibilityLabel={props.isZh ? "后台自动下载更新" : "Background Auto-Download"}
        onCheckedChange={(checked) => props.onChange({ autoDownloadUpdates: checked })}
      />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
          {props.isZh ? "自动检查" : "Auto-check"}
        </Text>
        <Select
          testID="updates-check-interval-select"
          size="sm"
          triggerWidth={136}
          label={props.isZh ? "自动检查频率" : "Auto-check interval"}
          value={props.preferences.checkInterval}
          options={intervalOptions()}
          disabled={props.disabled}
          onChange={(val) => props.onChange({ checkInterval: val as UpdateCheckInterval })}
        />
      </View>
    </View>
  );
}
