import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { fieldStyle, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { frameKeyAt, moveAliasTag } from "./harness-canvas-helpers";
import {
  exceedsMaxChars,
  HARNESS_MAX_ALIAS_CHARS,
  HARNESS_MAX_ALIASES_PER_DOMAIN,
} from "./harness-helpers";
import { harnessT } from "./harness-strings";

const rowStyle = {
  flexDirection: "row",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
} as const;

function DomainAliasRow(props: {
  domain: string;
  tags: string[];
  disabled: boolean;
  resetKey: number;
  dropTarget: boolean;
  draggingTag: string | null;
  onLayout: (y: number, height: number) => void;
  onDragTagStart: (tag: string) => void;
  onDragTagEnd: (tag: string, cancelled: boolean, translationY: number) => void;
  onChange: (tags: string[]) => void;
}) {
  const input = signal("");

  effect(() => {
    void props.resetKey;
    input.set("");
  });

  const inputTooLong = () => exceedsMaxChars(input().trim(), HARNESS_MAX_ALIAS_CHARS);
  const limitReached = () => props.tags.length >= HARNESS_MAX_ALIASES_PER_DOMAIN;

  const addTag = () => {
    if (props.disabled || limitReached()) return;
    const tag = input().trim();
    if (!tag || props.tags.includes(tag) || exceedsMaxChars(tag, HARNESS_MAX_ALIAS_CHARS)) return;
    props.onChange([...props.tags, tag]);
    input.set("");
  };

  return (
    <View
      testID={`harness-alias-domain-${props.domain}`}
      onLayout={(e) => props.onLayout(e.bounds.origin.y, e.bounds.size.height)}
      style={{
        padding: 10,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: props.dropTarget ? palette().primary : palette().border,
        backgroundColor: props.dropTarget ? palette().surfaceSubtle : palette().canvas,
        gap: 8,
      }}
    >
      <View style={{ ...rowStyle, justifyContent: "space-between" }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
          {props.domain}
        </Text>
        <Text
          style={{
            fontSize: 11,
            fontVariant: [...TYPOGRAPHY.tabularNums],
            color: palette().inkSubtle,
          }}
        >
          {String(props.tags.length)}
        </Text>
      </View>

      <If when={props.tags.length > 0}>
        <View style={rowStyle}>
          <Each of={props.tags} key={(tag) => tag}>
            {(tag) => (
              <View
                testID={`harness-alias-drag-${props.domain}-${tag()}`}
                onPanStart={() => { if (!props.disabled) props.onDragTagStart(tag()); }}
                onPanEnd={(e) => props.onDragTagEnd(tag(), e.cancelled, e.translation.y)}
                style={{ opacity: props.draggingTag === tag() ? 0.5 : 1 }}
              >
                <MetaTag
                  testID={`harness-alias-tag-${props.domain}-${tag()}`}
                  tone="accent"
                  onPress={
                    props.disabled
                      ? undefined
                      : () => props.onChange(props.tags.filter((item) => item !== tag()))
                  }
                >
                  {props.disabled ? tag() : `${tag()} ×`}
                </MetaTag>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={props.tags.length === 0}>
        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("aliasEmpty")}</Text>
      </If>

      <If when={!props.disabled}>
        <View style={rowStyle}>
          <Input
            testID={`harness-alias-input-${props.domain}`}
            value={input()}
            placeholder={harnessT("aliasPlaceholder")}
            style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
            onChange={(e) => input.set(e.value)}
          />
          <V2Button
            testID={`harness-alias-add-${props.domain}`}
            size="xs"
            variant="secondary"
            disabled={limitReached() || inputTooLong() || !input().trim()}
            onPress={addTag}
          >
            {harnessT("aliasAdd")}
          </V2Button>
        </View>
        <If when={inputTooLong()}>
          <Text testID={`harness-alias-err-${props.domain}`} style={{ fontSize: 11, color: palette().warn }}>
            {harnessT("aliasErrTooLong")}
          </Text>
        </If>
        <If when={limitReached()}>
          <Text testID={`harness-alias-limit-${props.domain}`} style={{ fontSize: 11, color: palette().inkMuted }}>
            {harnessT("aliasLimitReached")}
          </Text>
        </If>
      </If>
    </View>
  );
}

export function DomainAliasesEditor(props: {
  builtinDomainIds: string[];
  aliases: Record<string, string[]>;
  readOnly: boolean;
  resetKey: number;
  onChange: (next: Record<string, string[]>) => void;
}) {
  const frames = signal<Record<string, { y: number; height: number }>>({});
  const drag = signal<{ tag: string; from: string } | null>(null);
  const pointerY = signal<number | null>(null);
  const target = () => {
    const y = pointerY();
    return drag() && y !== null ? frameKeyAt(frames(), y) : null;
  };
  const recordFrame = (domain: string, y: number, height: number) => {
    const prev = frames()[domain];
    if (prev && Math.abs(prev.y - y) < 0.5 && Math.abs(prev.height - height) < 0.5) return;
    frames.set({ ...frames(), [domain]: { y, height } });
  };
  const endDrag = (tag: string, from: string, cancelled: boolean, translationY: number) => {
    const current = drag();
    if (!current || current.tag !== tag || current.from !== from) return;
    const f = frames()[from];
    const y = pointerY() ?? (f ? f.y + f.height / 2 + translationY : null);
    drag.set(null);
    pointerY.set(null);
    if (cancelled || y === null || props.readOnly) return;
    const to = frameKeyAt(frames(), y);
    if (!to || to === from) return;
    props.onChange(moveAliasTag(props.aliases, tag, from, to));
  };

  return (
    <View
      testID="harness-alias-lane"
      onMouseMove={(e) => { if (drag() !== null) pointerY.set(e.position.y); }}
      style={{ gap: 10 }}
    >
      <If when={!props.readOnly}>
        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("aliasDragHint")}</Text>
      </If>
      <Each of={props.builtinDomainIds} key={(domain) => domain}>
        {(domain) => (
          <DomainAliasRow
            domain={domain()}
            tags={props.aliases[domain()] ?? []}
            disabled={props.readOnly}
            resetKey={props.resetKey}
            dropTarget={drag() !== null && drag()!.from !== domain() && target() === domain()}
            draggingTag={drag()?.from === domain() ? drag()!.tag : null}
            onLayout={(y, height) => recordFrame(domain(), y, height)}
            onDragTagStart={(tag) => drag.set({ tag, from: domain() })}
            onDragTagEnd={(tag, cancelled, ty) => endDrag(tag, domain(), cancelled, ty)}
            onChange={(tags) => {
              const next = { ...props.aliases };
              if (tags.length > 0) next[domain()] = tags;
              else delete next[domain()];
              props.onChange(next);
            }}
          />
        )}
      </Each>
    </View>
  );
}
