import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ChatMessage } from "../../client";
import { language } from "../../i18n";
import { palette, RADIUS, surfaceProps, type SemanticChipTone } from "../../theme";

export type DeliveryArtifactKind = "report" | "script" | "image" | "data";
export type DeliveryOpenMode = "preview" | "source";

export interface DeliveryArtifactItem {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly resolvedPath: string;
  readonly ext: string;
  readonly kind: DeliveryArtifactKind;
}

const DELIVERABLE_PATH_RE =
  /(?<![A-Za-z0-9_:/.-])((?:\.{0,2}\/)?(?:[A-Za-z0-9_\-]+\/)+[A-Za-z0-9_.\-]+\.(md|html|pdf|R|r|py|sh|nf|png|svg|jpg|jpeg|tsv|csv|json))(?![A-Za-z0-9_.\-])/g;

function classifyArtifactKind(ext: string): DeliveryArtifactKind {
  const lower = ext.toLowerCase();
  if (lower === "md" || lower === "html" || lower === "pdf") return "report";
  if (lower === "r" || lower === "py" || lower === "sh" || lower === "nf") return "script";
  if (lower === "png" || lower === "svg" || lower === "jpg" || lower === "jpeg") return "image";
  return "data";
}

function resolveArtifactPath(rawPath: string, cwd?: string): string {
  if (rawPath.startsWith("/") || !cwd) return rawPath;
  const cleanRel = rawPath.replace(/^\.\//, "");
  return `${cwd.replace(/\/$/, "")}/${cleanRel}`;
}

/** Extract unique deliverable artifacts (reports, scripts, plots, data tables) from an assistant message. */
export function extractDeliveryArtifacts(
  message: Pick<ChatMessage, "role" | "content">,
  cwd?: string,
  maxItems = 4,
): DeliveryArtifactItem[] {
  if (message.role !== "assistant" || !message.content) return [];
  // Strip fenced code blocks so code examples aren't misread as delivered files
  const cleaned = message.content.replace(/```[\s\S]*?```/g, " ");
  const seen = new Set<string>();
  const items: DeliveryArtifactItem[] = [];

  for (const m of cleaned.matchAll(DELIVERABLE_PATH_RE)) {
    const rawPath = m[1]?.trim();
    const ext = m[2]?.trim();
    if (!rawPath || !ext || rawPath.startsWith("http")) continue;
    const key = rawPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const name = rawPath.split("/").pop() || rawPath;
    items.push({
      id: `artifact:${rawPath}`,
      name,
      path: rawPath,
      resolvedPath: resolveArtifactPath(rawPath, cwd),
      ext: ext.toUpperCase(),
      kind: classifyArtifactKind(ext),
    });
    if (items.length >= maxItems) break;
  }

  return items;
}

function artifactTone(kind: DeliveryArtifactKind): SemanticChipTone {
  const p = palette();
  if (kind === "report") return p.chips.note;
  if (kind === "script") return p.chips.script;
  if (kind === "image") return p.chips.paper;
  return { bg: p.surfaceSubtle, fg: p.inkMuted };
}

function artifactKindLabel(kind: DeliveryArtifactKind, zh: boolean): string {
  const labels: Record<DeliveryArtifactKind, [string, string]> = {
    report: ["报告", "Report"],
    script: ["脚本", "Script"],
    image: ["图表", "Figure"],
    data: ["数据表", "Data"],
  };
  return zh ? labels[kind][0] : labels[kind][1];
}

export interface DeliveryArtifactCardProps {
  readonly artifacts: readonly DeliveryArtifactItem[];
  readonly messageId: string;
  readonly onOpenArtifact?: (artifact: DeliveryArtifactItem, mode: DeliveryOpenMode) => void;
}

/** ClawsGO-style horizontal serif deliverable card strip for opening reports/scripts/figures in the right rail. */
export function DeliveryArtifactCard(props: DeliveryArtifactCardProps) {
  const zh = () => language() === "zh";

  return (
    <If when={props.artifacts.length > 0}>
      <View
        testID={`delivery-artifacts-${props.messageId}`}
        style={{ gap: 6, paddingTop: 2 }}
      >
        <Each of={props.artifacts} key={(item) => item.id}>
          {(item) => {
            const tone = () => artifactTone(item().kind);
            const hasSourceToggle = () => item().kind !== "image" && item().ext !== "PDF";
            return (
              <View
                testID={`delivery-card-${item().id}`}
                style={{
                  ...surfaceProps("card"),
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: palette().border,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <Button
                  testID={`delivery-card-open-${item().id}`}
                  onPress={() => props.onOpenArtifact?.(item(), "preview")}
                  style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 }}
                >
                  <View
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 3,
                      borderRadius: RADIUS.tag,
                      backgroundColor: tone().bg,
                      flexShrink: 0,
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: "600", color: tone().fg }}>
                      {artifactKindLabel(item().kind, zh())}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "600",
                        fontFamily: "Georgia",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {item().name}
                    </Text>
                    <Text
                      style={{
                        fontSize: 11,
                        color: palette().inkSubtle,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {item().path}
                    </Text>
                  </View>
                </Button>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
                  <Button
                    testID={`delivery-card-preview-${item().id}`}
                    onPress={() => props.onOpenArtifact?.(item(), "preview")}
                    style={{
                      height: 24,
                      paddingHorizontal: 8,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surfaceSubtle,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: "500", color: palette().primary }}>
                      {zh() ? "预览" : "Preview"}
                    </Text>
                  </Button>
                  <If when={hasSourceToggle()}>
                    <Button
                      testID={`delivery-card-source-${item().id}`}
                      onPress={() => props.onOpenArtifact?.(item(), "source")}
                      style={{
                        height: 24,
                        paddingHorizontal: 8,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: "transparent",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                        {zh() ? "源码" : "Source"}
                      </Text>
                    </Button>
                  </If>
                </View>
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
