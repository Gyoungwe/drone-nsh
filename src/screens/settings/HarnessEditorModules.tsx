import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { HarnessPromptFragment } from "../../client";
import { EmptyState, fieldStyle, MetaTag, Switch, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  countChars,
  exceedsMaxChars,
  HARNESS_MAX_ALIAS_CHARS,
  HARNESS_MAX_ALIASES_PER_DOMAIN,
  HARNESS_MAX_PROMPT_FRAGMENTS,
  HARNESS_PROMPT_MAX_CHARS,
  nextPromptFragmentId,
  validatePromptFragment,
} from "./harness-helpers";
import { harnessT } from "./harness-strings";

const rowStyle = {
  flexDirection: "row",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
} as const;

export function PromptFragmentsEditor(props: {
  fragments: HarnessPromptFragment[];
  readOnly: boolean;
  onChange: (next: HarnessPromptFragment[]) => void;
}) {
  const update = (index: number, patch: Partial<HarnessPromptFragment>) => {
    if (props.readOnly) return;
    props.onChange(
      props.fragments.map((item, pos) => (pos === index ? { ...item, ...patch } : item)),
    );
  };

  const remove = (index: number) => {
    if (props.readOnly) return;
    props.onChange(props.fragments.filter((_, pos) => pos !== index));
  };

  const add = () => {
    if (props.readOnly || props.fragments.length >= HARNESS_MAX_PROMPT_FRAGMENTS) return;
    props.onChange([
      ...props.fragments,
      { id: nextPromptFragmentId(props.fragments), title: "", content: "", enabled: true },
    ]);
  };

  return (
    <View style={{ gap: 10 }}>
      <If when={props.fragments.length === 0}>
        <EmptyState density="compact" title={harnessT("fragmentEmpty")} />
      </If>

      <Each of={props.fragments} key={(_, index) => index}>
        {(item, index) => {
          const charCount = () => countChars(item().content);
          const err = () => validatePromptFragment(item(), props.fragments);
          return (
            <View
              testID={`harness-fragment-card-${index()}`}
              style={{
                padding: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: err() ? palette().warn : palette().border,
                backgroundColor: palette().canvas,
                gap: 8,
              }}
            >
              <View style={{ ...rowStyle, justifyContent: "space-between" }}>
                <View style={rowStyle}>
                  <Switch
                    testID={`harness-fragment-toggle-${index()}`}
                    checked={item().enabled}
                    disabled={props.readOnly}
                    accessibilityLabel={harnessT("fragmentEnabledAria")}
                    onCheckedChange={(enabled) => update(index(), { enabled })}
                  />
                  <Text
                    testID={`harness-fragment-chars-${index()}`}
                    style={{
                      fontSize: 11,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      color:
                        exceedsMaxChars(item().content, HARNESS_PROMPT_MAX_CHARS)
                          ? palette().destructive
                          : palette().inkMuted,
                    }}
                  >
                    {`${charCount()} / ${HARNESS_PROMPT_MAX_CHARS}`}
                  </Text>
                </View>
                <If when={!props.readOnly}>
                  <V2Button
                    testID={`harness-fragment-delete-${index()}`}
                    variant="ghost"
                    size="xs"
                    onPress={() => remove(index())}
                  >
                    {harnessT("fragmentDelete")}
                  </V2Button>
                </If>
              </View>

              <Input
                testID={`harness-fragment-id-${index()}`}
                value={item().id}
                disabled={props.readOnly}
                placeholder={harnessT("fragmentIdPlaceholder")}
                style={fieldStyle({ density: "compact" })}
                onChange={(e) => update(index(), { id: e.value })}
              />
              <Input
                testID={`harness-fragment-title-${index()}`}
                value={item().title}
                disabled={props.readOnly}
                placeholder={harnessT("fragmentTitlePlaceholder")}
                style={fieldStyle({ density: "compact" })}
                onChange={(e) => update(index(), { title: e.value })}
              />
              <Input
                testID={`harness-fragment-content-${index()}`}
                multiline={true}
                value={item().content}
                disabled={props.readOnly}
                placeholder={harnessT("fragmentContentPlaceholder")}
                style={{ ...fieldStyle({ multiline: true }), height: 96 }}
                onChange={(e) => update(index(), { content: e.value })}
              />

              <If when={err() !== null}>
                <Text
                  testID={`harness-fragment-err-${index()}`}
                  style={{ fontSize: 11, color: palette().warn }}
                >
                  {err() === "tooLong"
                    ? harnessT("fragmentErrTooLong")
                    : err() === "invalidId"
                      ? harnessT("fragmentErrInvalidId")
                      : err() === "titleTooLong"
                        ? harnessT("fragmentErrTitleTooLong")
                        : err() === "duplicate"
                          ? harnessT("fragmentErrDuplicate")
                          : harnessT("fragmentErrEmpty")}
                </Text>
              </If>
            </View>
          );
        }}
      </Each>

      <If when={!props.readOnly}>
        <V2Button
          testID="harness-fragment-add"
          variant="secondary"
          size="sm"
          disabled={props.fragments.length >= HARNESS_MAX_PROMPT_FRAGMENTS}
          onPress={add}
        >
          {harnessT("fragmentAdd")}
        </V2Button>
      </If>
      <If when={props.fragments.length >= HARNESS_MAX_PROMPT_FRAGMENTS}>
        <Text testID="harness-fragment-limit" style={{ fontSize: 11, color: palette().inkMuted }}>
          {harnessT("fragmentLimitReached")}
        </Text>
      </If>
    </View>
  );
}

function DomainAliasRow(props: {
  domain: string;
  tags: string[];
  disabled: boolean;
  resetKey: number;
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
      style={{
        padding: 10,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().canvas,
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
  return (
    <View style={{ gap: 10 }}>
      <Each of={props.builtinDomainIds} key={(domain) => domain}>
        {(domain) => (
          <DomainAliasRow
            domain={domain()}
            tags={props.aliases[domain()] ?? []}
            disabled={props.readOnly}
            resetKey={props.resetKey}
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
