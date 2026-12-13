import { fieldStyle } from "../../primitives/fields";
import { effect, Scroll, signal, Text, View, type ViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import type { KnowledgeDocument, KnowledgeNode } from "../../client";
import { language } from "../../i18n";
import { CountBadge, Switch, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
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
 * Replaces the 236px side directory tree so the reading/editing workspace gets
 * 100% of the center stage width with zero clipping or line-wrap cramping.
 */
export function NoteSwitcherBar(props: NoteSwitcherBarProps) {
  const isZh = () => language() === "zh";
  const menuOpen = signal(false);

  effect(() => {
    void props.selectedPath;
    menuOpen.set(false);
  });

  const isSearching = () => props.searchQuery.trim().length > 0;
  const flatList = () => flattenNotes(props.nodes);
  const totalNotes = () => countNotes(props.nodes);

  return (
    <View
      testID="knowledge-narrow-switcher"
      style={{
        gap: 8,
        paddingBottom: 8,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Button
          testID="knowledge-note-switcher-trigger"
          onPress={() => menuOpen.set(!menuOpen())}
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: menuOpen() ? palette().borderStrong : palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: "600",
                color: props.selectedTitle ? palette().ink : palette().inkSubtle,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.selectedTitle ?? (isZh() ? "选择或搜索笔记" : "Select or search notes")}
            </Text>
            <CountBadge count={totalNotes()} />
          </View>
          <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
            {menuOpen() ? "▴" : "▾"}
          </Text>
        </Button>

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
      </View>

      <If when={menuOpen()}>
        <View
          testID="knowledge-note-switcher-menu"
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
            padding: 8,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Input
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
                    <Button
                      testID={`knowledge-search-hit-${doc().path}`}
                      selected={active()}
                      onPress={() => {
                        props.onSelectPath(doc().path);
                        menuOpen.set(false);
                      }}
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 7,
                        borderRadius: RADIUS.control,
                        backgroundColor: active() ? palette().surfaceHover : "transparent",
                        gap: 2,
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
                          fontSize: 10,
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
                            fontSize: 11,
                            color: palette().inkMuted,
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {snippet()}
                        </Text>
                      </If>
                    </Button>
                  );
                }}
              </Each>
            </If>

            <If when={!isSearching()}>
              <Each of={flatList()} key={(entry) => entry.node.path}>
                {(entry) => {
                  const active = () => props.selectedPath === entry().node.path;
                  return (
                    <Button
                      testID={`knowledge-switcher-note-${entry().node.id}`}
                      selected={active()}
                      onPress={() => {
                        props.onSelectPath(entry().node.path);
                        menuOpen.set(false);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 7,
                        borderRadius: RADIUS.control,
                        backgroundColor: active() ? palette().surfaceHover : "transparent",
                      }}
                    >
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
                        {active() ? `✓ ${entry().node.title}` : entry().node.title}
                      </Text>
                      <If when={entry().folderLabel.length > 0}>
                        <Text
                          style={{
                            fontSize: 10,
                            color: palette().inkSubtle,
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {entry().folderLabel}
                        </Text>
                      </If>
                    </Button>
                  );
                }}
              </Each>
            </If>
          </Scroll>

          <If when={props.onShowHiddenChange !== undefined}>
            <View
              style={{
                paddingTop: 6,
                borderTopWidth: 1,
                borderTopColor: palette().border,
              }}
            >
              <Switch
                testID="knowledge-show-hidden"
                label={kt("kb.showHidden")}
                checked={Boolean(props.showHidden)}
                disabled={Boolean(props.showHiddenDisabled)}
                onCheckedChange={(v) => props.onShowHiddenChange?.(v)}
              />
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
