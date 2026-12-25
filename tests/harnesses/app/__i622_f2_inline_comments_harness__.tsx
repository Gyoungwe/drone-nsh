import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import { ArtifactPreviewSlot } from "../../../src/app/ArtifactPreviewSlot";
import { ArtifactCommentSelectionBar, type MarkdownSelectionDraft } from "../../../src/app/ArtifactCommentPopover";
import { buildSelectionQuoteRef } from "../../../src/app/artifact-preview-actions";
import {
  clearStagedCommentRefs,
  getStagedCommentRefsForSession,
  stageCommentRefs,
} from "../../../src/app/artifact-comments-store";
import type { ArtifactComment, DroneClient } from "../../../src/client";
import { CommentRefChip } from "../../../src/screens/conversation/CommentRefChip";
import type { ArtifactPreviewState } from "../../../src/app/use-drone-app";

const SAMPLE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=";

const MD_FIXTURE: ArtifactPreviewState = {
  id: "file:stage1.md",
  title: "stage1.md",
  kind: "MD",
  path: "/Users/demo/project/reports/stage1.md",
  subtitle: "reports/stage1.md",
  content: "# Stage 1\n\n适用阶段：第一阶段——先拿到 4 个关键现象，第 8 周末决定机制深挖投向。\n\n配套清单：现象 1-2 引物已送合成。",
  loading: false,
  error: null,
};

const IMG_FIXTURE: ArtifactPreviewState = {
  id: "file:fig1.png",
  title: "fig1.png",
  kind: "PNG",
  path: SAMPLE_PNG,
  subtitle: "figures/fig1.png",
  loading: false,
  error: null,
};

const EMPTY_MD_FIXTURE: ArtifactPreviewState = {
  id: "file:empty.md",
  title: "empty.md",
  kind: "MD",
  path: "/Users/demo/project/reports/empty.md",
  subtitle: "reports/empty.md",
  content: "",
  loading: false,
  error: null,
};

function createInMemoryCommentsClient(): DroneClient {
  const db = new Map<string, ArtifactComment>([
    [
      "c-md-1",
      {
        id: "c-md-1",
        projectCwd: "/Users/demo/project",
        relativePath: "reports/stage1.md",
        sessionId: "sess-f2",
        anchor: { kind: "quote", exact: "第一阶段——先拿到 4 个关键现象" },
        body: "你好",
        status: "draft",
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    [
      "c-img-1",
      {
        id: "c-img-1",
        projectCwd: "/Users/demo/project",
        relativePath: SAMPLE_PNG,
        sessionId: "sess-f2",
        anchor: { kind: "image_pin", x: 0.4, y: 0.5, imageWidth: 800, imageHeight: 600 },
        body: "放大图例字号",
        status: "draft",
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    [
      "c-empty-1",
      {
        id: "c-empty-1",
        projectCwd: "/Users/demo/project",
        relativePath: "reports/empty.md",
        sessionId: "sess-f2",
        anchor: { kind: "block" },
        body: "空文档首条批注",
        status: "draft",
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    [
      "c-empty-2",
      {
        id: "c-empty-2",
        projectCwd: "/Users/demo/project",
        relativePath: "reports/empty.md",
        sessionId: "sess-f2",
        anchor: { kind: "block" },
        body: "空文档第二条批注",
        status: "draft",
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      },
    ],
  ]);

  return {
    driverKind: "mock",
    comments: {
      list: async ({ relativePath }: { relativePath: string }) =>
        [...db.values()].filter((c) => c.relativePath === relativePath),
      save: async (input: {
        id?: string;
        projectCwd: string;
        relativePath: string;
        sessionId?: string;
        anchor: ArtifactComment["anchor"];
        body: string;
        status?: ArtifactComment["status"];
      }) => {
        const id = input.id ?? `cmt-${db.size + 1}`;
        const saved: ArtifactComment = {
          id,
          projectCwd: input.projectCwd,
          relativePath: input.relativePath,
          sessionId: input.sessionId,
          anchor: input.anchor,
          body: input.body,
          status: input.status ?? "draft",
          createdAt: 1_700_000_000_000,
          updatedAt: Date.now(),
        };
        db.set(id, saved);
        return saved;
      },
      delete: async ({ id }: { id: string }) => ({ deleted: db.delete(id), id }),
      resolve: async ({ id, resolved }: { id: string; resolved?: boolean }) => {
        const cur = db.get(id)!;
        const next: ArtifactComment = { ...cur, status: resolved ? "resolved" : "draft" };
        db.set(id, next);
        return next;
      },
      reanchor: async () => ({ comments: [...db.values()], reanchoredCount: 0, outdatedCount: 0 }),
    },
  } as unknown as DroneClient;
}

function I622F2Harness() {
  clearStagedCommentRefs();
  const mode = signal<"md" | "img" | "empty">("md");
  const mockSelection = signal<MarkdownSelectionDraft | null>(null);
  const client = createInMemoryCommentsClient();

  const stageQuote = (sel: MarkdownSelectionDraft) => {
    const ref = buildSelectionQuoteRef({
      relativePath: "reports/stage1.md",
      anchor: { kind: "quote", exact: sel.text },
      text: sel.text,
    });
    if (ref) stageCommentRefs([ref], "sess-f2");
    mockSelection.set(null);
  };

  return (
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Button testID="harness-mode-md" onPress={() => mode.set("md")}>MD</Button>
        <Button testID="harness-mode-img" onPress={() => mode.set("img")}>IMG</Button>
        <Button testID="harness-mode-empty" onPress={() => mode.set("empty")}>EMPTY</Button>
        <Button
          testID="harness-simulate-selection"
          onPress={() =>
            mockSelection.set({
              text: "第一阶段——先拿到 4 个关键现象",
              start: 10,
              end: 26,
              bounds: { x: 20, y: 4, width: 220, height: 16 },
            })
          }
        >
          Select
        </Button>
      </View>

      <View style={{ position: "relative", height: 68 }}>
        <ArtifactCommentSelectionBar
          selection={mockSelection()}
          containerHeight={68}
          onAddComment={() => mockSelection.set(null)}
          onQuoteSelection={stageQuote}
          onDismiss={() => mockSelection.set(null)}
        />
      </View>

      <CommentRefChip refs={getStagedCommentRefsForSession("sess-f2")} />

      <View style={{ flex: 1, width: "100%" }}>
        <ArtifactPreviewSlot
          artifact={mode() === "md" ? MD_FIXTURE : mode() === "img" ? IMG_FIXTURE : EMPTY_MD_FIXTURE}
          client={client}
          projectCwd="/Users/demo/project"
          sessionId="sess-f2"
          onClose={() => {}}
        />
      </View>
    </View>
  );
}

mount(I622F2Harness);
