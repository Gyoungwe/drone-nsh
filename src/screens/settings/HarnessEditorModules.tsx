import { effect, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { motionTransition } from "../../motion";
import { CloseButton, fieldStyle, inputFocusStyle, V2Button } from "../../primitives";
import { accentSoft, palette, RADIUS } from "../../theme";
import { domainLabel } from "./harness-copy";
import { laneKeyAt, moveAliasTag, type LaneRect } from "./harness-canvas-helpers";
import { exceedsMaxChars, HARNESS_MAX_ALIAS_CHARS, HARNESS_MAX_ALIASES_PER_DOMAIN } from "./harness-helpers";
import { harnessT } from "./harness-strings";

const wrapRow = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 } as const;

function KeywordChip(props: { testID: string; text: string; custom: boolean; onRemove?: () => void; removeTestID?: string }) {
  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: RADIUS.pill,
        backgroundColor: props.custom ? palette().warnSurface : palette().surfaceSubtle,
      }}
    >
      <Text style={{ fontSize: 11, color: props.custom ? palette().ink : palette().inkMuted }}>{props.text}</Text>
      <If when={props.onRemove !== undefined}>
        <CloseButton
          testID={props.removeTestID}
          accessibilityLabel={harnessT("aliasRemove")}
          onPress={() => props.onRemove?.()}
          iconSize={11}
          borderRadius={RADIUS.pill}
        />
      </If>
    </View>
  );
}

function DomainLane(props: {
  domain: string;
  builtinTags: string[];
  tags: string[];
  disabled: boolean;
  resetKey: number;
  dropTarget: boolean;
  draggingTag: string | null;
  onLayout: (rect: LaneRect) => void;
  onDragTagStart: (tag: string) => void;
  onDragTagEnd: (tag: string, cancelled: boolean, tx: number, ty: number) => void;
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
      onLayout={(e) => props.onLayout({ x: e.bounds.origin.x, y: e.bounds.origin.y, width: e.bounds.size.width, height: e.bounds.size.height })}
      style={{
        flexGrow: 1,
        flexBasis: 220,
        minWidth: 0,
        padding: 12,
        gap: 10,
        borderRadius: RADIUS.control,
        borderWidth: 1.5,
        borderColor: props.dropTarget ? palette().primary : "transparent",
        backgroundColor: props.dropTarget ? accentSoft() : palette().surfaceSubtle,
        ...motionTransition("colors", "micro"),
      }}
    >
      <View style={{ gap: 1 }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{domainLabel(props.domain)}</Text>
        <Text style={{ fontSize: 10, color: palette().inkSubtle }}>{props.domain}</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("laneBuiltin")}</Text>
        <If when={props.builtinTags.length > 0}>
          <View style={wrapRow}>
            <Each of={props.builtinTags} key={(tag) => tag}>
              {(tag) => <KeywordChip testID={`harness-alias-builtin-${props.domain}-${tag()}`} text={tag()} custom={false} />}
            </Each>
          </View>
        </If>
        <If when={props.builtinTags.length === 0}>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("laneBuiltinEmpty")}</Text>
        </If>
      </View>

      <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 8 }}>
        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("laneCustom")}</Text>
        <If when={props.tags.length > 0}>
          <View style={wrapRow}>
            <Each of={props.tags} key={(tag) => tag}>
              {(tag) => (
                <View
                  testID={`harness-alias-drag-${props.domain}-${tag()}`}
                  onPanStart={() => { if (!props.disabled) props.onDragTagStart(tag()); }}
                  onPanEnd={(e) => props.onDragTagEnd(tag(), e.cancelled, e.translation.x, e.translation.y)}
                  style={{ opacity: props.draggingTag === tag() ? 0.5 : 1 }}
                >
                  <KeywordChip
                    testID={`harness-alias-tag-${props.domain}-${tag()}`}
                    removeTestID={`harness-alias-remove-${props.domain}-${tag()}`}
                    text={tag()}
                    custom={true}
                    onRemove={props.disabled ? undefined : () => props.onChange(props.tags.filter((item) => item !== tag()))}
                  />
                </View>
              )}
            </Each>
          </View>
        </If>
        <If when={props.tags.length === 0}>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("laneCustomEmpty")}</Text>
        </If>

        <If when={!props.disabled}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID={`harness-alias-input-${props.domain}`}
              value={input()}
              placeholder={harnessT("aliasPlaceholder")}
              style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 0 }}
              onChange={(e) => input.set(e.value)}
              onSubmit={addTag}
            />
            <V2Button
              testID={`harness-alias-add-${props.domain}`}
              size="xs"
              variant="ghost"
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
    </View>
  );
}

/** ② 领域路由: one lane per built-in domain, side by side; drag a custom keyword onto another lane. */
export function DomainAliasesEditor(props: {
  domainIds: string[];
  builtinAliases: Record<string, string[]>;
  aliases: Record<string, string[]>;
  readOnly: boolean;
  resetKey: number;
  onChange: (next: Record<string, string[]>) => void;
}) {
  const frames = signal<Record<string, LaneRect>>({});
  const drag = signal<{ tag: string; from: string } | null>(null);
  const pointer = signal<{ x: number; y: number } | null>(null);
  const target = () => {
    const p = pointer();
    return drag() && p ? laneKeyAt(frames(), p.x, p.y) : null;
  };
  const recordFrame = (domain: string, rect: LaneRect) => {
    const prev = frames()[domain];
    if (prev && Math.abs(prev.x - rect.x) < 0.5 && Math.abs(prev.y - rect.y) < 0.5 && Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5) return;
    frames.set({ ...frames(), [domain]: rect });
  };
  const endDrag = (tag: string, from: string, cancelled: boolean, tx: number, ty: number) => {
    const current = drag();
    if (!current || current.tag !== tag || current.from !== from) return;
    const f = frames()[from];
    const p = pointer() ?? (f ? { x: f.x + f.width / 2 + tx, y: f.y + f.height / 2 + ty } : null);
    drag.set(null);
    pointer.set(null);
    if (cancelled || p === null || props.readOnly) return;
    const to = laneKeyAt(frames(), p.x, p.y);
    if (!to || to === from) return;
    props.onChange(moveAliasTag(props.aliases, tag, from, to));
  };

  return (
    <View
      testID="harness-alias-lane"
      onMouseMove={(e) => { if (drag() !== null) pointer.set({ x: e.position.x, y: e.position.y }); }}
      style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", gap: 10 }}
    >
      <Each of={props.domainIds} key={(domain) => domain}>
        {(domain) => (
          <DomainLane
            domain={domain()}
            builtinTags={props.builtinAliases[domain()] ?? []}
            tags={props.aliases[domain()] ?? []}
            disabled={props.readOnly}
            resetKey={props.resetKey}
            dropTarget={drag() !== null && drag()!.from !== domain() && target() === domain()}
            draggingTag={drag()?.from === domain() ? drag()!.tag : null}
            onLayout={(rect) => recordFrame(domain(), rect)}
            onDragTagStart={(tag) => drag.set({ tag, from: domain() })}
            onDragTagEnd={(tag, cancelled, tx, ty) => endDrag(tag, domain(), cancelled, tx, ty)}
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
