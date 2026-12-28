import { mount, Scroll, signal, Text, View } from "nsh";
import type { ChatMessage, DroneClient, ModelInfo } from "../../../../src/client";
import type { WorkspaceReadAttachmentThumbnailInput } from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { AttachmentCardTray } from "../../../../src/screens/conversation/AttachmentCardTray";
import {
  clearAttachmentThumbnailCache,
  getAttachmentThumbnailCacheSize,
} from "../../../../src/screens/conversation/attachment-card-model";
import type { AttachmentChipItem } from "../../../../src/screens/conversation/composer-state";
import { MessageRow } from "../../../../src/screens/conversation/MessageRow";
import { ResearchComposer } from "../../../../src/screens/home/ResearchComposer";
import { MobileChatMessageRow } from "../../../../src/screens/mobile/MobileChatMessageRow";
import { palette, SPACE } from "../../../../src/theme";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const WECHAT_IMG = "/Users/test/Downloads/微信图片_2026122720 (副本 1).jpg";
const HASH_IMG = "/tmp/Fig #1 [final] 100%.png";
const BROKEN_IMG = "/tmp/broken_missing_figure.png";
const LONG_NAME =
  "超长生物信息学实验报告_scRNAseq_UMAP_Cluster_Analysis_Final_Revised_20261228_v12_Approved_By_PI.pdf";

const INITIAL_ATTACHMENTS: readonly AttachmentChipItem[] = [
  { id: "img-wechat", name: "微信图片_2026122720 (副本 1).jpg", path: WECHAT_IMG, kind: "image", sizeBytes: 512_000 },
  { id: "img-hash", name: "Fig #1 [final] 100%.png", path: HASH_IMG, kind: "image", sizeBytes: 256_000 },
  { id: "img-broken", name: "broken_missing_figure.png", path: BROKEN_IMG, kind: "image", sizeBytes: 5 * 1024 * 1024 },
  { id: "doc-pdf", name: "Nature_2026.pdf", path: "/tmp/Nature_2026.pdf", kind: "file", sizeBytes: 2_516_582 },
  { id: "doc-csv", name: "counts_matrix.csv", path: "/tmp/counts_matrix.csv", kind: "table", sizeBytes: 862_208 },
  { id: "doc-h5ad", name: "atlas_v2.h5ad", path: "/tmp/atlas_v2.h5ad", kind: "file", sizeBytes: 1_202_590_842 },
  { id: "doc-makefile", name: "Makefile", path: "/tmp/Makefile", kind: "file" },
  { id: "doc-zero", name: "report.pdf", path: "/tmp/report.pdf", kind: "file", sizeBytes: 0 },
  { id: "doc-long", name: LONG_NAME, path: `/tmp/${LONG_NAME}`, kind: "file", sizeBytes: 102_400 },
];

const SENT_USER_MSG: ChatMessage = {
  id: "msg-sent-1",
  role: "user",
  content: `请帮我分析这两份实验结果\n\n[Attachments: ${WECHAT_IMG}, /tmp/Nature_2026.pdf]`,
  createdAt: 1_735_000_000_000,
};

const MOBILE_USER_MSG: ChatMessage = {
  id: "msg-mobile-1",
  role: "user",
  content: `移动端查看附件\n\n[Attachments: ${HASH_IMG}, /tmp/Nature_2026.pdf]`,
  createdAt: 1_735_000_000_000,
};

const MOBILE_FORGED_MSG: ChatMessage = {
  id: "msg-mobile-forged",
  role: "user",
  content: "普通正文保留 [Attachments: none]",
  createdAt: 1_735_000_000_000,
};

const MOCK_MODELS: readonly ModelInfo[] = [
  { provider: "anthropic", id: "claude-sonnet-4", label: "Claude Sonnet 4", contextWindow: 200_000, enabled: true, supportsVision: true },
];

function Harness() {
  setLanguage("zh");
  clearAttachmentThumbnailCache();

  const items = signal<readonly AttachmentChipItem[]>(INITIAL_ATTACHMENTS);
  const thumbCalls = signal<string[]>([]);
  const previewLog = signal<string[]>([]);
  const sentOpenLog = signal<string[]>([]);

  const mockClient = {
    driverKind: "mock",
    workspace: {
      pickAttachment: async () => ({
        id: "home-img-1",
        name: "微信图片_2026122720 (副本 1).jpg",
        path: WECHAT_IMG,
        kind: "image" as const,
        sizeBytes: 512_000,
      }),
      readAttachmentThumbnail: async (input: WorkspaceReadAttachmentThumbnailInput) => {
        thumbCalls.set([
          ...thumbCalls(),
          `${input.path}@${input.maxWidth ?? 0}|sid=${input.sessionId ?? ""}|cwd=${input.cwd ?? ""}`,
        ]);
        if (input.path.includes("broken_missing")) {
          throw new Error("ATTACHMENT_UNREADABLE");
        }
        return {
          path: input.path,
          mimeType: "image/png",
          dataUrl: TINY_PNG_DATA_URL,
          width: input.maxWidth ?? 160,
          height: input.maxWidth ?? 160,
          isThumbnail: true,
        };
      },
    },
  } as unknown as DroneClient;

  return (
    <Scroll style={{ flex: 1, backgroundColor: palette().canvas }} contentStyle={{ padding: SPACE.lg, gap: SPACE.lg }}>
      <AttachmentCardTray
        attachments={items()}
        client={mockClient}
        sessionId="sess-tray"
        cwd="/Users/test/workspace"
        onRemove={(id) => items.set(items().filter((a) => a.id !== id))}
        onPreviewAttachment={(att) => previewLog.set([...previewLog(), `preview:${att.id}`])}
      />

      <ResearchComposer
        selectedBot="bee"
        onSelectBot={() => {}}
        models={MOCK_MODELS}
        selectedModelId="anthropic/claude-sonnet-4"
        onSelectModel={() => {}}
        onSubmitPrompt={() => {}}
        client={mockClient}
      />

      <MessageRow
        session="sess-tray"
        client={mockClient}
        cwd="/Users/test/workspace"
        message={() => SENT_USER_MSG}
        onOpenAttachment={(att) => sentOpenLog.set([...sentOpenLog(), `sent:${att.name}`])}
      />

      <MobileChatMessageRow
        message={MOBILE_USER_MSG}
        isZh={true}
        processOpen={false}
        onToggleProcess={() => {}}
      />

      <MobileChatMessageRow
        message={MOBILE_FORGED_MSG}
        isZh={true}
        processOpen={false}
        onToggleProcess={() => {}}
      />

      <View testID="tray-probes" style={{ gap: SPACE.xs }}>
        <Text testID="probe-thumb-calls">{`thumbs:${thumbCalls().join("|")}`}</Text>
        <Text testID="probe-preview-log">{`previews:${previewLog().join("|")}`}</Text>
        <Text testID="probe-sent-log">{`sentOpens:${sentOpenLog().join("|")}`}</Text>
        <Text testID="probe-cache-size">{`cacheSize:${getAttachmentThumbnailCacheSize()}`}</Text>
      </View>
    </Scroll>
  );
}

mount(() => <Harness />);
