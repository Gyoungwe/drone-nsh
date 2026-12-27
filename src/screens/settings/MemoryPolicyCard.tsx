import { effect, signal, Text, View } from "nsh";
import type { DroneClient } from "../../client";
import { createMemoryLifecycleClient, type MemoryPolicyMode, type MemoryPolicySettings } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { InlineBanner, PressableRow } from "../../primitives";
import { accentSoft, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { settingsDividerStyle } from "./SettingsSectionCard";

export type { MemoryPolicyMode, MemoryPolicySettings };

export interface MemoryPolicyCardProps {
  readonly mode?: MemoryPolicyMode;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly onChangeMode?: (mode: MemoryPolicyMode) => void | Promise<void>;
  readonly client?: DroneClient;
  readonly connected?: boolean;
  readonly testID?: string;
}

interface MemoryPolicyClientBridge {
  getPolicy?: () => Promise<MemoryPolicySettings>;
  setPolicy?: (input: { mode: MemoryPolicyMode }) => Promise<MemoryPolicySettings>;
}

const OPTIONS: readonly {
  readonly mode: MemoryPolicyMode;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly descZh: string;
  readonly descEn: string;
}[] = [
  {
    mode: "auto_reversible",
    titleZh: "智能自动生效 + 随时撤销（默认推荐）",
    titleEn: "Auto-apply with instant undo (Recommended)",
    descZh: "低中风险记忆自动落盘并附微回执撤销，仅高风险规则冲突需你确认。",
    descEn: "Low and medium risk memories save automatically with one-click undo; only high-risk rule conflicts ask for confirmation.",
  },
  {
    mode: "strict_approval",
    titleZh: "严格全部审批（兼容模式）",
    titleEn: "Strict approval for all (Compatibility)",
    descZh: "全部自动提取与整理建议进入待审队列，经你手动确认后再生效。",
    descEn: "All auto-extracted memories and tidy suggestions wait in the review queue until you approve.",
  },
];

/** Memory write-policy selector mounted inside Settings > TaskAssistance. */
export function MemoryPolicyCard(props: MemoryPolicyCardProps) {
  const isZh = () => language() === "zh";
  const internalMode = signal<MemoryPolicyMode>("auto_reversible");
  const internalBusy = signal(false);
  const internalError = signal<string | null>(null);

  const activeMode = () => props.mode ?? internalMode();
  const isBusy = () => Boolean(props.busy || internalBusy());
  const errorText = () => props.error ?? internalError();
  let disposed = false;
  effect(() => () => { disposed = true; });

  const resolveBridge = (client?: DroneClient): MemoryPolicyClientBridge | null => {
    if (!client) return null;
    const direct = client.memory as unknown as MemoryPolicyClientBridge | undefined;
    if (direct?.getPolicy || direct?.setPolicy) return direct;
    const raw = client as unknown as { invokeRaw?: unknown; invoke?: unknown };
    if (typeof raw.invokeRaw === "function" || typeof raw.invoke === "function") {
      return createMemoryLifecycleClient(client);
    }
    return null;
  };

  effect(() => {
    const controlled = props.mode !== undefined;
    const client = props.client;
    const connected = props.connected;
    if (controlled || !client || !connected) return;
    const bridge = resolveBridge(client);
    if (!bridge?.getPolicy) return;
    let cancelled = false;
    void bridge.getPolicy().then((res) => {
      if (!cancelled && !disposed && (res?.mode === "auto_reversible" || res?.mode === "strict_approval")) internalMode.set(res.mode);
    }).catch(() => {});
    return () => { cancelled = true; };
  });

  const handleSelect = async (next: MemoryPolicyMode) => {
    if (isBusy() || activeMode() === next) return;
    internalError.set(null);
    if (props.onChangeMode) {
      internalBusy.set(true);
      try {
        await props.onChangeMode(next);
      } catch {
        if (!disposed) internalError.set(isZh() ? "保存记忆写入策略失败，请重试。" : "Failed to save memory policy. Try again.");
      } finally {
        if (!disposed) internalBusy.set(false);
      }
      return;
    }
    const prev = internalMode();
    internalMode.set(next);
    const bridge = resolveBridge(props.client);
    if (!bridge?.setPolicy) return;
    internalBusy.set(true);
    try {
      const updated = await bridge.setPolicy({ mode: next });
      if (!disposed && (updated?.mode === "auto_reversible" || updated?.mode === "strict_approval")) internalMode.set(updated.mode);
    } catch {
      if (!disposed) {
        internalMode.set(prev);
        internalError.set(isZh() ? "保存记忆写入策略失败，请重试。" : "Failed to save memory policy. Try again.");
      }
    } finally { if (!disposed) internalBusy.set(false); }
  };

  return (
    <View testID={props.testID ?? "memory-policy-card"} style={{ ...settingsDividerStyle(), gap: SPACE.sm }}>
      <View style={{ gap: SPACE.xxs }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{isZh() ? "记忆写入策略" : "Memory Write Policy"}</Text>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
          {isZh() ? "控制自动提取与睡眠整理如何落盘生效" : "Choose how auto-captured memories and sleep-tidy updates take effect"}
        </Text>
      </View>

      <View style={{ gap: SPACE.sm }}>
        <Each of={OPTIONS} key={(opt) => opt.mode}>
          {(opt) => (
            <PressableRow
              testID={`memory-policy-option-${opt().mode}`} selected={activeMode() === opt().mode} disabled={isBusy()}
              accessibilityLabel={isZh() ? opt().titleZh : opt().titleEn} onPress={() => void handleSelect(opt().mode)}
              style={{
                flexDirection: "row", alignItems: "flex-start", gap: SPACE.mdOptical,
                paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, borderRadius: RADIUS.control,
                backgroundColor: activeMode() === opt().mode ? accentSoft() : palette().surfaceSubtle,
              }}
            >
              <View style={{
                width: 16, height: 16, marginTop: SPACE.xxs, borderRadius: RADIUS.pill,
                borderWidth: activeMode() === opt().mode ? 4 : 1,
                borderColor: activeMode() === opt().mode ? palette().primary : palette().borderStrong,
                backgroundColor: palette().surface,
              }} />
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{isZh() ? opt().titleZh : opt().titleEn}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>{isZh() ? opt().descZh : opt().descEn}</Text>
              </View>
            </PressableRow>
          )}
        </Each>
      </View>

      <If when={Boolean(errorText())}>
        <InlineBanner testID="memory-policy-error" tone="warn" title={errorText() ?? ""} />
      </If>
    </View>
  );
}
