import { Scroll, signal, Text, View, type ViewRef } from "nsh";
import { Input } from "nsh/base";
import type { KnowledgeDocument, KnowledgeNode } from "../../client";
import { language } from "../../i18n";
import {
  fieldStyle, inputFocusStyle,
  NarrowSwitcherBar,
  narrowSwitcherItemStyle,
  PressableRow,
  Switch,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { countNotes, flattenNotes } from "./KnowledgeTree";
import { extractSearchSnippet } from "./notes";
import { kt } from "./strings";

export interface NoteSwitcherBarProps {
  nodes: readonly KnowledgeNode[];
  selectedPath: string | null;
  selectedTitle?: string | null;
  searchQuery: string;
  searchResults: readonly KnowledgeDocument[];
  onSearchChange: (query: string) => void;
  onSelectPath: (path: string) => void;
  createButtonRef?: (button: ViewRef) => void;
  onCreateNote: () => void;
  showHidden?: boolean;
  showHiddenDisabled?: boolean;
  onShowHiddenChange?: (next: boolean) => void;
}

/**
 * Compact single-row note switcher bar shown when center stage width < 720px.
 */
export function NoteSwitcherBar(props: NoteSwitcherBarProps) {
  const isZh = () => language() === "zh";
  const menuOpen = signal(false);

  const isSearching = () => props.searchQuery.trim().length > 0;
  const flatList = () => flattenNotes(props.nodes);
  const totalNotes = () => countNotes(props.nodes);

  return (
    <NarrowSwitcherBar
      testID="knowledge-narrow-switcher"
      triggerTestID="knowledge-note-switcher-trigger"
      menuTestID="knowledge-note-switcher-menu"
      label={props.selectedTitle ?? (isZh() ? "选择或搜索笔记" : "Select or search notes")}
      placeholder={!props.selectedTitle}
      count={totalNotes()}
      open={menuOpen()}
      onOpenChange={(next) => menuOpen.set(next)}
      selectionKey={props.selectedPath}
      menuPadding={8}
      menuGap={8}
      trailingAction={
        <V2Button
          buttonRef={props.createButtonRef}
          testID="knowledge-new-note-btn"
          variant="secondary"
          size="xs"
          onPress={() => {
            menuOpen.set(false);
            props.onCreateNote();
          }}
        >
          {kt("kb.btnNewNote")}
        </V2Button>
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="knowledge-search-input"
          value={props.searchQuery}
          placeholder={kt("kb.searchPlaceholder")}
          onChange={(e) => props.onSearchChange(e.value)}
          style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
        />
        <If when={isSearching()}>
          <V2Button
            variant="ghost"
            size="xs"
            testID="knowledge-search-clear"
            onPress={() => props.onSearchChange("")}
          >
            {kt("kb.searchClear")}
          </V2Button>
        </If>
      </View>

      <Scroll style={{ maxHeight: 240 }} contentStyle={{ gap: 2 }}>
        <If when={isSearching()}>
          <If when={props.searchResults.length === 0}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, padding: 6 }}>
              {kt("kb.searchEmpty")}
            </Text>
          </If>
          <Each of={props.searchResults} key={(doc) => doc.path}>
            {(doc) => {
              const active = () => props.selectedPath === doc().path;
              const snippet = () => extractSearchSnippet(doc().content, props.searchQuery);
              return (
                <PressableRow
                  testID={`knowledge-search-hit-${doc().path}`}
                  selected={active()}
                  onPress={() => {
                    props.onSelectPath(doc().path);
                    menuOpen.set(false);
                  }}
                  style={{
                    paddingHorizontal: SPACE.sm,
                    paddingVertical: SPACE.sm,
                    backgroundColor: active() ? palette().surfaceHover : "transparent",
                    gap: SPACE.xxs,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: active() ? "600" : "500",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {doc().title}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      fontFamily: "monospace",
                      color: palette().inkSubtle,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {doc().path}
                  </Text>
                  <If when={snippet().length > 0}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        color: palette().inkMuted,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {snippet()}
                    </Text>
                  </If>
                </PressableRow>
              );
            }}
          </Each>
        </If>

        <If when={!isSearching()}>
          <Each of={flatList()} key={(entry) => entry.node.path}>
            {(entry) => {
              const active = () => props.selectedPath === entry().node.path;
              return (
                <PressableRow
                  testID={`knowledge-switcher-note-${entry().node.id}`}
                  selected={active()}
                  onPress={() => {
                    props.onSelectPath(entry().node.path);
                    menuOpen.set(false);
                  }}
                  style={narrowSwitcherItemStyle(active())}
                >
                  <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <If when={active()}>
                      <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                    </If>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: active() ? "600" : "400",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {entry().node.title}
                    </Text>
                  </View>
                  <If when={entry().folderLabel.length > 0}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        color: palette().inkSubtle,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {entry().folderLabel}
                    </Text>
                  </If>
                </PressableRow>
              );
            }}
          </Each>
        </If>
      </Scroll>

      <If when={props.onShowHiddenChange !== undefined}>
        <View style={{ paddingTop: 6, borderTopWidth: 1, borderTopColor: palette().border }}>
          <Switch
            testID="knowledge-show-hidden"
            label={kt("kb.showHidden")}
            checked={Boolean(props.showHidden)}
            disabled={Boolean(props.showHiddenDisabled)}
            onCheckedChange={(v) => props.onShowHiddenChange?.(v)}
          />
        </View>
      </If>
    </NarrowSwitcherBar>
  );
}
