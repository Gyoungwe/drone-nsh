import { Clipboard, signal, Text, View } from "nsh";
import type { DroneClient } from "../../client";
import type { DeliverableKind } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { ContextMenu, PressableRow, UiIcon, type ContextMenuItemSpec } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY, type SemanticChipTone } from "../../theme";
import { openLocalAttachment } from "./files";
import {
  deliverableToInlineImage,
  InlineImageGallery,
  isDeliverableImageArtifact,
} from "./InlineImageGallery";
import {
  beautifyDeliverableTitle,
  DEFAULT_VISIBLE_DELIVERABLES,
  extractDeliveryArtifacts,
  type DeliveryArtifactItem,
  type DeliveryArtifactKind,
  type DeliveryOpenMode,
} from "./turn-deliverables";

export {
  beautifyDeliverableTitle,
  DEFAULT_VISIBLE_DELIVERABLES,
  extractDeliveryArtifacts,
  type DeliveryArtifactItem,
  type DeliveryArtifactKind,
  type DeliveryOpenMode,
};

function lucideUri(paths: readonly string[], color: string): string {
  const body = paths.map((d) => `<path d='${d}'/>`).join("");
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' ` +
    `stroke='${color}' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>` +
    `${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const IMAGE_ICON_PATHS = [
  "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z",
  "M9 9a2 2 0 1 0 0 .01",
  "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21",
] as const;

const TABLE_ICON_PATHS = [
  "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5Z",
  "M3 9h18",
  "M3 15h18",
  "M9 3v18",
] as const;

const CODE_ICON_PATHS = [
  "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z",
  "M14 2v4a2 2 0 0 0 2 2h4",
  "m10 13-2 2 2 2",
  "m14 17 2-2-2-2",
] as const;

const DATA_ICON_PATHS = [
  "M12 3c4.97 0 9 1.34 9 3s-4.03 3-9 3-9-1.34-9-3 4.03-3 9-3Z",
  "M3 6v12c0 1.66 4.03 3 9 3s9-1.34 9-3V6",
  "M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3",
] as const;

function resolveCanonicalKind(item: DeliveryArtifactItem): DeliverableKind {
  if (item.deliverableKind) return item.deliverableKind;
  if (item.kind === "report") return "document";
  if (item.kind === "image") return "figure";
  if (item.kind === "script") return "script";
  return "data";
}

function artifactTone(kind: DeliverableKind): SemanticChipTone {
  const p = palette();
  if (kind === "document" || kind === "report") return p.chips.note;
  if (kind === "figure") return p.chips.paper;
  if (kind === "script" || kind === "notebook") return p.chips.script;
  return { bg: p.surfaceSubtle, fg: p.inkMuted };
}

function artifactIconUri(kind: DeliverableKind, color: string): string | undefined {
  if (kind === "figure") return lucideUri(IMAGE_ICON_PATHS, color);
  if (kind === "table") return lucideUri(TABLE_ICON_PATHS, color);
  if (kind === "script" || kind === "notebook") return lucideUri(CODE_ICON_PATHS, color);
  if (kind === "data") return lucideUri(DATA_ICON_PATHS, color);
  return undefined;
}

const KIND_LABELS: Record<DeliverableKind, readonly [string, string]> = {
  document: ["文档", "Document"],
  report: ["报告", "Report"],
  figure: ["图表", "Figure"],
  table: ["表格", "Table"],
  notebook: ["笔记本", "Notebook"],
  data: ["数据", "Data"],
  script: ["脚本", "Script"],
  other: ["文件", "File"],
};

export function formatDeliverableSubtitle(item: DeliveryArtifactItem, zh: boolean): string {
  const kind = resolveCanonicalKind(item);
  const label = zh ? KIND_LABELS[kind][0] : KIND_LABELS[kind][1];
  const parts = [label];
  if (item.ext) parts.push(item.ext.toUpperCase());
  if (item.primary === true) parts.push(zh ? "主交付" : "Primary");
  if (item.exists === false) parts.push(zh ? "未找到" : "Missing");
  return parts.join(" · ");
}

export interface DeliveryArtifactCardProps {
  readonly artifacts: readonly DeliveryArtifactItem[];
  readonly messageId: string;
  readonly client?: DroneClient;
  readonly cwd?: string;
  /** Maximum cards displayed before collapsing into an expand row (default 3). */
  readonly maxVisible?: number;
  /** Set false to always show all cards without the overflow toggle. */
  readonly collapsible?: boolean;
  readonly onOpenArtifact?: (artifact: DeliveryArtifactItem, mode: DeliveryOpenMode) => void;
}

/**
 * Claude Desktop / Antigravity-inspired minimal rounded deliverable document card list.
 * Single-click opens the artifact preview; right-click copies relative path or opens externally.
 */
export function DeliveryArtifactCard(props: DeliveryArtifactCardProps) {
  const expandedMap = signal<Record<string, boolean>>({});
  const zh = () => language() === "zh";
  const maxVisible = () => props.maxVisible ?? DEFAULT_VISIBLE_DELIVERABLES;
  const isExpanded = () => Boolean(expandedMap()[props.messageId]);
  const imageArtifacts = () => props.artifacts.filter((a) => isDeliverableImageArtifact(a));
  const galleryImages = () => imageArtifacts().map((a) => deliverableToInlineImage(a));
  const hasOverflow = () => props.collapsible !== false && props.artifacts.length > maxVisible();
  const visibleArtifacts = () =>
    hasOverflow() && !isExpanded() ? props.artifacts.slice(0, maxVisible()) : props.artifacts;
  const hiddenCount = () => Math.max(0, props.artifacts.length - maxVisible());

  const toggleExpanded = () => {
    const key = props.messageId;
    expandedMap.set({ ...expandedMap(), [key]: !expandedMap()[key] });
  };

  const buildMenuGroups = (item: DeliveryArtifactItem): readonly (readonly ContextMenuItemSpec[])[] => {
    const relPath = item.relativePath || item.path;
    return [
      [
        {
          id: "open-preview",
          label: zh() ? "打开预览" : "Open preview",
          onSelect: () => props.onOpenArtifact?.(item, "preview"),
        },
      ],
      [
        {
          id: "copy-relative-path",
          label: zh() ? "复制相对路径" : "Copy relative path",
          onSelect: () => {
            void Clipboard.writeText(relPath).catch(() => {});
          },
        },
        {
          id: "open-external",
          label: zh() ? "用系统默认应用打开" : "Open with default app",
          onSelect: () => {
            void openLocalAttachment(item.resolvedPath);
          },
        },
      ],
    ];
  };

  return (
    <If when={props.artifacts.length > 0}>
      <View
        testID={`delivery-artifacts-${props.messageId}`}
        style={{ gap: 6, paddingTop: 4 }}
      >
        <If when={galleryImages().length > 0}>
          <InlineImageGallery
            testID={`delivery-image-gallery-${props.messageId}`}
            images={galleryImages()}
            client={props.client}
            cwd={props.cwd}
            onOpenFile={(path) => {
              const matched = imageArtifacts().find((a) => a.resolvedPath === path || a.path === path);
              if (matched) props.onOpenArtifact?.(matched, "preview");
            }}
          />
        </If>
        <Each of={visibleArtifacts()} key={(item) => item.id}>
          {(item) => {
            const cKind = () => resolveCanonicalKind(item());
            const tone = () => artifactTone(cKind());
            const title = () => beautifyDeliverableTitle(item().name, item().title);
            const subtitle = () => formatDeliverableSubtitle(item(), zh());
            const customIcon = () => artifactIconUri(cKind(), tone().fg);
            return (
              <ContextMenu
                testID={`delivery-card-menu-${item().id}`}
                groups={buildMenuGroups(item())}
                trigger={
                  <PressableRow
                    testID={`delivery-card-${item().id}`}
                    accessibilityLabel={`${title()} ${subtitle()}`}
                    radius={RADIUS.avatar}
                    onPress={() => props.onOpenArtifact?.(item(), "preview")}
                    style={{
                      ...surfaceProps("card"),
                      width: "100%",
                      borderWidth: 1,
                      borderColor: palette().border,
                      paddingHorizontal: SPACE.md,
                      paddingVertical: SPACE.mdOptical,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: SPACE.md,
                    }}
                    hoverBackground={palette().surfaceSubtle}
                    hoverStyle={{ borderColor: palette().borderStrong }}
                    activeBackground={palette().surfaceHover}
                  >
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: RADIUS.control,
                        backgroundColor: tone().bg,
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <UiIcon
                        testID={`delivery-card-icon-${item().id}`}
                        name="file-text"
                        iconUri={customIcon()}
                        size={16}
                        color={tone().fg}
                        strokeWidth={1.6}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                      <Text
                        testID={`delivery-card-title-${item().id}`}
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontWeight: "600",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {title()}
                      </Text>
                      <Text
                        testID={`delivery-card-subtitle-${item().id}`}
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: palette().inkSubtle,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {subtitle()}
                      </Text>
                    </View>
                  </PressableRow>
                }
              />
            );
          }}
        </Each>

        <If when={hasOverflow()}>
          <PressableRow
            testID={`delivery-artifacts-toggle-${props.messageId}`}
            radius={RADIUS.tag}
            onPress={toggleExpanded}
            hoverBackground={palette().surfaceSubtle}
            style={{
              alignSelf: "flex-start",
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.xs,
              paddingHorizontal: SPACE.smOptical,
              paddingVertical: SPACE.xs,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              {isExpanded()
                ? zh()
                  ? "收起"
                  : "Collapse"
                : zh()
                  ? `展开其余 ${hiddenCount()} 个交付文件`
                  : `Show ${hiddenCount()} more deliverables`}
            </Text>
            <UiIcon
              name={isExpanded() ? "chevron-up" : "chevron-down"}
              size={12}
              color={palette().inkMuted}
              strokeWidth={1.8}
            />
          </PressableRow>
        </If>
      </View>
    </If>
  );
}
