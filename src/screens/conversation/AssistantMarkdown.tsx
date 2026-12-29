import { computed, Text, View } from "nsh";
import type { TextViewImage } from "nsh/base";
import { basenameOfPath, classifyMarkdownLinkTarget, resolveReadableArtifactPath } from "../../app/artifact-path-resolver";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { InteractiveSurface } from "../../primitives";
import { createEditorialMarkdownStyles, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { createBareFilenameResolver, type KnownFilePathContext } from "./bare-filename-resolver";
import {
  type BareFilenameResolver,
  isBareFilename,
  isBlockedSensitivePath,
  linkifyInlineBacktickPaths,
  stripLineAnchorFromPath,
} from "./chat-path-links";
import {
  INLINE_ENTITY_EXTENSIONS,
  type InlineEntityRef,
  renderInlineEntityCustomNode,
} from "./InlineEntityChips";
import { InlineImageGallery } from "./InlineImageGallery";
import { MarkdownBody } from "./MarkdownBody";

export interface AssistantMarkdownProps {
  readonly markdown: string;
  readonly streaming: boolean;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly knownFileContext?: KnownFilePathContext;
  readonly onOpenEntity?: (entity: InlineEntityRef, resolvedPath?: string) => void;
  readonly onOpenFile?: (path: string, anchor?: string) => void;
  readonly onOpenLink?: (url: string) => void;
}

function extractRemoteHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || rawUrl;
  } catch {
    return rawUrl;
  }
}

export function renderMarkdownImageNode(
  image: TextViewImage,
  options: {
    readonly client?: DroneClient;
    readonly cwd?: string;
    readonly onOpenFile?: (path: string, anchor?: string) => void;
    readonly onOpenLink?: (url: string) => void;
  },
) {
  const src = (image.src ?? "").trim();
  const zh = language() === "zh";
  const target = classifyMarkdownLinkTarget(src);

  if (target.kind === "external") {
    const safeUrl = target.url;
    const host = extractRemoteHost(safeUrl);
    const label = image.alt?.trim() || image.title?.trim() || host;
    return (
      <InteractiveSurface
        testID="markdown-remote-image-card"
        accessibilityLabel={`${label} (${host})`}
        onPress={() => options.onOpenLink?.(safeUrl)}
        style={{
          width: "100%",
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
          paddingHorizontal: 10,
          paddingVertical: 8,
          gap: 2,
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: palette().primary,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {`↗ ${label}`}
        </Text>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkSubtle,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {zh ? `外部图片 (${host}) · 点击在浏览器打开` : `External image (${host}) · Open in browser`}
        </Text>
      </InteractiveSurface>
    );
  }

  const resolved =
    target.kind === "local"
      ? resolveReadableArtifactPath(target.path, { sessionCwd: options.cwd })
      : null;
  const localPath = resolved?.ok && resolved.path ? resolved.path : target.kind === "local" ? target.path : "";
  if (
    target.kind !== "local" ||
    isBlockedSensitivePath(target.path) ||
    !resolved?.ok ||
    isBlockedSensitivePath(localPath)
  ) {
    return (
      <View
        testID="markdown-blocked-image-card"
        style={{
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          paddingHorizontal: 10,
          paddingVertical: 8,
        }}
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
          {image.alt?.trim() || (zh ? "图片路径不可用" : "Image path unavailable")}
        </Text>
      </View>
    );
  }

  return (
    <InlineImageGallery
      testID="markdown-local-image-card"
      images={[
        {
          path: localPath,
          relativePath: target.path,
          title: image.alt?.trim() || image.title?.trim() || basenameOfPath(localPath),
          source: "show_image",
        },
      ]}
      client={options.client}
      cwd={options.cwd}
      onOpenFile={(path) => {
        if (options.onOpenFile) options.onOpenFile(path);
        else options.onOpenLink?.(path);
      }}
    />
  );
}

export type AssistantLinkAction =
  | { readonly kind: "blocked" }
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "sidecar"; readonly url: string }
  | { readonly kind: "local"; readonly path: string; readonly anchor?: string };

/** Pure link-press security router shared by `AssistantMarkdown` and regression tests. */
export function resolveAssistantLinkAction(
  rawUrl: string,
  cwd?: string,
  bareFilenameResolver?: BareFilenameResolver,
): AssistantLinkAction {
  const target = classifyMarkdownLinkTarget(rawUrl);
  if (target.kind === "blocked") return { kind: "blocked" };
  if (target.kind === "sidecar") return { kind: "sidecar", url: target.url };
  if (target.kind === "local") {
    if (isBlockedSensitivePath(target.path)) return { kind: "blocked" };
    const stripped = stripLineAnchorFromPath(target.path);
    if (isBlockedSensitivePath(stripped.path)) return { kind: "blocked" };
    let finalPath = stripped.path;
    if (bareFilenameResolver && isBareFilename(finalPath)) {
      const resolvedBare = bareFilenameResolver.resolve(finalPath);
      if (resolvedBare) {
        if (isBlockedSensitivePath(resolvedBare)) return { kind: "blocked" };
        finalPath = resolvedBare;
      }
    }
    if (cwd) {
      const resolved = resolveReadableArtifactPath(finalPath, { sessionCwd: cwd });
      if (!resolved.ok || !resolved.path || isBlockedSensitivePath(resolved.path)) {
        return { kind: "blocked" };
      }
    }
    const hashIdx = rawUrl.indexOf("#");
    const anchor = stripped.anchor ?? (hashIdx >= 0 ? rawUrl.slice(hashIdx) : undefined);
    return { kind: "local", path: finalPath, anchor };
  }
  return { kind: "external", url: target.url };
}

/**
 * Thin shell wiring editorial styles, inline entity chips, backtick path links,
 * safe controlled image rendering, code-block actions, and streaming caret.
 */
export function AssistantMarkdown(props: AssistantMarkdownProps) {
  const bareResolver = computed(() =>
    createBareFilenameResolver(props.markdown, {
      sessionPaths: props.knownFileContext?.sessionPaths,
      workspacePaths: props.knownFileContext?.workspacePaths,
      cwd: props.cwd ?? props.knownFileContext?.cwd,
    }),
  );
  const processedMarkdown = computed(() =>
    linkifyInlineBacktickPaths(props.markdown, { bareFilenameResolver: bareResolver() }),
  );

  const handleLinkPress = (rawUrl: string) => {
    const action = resolveAssistantLinkAction(rawUrl, props.cwd, bareResolver());
    if (action.kind === "blocked") return;
    if (action.kind === "local") {
      if (props.onOpenFile) {
        props.onOpenFile(action.path, action.anchor);
        return;
      }
      props.onOpenLink?.(action.path);
      return;
    }
    props.onOpenLink?.(action.url);
  };

  return (
    <MarkdownBody
      markdown={processedMarkdown()}
      streaming={props.streaming}
      selectable={true}
      options={{
        math: true,
        alerts: true,
        links: true,
        streaming: props.streaming,
      }}
      extensions={INLINE_ENTITY_EXTENSIONS}
      renderCustom={(node) =>
        renderInlineEntityCustomNode(node, {
          client: props.client,
          cwd: props.cwd,
          bareFilenameResolver: bareResolver(),
          onOpenEntity: props.onOpenEntity,
        })
      }
      renderImage={(image) =>
        renderMarkdownImageNode(image, {
          client: props.client,
          cwd: props.cwd,
          onOpenFile: props.onOpenFile,
          onOpenLink: props.onOpenLink,
        })
      }
      codeBlockActions={[{ id: "copy" }]}
      streamingCaret={
        props.streaming ? (
          <View
            style={{
              width: 2,
              height: 14,
              backgroundColor: palette().stream.mid,
              borderRadius: RADIUS.none,
            }}
          />
        ) : undefined
      }
      onLinkPress={(e) => handleLinkPress(e.url)}
      styles={createEditorialMarkdownStyles(palette())}
    />
  );
}
