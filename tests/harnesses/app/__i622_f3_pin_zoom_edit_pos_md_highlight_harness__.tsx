import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import { ArtifactPreviewSlot } from "../../../src/app/ArtifactPreviewSlot";
import {
  clearStagedCommentRefs,
  requestJumpToComment,
  toArtifactCommentRef,
} from "../../../src/app/artifact-comments-store";
import type { ArtifactComment, DroneClient } from "../../../src/client";
import type { ArtifactPreviewState } from "../../../src/app/use-drone-app";

const SAMPLE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=";

const MD_CONTENT = [
  "# Sample Verification Report",
  "",
  "## 1. Executive Overview",
  "",
  "This verification report summarizes the **Tumor** vs *Normal* comparison using `DESeq2` and [TCGA](https://example.org) cohorts.",
  "",
  "## 2. Differential Expression Table",
  "",
  "| Gene | Log2FC | BaseMean | Raw P-Value | Adjusted P |",
  "| --- | ---: | ---: | ---: | ---: |",
  "| TP53 | 2.41 | 1842.5 | 1.2e-08 | 4.8e-06 |",
  "| BRCA1 | -1.87 | 932.1 | 3.5e-06 | 2.1e-04 |",
].join("\n");

const MD_FIXTURE: ArtifactPreviewState = {
  id: "file:sample_report.md",
  title: "sample_report.md",
  kind: "MD",
  path: "/Users/demo/project/reports/sample_report.md",
  subtitle: "reports/sample_report.md",
  content: MD_CONTENT,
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

const MD_COMMENT: ArtifactComment = {
  id: "c-md-cross",
  projectCwd: "/Users/demo/project",
  relativePath: "reports/sample_report.md",
  sessionId: "sess-f3",
  anchor: {
    kind: "quote",
    exact: "This verification report summarizes the Tumor vs Normal comparison using DESeq2",
  },
  body: "核对肿瘤组样本数",
  status: "draft",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

const IMG_COMMENT: ArtifactComment = {
  id: "c-img-1",
  projectCwd: "/Users/demo/project",
  relativePath: SAMPLE_PNG,
  sessionId: "sess-f3",
  anchor: { kind: "image_pin", x: 0.45, y: 0.4, imageWidth: 800, imageHeight: 600 },
  body: "核对图注字号",
  status: "draft",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

function createCommentsClient(): DroneClient {
  const db = new Map<string, ArtifactComment>([
    [MD_COMMENT.id, MD_COMMENT],
    [IMG_COMMENT.id, IMG_COMMENT],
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

function I622F3Harness() {
  clearStagedCommentRefs();
  const mode = signal<"md" | "img">("md");
  const client = createCommentsClient();

  return (
    <View style={{ flex: 1, padding: 12, gap: 8, alignItems: "flex-start" }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Button testID="f3-mode-md" onPress={() => mode.set("md")}>MD</Button>
        <Button testID="f3-mode-img" onPress={() => mode.set("img")}>IMG</Button>
        <Button
          testID="f3-jump-md-chip"
          onPress={() => requestJumpToComment(toArtifactCommentRef(MD_COMMENT))}
        >
          Jump MD Chip
        </Button>
      </View>

      <View testID="f3-narrow-rail" style={{ width: 475, flex: 1 }}>
        <ArtifactPreviewSlot
          artifact={mode() === "md" ? MD_FIXTURE : IMG_FIXTURE}
          client={client}
          projectCwd="/Users/demo/project"
          sessionId="sess-f3"
          onClose={() => {}}
        />
      </View>
    </View>
  );
}

mount(I622F3Harness);
