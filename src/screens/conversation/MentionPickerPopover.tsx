import { popupStart, popupEnd, popupTransition } from "../../motion/popup";
import { popupPaper } from "../../theme/overlay";
import { effect, keymap, Scroll, signal, Text, View } from "nsh";
import { Popover } from "nsh/base";
import {
  MENTION_ASSET_KINDS,
  type MentionAssetGroup,
  type MentionAssetKind,
  type MentionReference,
} from "../../app/use-global-asset-index";
import { language } from "../../i18n";
import { PressableRow, UiIcon, V2Button, type UiIconName } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY, type SemanticChipTone } from "../../theme";

const KIND_CYCLE: readonly (MentionAssetKind | null)[] = [null, ...MENTION_ASSET_KINDS];

export function mentionKindLabel(kind: MentionAssetKind | null, zh = language() === "zh"): string {
  if (kind === null) return zh ? "全部" : "All";
  const map: Record<MentionAssetKind, [string, string]> = {
    script: ["脚本", "Scripts"],
    note: ["笔记", "Notes"],
    paper: ["文献", "Papers"],
    file: ["文件", "Files"],
    job: ["作业", "Jobs"],
  };
  return zh ? map[kind][0] : map[kind][1];
}

export function mentionChipTone(kind: MentionAssetKind): SemanticChipTone {
  const p = palette();
  if (kind === "note") return p.chips.note;
  if (kind === "paper") return p.chips.paper;
  if (kind === "script") return p.chips.script;
  return { bg: p.surfaceSubtle, fg: p.inkMuted };
}

function mentionPrefixIcon(kind: MentionAssetKind): UiIconName {
  switch (kind) {
    case "note": return "layers";
    case "paper": return "book-open";
    case "script": return "terminal";
    case "job": return "settings";
    default: return "file-text";
  }
}

export interface MentionPickerPopoverProps {
  readonly open: boolean;
  readonly active?: boolean;
  readonly loading: boolean;
  readonly groups: readonly MentionAssetGroup[];
  readonly items: readonly MentionReference[];
  readonly activeKind: MentionAssetKind | null;
  readonly prefixLocked?: boolean;
  readonly onChangeKind: (kind: MentionAssetKind | null) => void;
  readonly onSelect: (ref: MentionReference) => void;
  readonly onDismiss: () => void;
}

export function MentionPickerPopover(props: MentionPickerPopoverProps) {
  const selectedIndex = signal(0);
  const clampedIndex = () => {
    const len = props.items.length;
    return len === 0 ? 0 : Math.min(Math.max(0, selectedIndex()), len - 1);
  };

  effect(() => {
    void props.items;
    void props.activeKind;
    selectedIndex.set(0);
  });

  effect(() => {
    if (!props.open || props.active === false) return;
    return keymap.bind(
      {
        down: () => {
          const len = props.items.length;
          if (len > 0) selectedIndex.set((clampedIndex() + 1) % len);
        },
        up: () => {
          const len = props.items.length;
          if (len > 0) selectedIndex.set((clampedIndex() - 1 + len) % len);
        },
        tab: () => {
          if (props.prefixLocked) return;
          const idx = KIND_CYCLE.indexOf(props.activeKind);
          const next = KIND_CYCLE[(idx + 1) % KIND_CYCLE.length] ?? null;
          props.onChangeKind(next);
        },
        enter: () => {
          const hit = props.items[clampedIndex()];
          if (hit) props.onSelect(hit);
        },
        escape: () => {
          props.onDismiss();
        },
      },
      { when: "always", overFocused: true, repeat: true },
    );
  });

  const zh = () => language() === "zh";

  return (
    <Popover
      open={props.open}
      placement="top"
      align="start"
      offset={6}
      closeOnEscape={true}
      closeOnPressOutside={true}
      onOpenChange={(e) => { if (!e.open) props.onDismiss(); }}
      onCancel={props.onDismiss}
      trigger={<View style={{ height: 1, width: "100%" }} />}
      popupStartingStyle={popupStart(4)}
      popupEndingStyle={popupEnd()}
      popupStyle={{
        ...popupPaper(), ...popupTransition(),
        width: 440,
        maxWidth: 520,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        padding: 8,
        gap: 6,
      }}
    >
      <View testID="mention-picker-popover" style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          <Each of={KIND_CYCLE} key={(k) => k ?? "all"}>
            {(k) => {
              const isSelected = () => props.activeKind === k();
              return (
                <PressableRow
                  testID={`mention-tab-${k() ?? "all"}`}
                  radius={RADIUS.pill}
                  onPress={() => props.onChangeKind(k())}
                  style={{
                    height: 22,
                    paddingHorizontal: 8,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().borderStrong : palette().border,
                    backgroundColor: isSelected() ? palette().surfaceHover : palette().surfaceSubtle,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: isSelected() ? "600" : "400", color: isSelected() ? palette().ink : palette().inkMuted }}>
                    {mentionKindLabel(k(), zh())}
                  </Text>
                </PressableRow>
              );
            }}
          </Each>
        </View>

        <If when={props.loading && props.items.length === 0}>
          <Text testID="mention-picker-loading" style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 8, paddingHorizontal: 4 }}>
            {zh() ? "正在检索科研资产…" : "Searching research assets…"}
          </Text>
        </If>

        <If when={!props.loading && props.items.length === 0}>
          <Text testID="mention-picker-empty" style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 8, paddingHorizontal: 4 }}>
            {zh() ? "未找到匹配的资产，试试 @file: @note: @paper: @script: @job:" : "No matching assets. Try @file: @note: @paper: @script: @job:"}
          </Text>
        </If>

        <If when={props.groups.length > 0}>
          <Scroll style={{ maxHeight: 240 }} contentStyle={{ gap: 6 }}>
            <Each of={props.groups} key={(g) => g.kind}>
              {(group) => (
                <View testID={`mention-group-${group().kind}`} style={{ gap: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle, paddingHorizontal: SPACE.smOptical }}>
                    {mentionKindLabel(group().kind, zh())}
                  </Text>
                  <Each of={group().items} key={(item) => item.id}>
                    {(item) => {
                      const isActive = () => props.items[clampedIndex()]?.id === item().id;
                      const tone = () => mentionChipTone(item().kind);
                      return (
                        <PressableRow
                          testID={`mention-item-${item().id}`}
                          onPress={() => props.onSelect(item())}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: SPACE.sm,
                            paddingHorizontal: SPACE.sm,
                            paddingVertical: SPACE.smOptical,
                            borderWidth: 1,
                            borderColor: isActive() ? palette().borderStrong : "transparent",
                            backgroundColor: isActive() ? palette().surfaceHover : "transparent",
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                            <View
                              style={{
                                width: 18,
                                height: 18,
                                alignItems: "center",
                                justifyContent: "center",
                                borderRadius: RADIUS.tag,
                                backgroundColor: tone().bg,
                                flexShrink: 0,
                              }}
                            >
                              <UiIcon name={mentionPrefixIcon(item().kind)} size={11} color={tone().fg} strokeWidth={1.7} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                                {item().label}
                              </Text>
                              <If when={Boolean(item().subtitle)}>
                                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                                  {item().subtitle ?? ""}
                                </Text>
                              </If>
                            </View>
                          </View>
                          <If when={Boolean(item().badge)}>
                            <View style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: palette().surfaceSubtle, flexShrink: 0 }}>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{item().badge ?? ""}</Text>
                            </View>
                          </If>
                        </PressableRow>
                      );
                    }}
                  </Each>
                </View>
              )}
            </Each>
          </Scroll>
        </If>

        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: SPACE.xxs, paddingHorizontal: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
            {zh() ? "↑/↓ 选择 · Tab 切分组 · Enter 插入 · Esc 关闭" : "↑/↓ Select · Tab Group · Enter Insert · Esc Close"}
          </Text>
        </View>
      </View>
    </Popover>
  );
}

export interface MentionChipsStripProps {
  readonly mentions: readonly MentionReference[];
  readonly onPreview?: (ref: MentionReference) => void;
  readonly onRemove?: (id: string) => void;
}

export function MentionChipsStrip(props: MentionChipsStripProps) {
  return (
    <If when={props.mentions.length > 0}>
      <View testID="composer-mentions" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Each of={props.mentions} key={(ref) => ref.id}>
          {(ref) => {
            const tone = () => mentionChipTone(ref().kind);
            return (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                <PressableRow
                  testID={`mention-chip-${ref().id}`}
                  radius={RADIUS.pill}
                  onPress={() => props.onPreview?.(ref())}
                  style={{
                    height: 24,
                    paddingHorizontal: 8,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: tone().bg,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <UiIcon name={mentionPrefixIcon(ref().kind)} size={11} color={tone().fg} strokeWidth={1.7} />
                  <Text style={{ fontSize: 11, fontWeight: "500", color: tone().fg, maxWidth: 180, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {`@${ref().label}`}
                  </Text>
                </PressableRow>
                <If when={Boolean(props.onRemove)}>
                  <V2Button
                    variant="ghost"
                    size="xs"
                    iconOnly
                    testID={`mention-chip-remove-${ref().id}`}
                    accessibilityLabel={`移除 ${ref().label}`}
                    onPress={() => props.onRemove?.(ref().id)}
                  >
                    <UiIcon name="x" size={11} color={palette().inkMuted} strokeWidth={1.8} />
                  </V2Button>
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
