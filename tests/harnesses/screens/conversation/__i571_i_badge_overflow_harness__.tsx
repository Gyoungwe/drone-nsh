import { host, mount, setColorScheme, signal, View } from "nsh";
import type { ProcessTraceStep } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { MessageProcessCard } from "../../../../src/screens/conversation/MessageProcessCard";
import {
  applyDroneTheme,
  palette,
  setDroneFontSize,
  setDroneThemePreset,
  type DroneFontSize,
  type DroneThemePreset,
} from "../../../../src/theme";

export interface BadgeOverflowHarnessParams {
  readonly messageId?: string;
  readonly bot?: string;
  readonly childBot?: string;
  readonly steps?: readonly ProcessTraceStep[];
  readonly isRunning?: boolean;
  readonly hasError?: boolean;
  readonly composing?: boolean;
  readonly initialOpen?: boolean;
  readonly fontSize?: DroneFontSize;
  readonly themePreset?: DroneThemePreset;
  readonly followSystemScheme?: boolean;
  readonly lang?: "zh" | "en";
}

const params = ((host.params as unknown as BadgeOverflowHarnessParams | undefined) ?? {});

applyDroneTheme();
if (params.themePreset) setDroneThemePreset(params.themePreset, { persist: false });
if (params.followSystemScheme) setColorScheme("system");
if (params.fontSize) setDroneFontSize(params.fontSize, { persist: false });
setLanguage(params.lang ?? "zh");

const open = signal(params.initialOpen ?? false);

mount(() => (
  <View
    testID="i571-i-harness-root"
    style={{
      flex: 1,
      width: "100%",
      padding: 12,
      backgroundColor: palette().canvas,
    }}
  >
    <MessageProcessCard
      messageId={params.messageId ?? "m1"}
      steps={params.steps ?? []}
      bot={params.bot ?? "bee"}
      childBot={params.childBot}
      isRunning={params.isRunning ?? false}
      hasError={params.hasError ?? false}
      composing={params.composing ?? false}
      open={open()}
      onToggle={(next) => open.set(next)}
    />
  </View>
));
