import { host, mount, signal, Text, View } from "nsh";
import { ArtifactPreviewSlot } from "../../../src/app/ArtifactPreviewSlot";
import { ArtifactOutdatedCommentsBar } from "../../../src/app/ArtifactOutdatedCommentsBar";
import { ArtifactImagePreview } from "../../../src/app/ArtifactImagePreview";
import { createOutdatedCommentsController } from "../../../src/app/artifact-comments-version";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { V2Button } from "../../../src/primitives";
import { ToastHost } from "../../../src/primitives/ToastHost";
import { palette, SPACE } from "../../../src/theme";
import { applyHarnessTheme } from "../shared/dark-palette";

const FALLBACK_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=";

const OLD_SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const NEW_SHA = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";

function initialComments(relativePath: string): ArtifactComment[] {
  return [
    {
      id: "c-active",
      projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq",
      relativePath,
      sessionId: "sess-i622",
      anchor: {
        kind: "image_pin",
        x: 0.72,
        y: 0.28,
        imageWidth: 1600,
        imageHeight: 1100,
        fileSha256: NEW_SHA,
        artifactDigest: { sha256: NEW_SHA, bytes: 182400, imageWidth: 1600, imageHeight: 1100, capturedAt: 1_767_000_000_000 },
      },
      body: "新版配对队列 TP53 显著点标注清晰，保留当前字号",
      status: "draft",
      createdAt: 1_767_000_000_000,
      updatedAt: 1_767_000_000_000,
    },
    {
      id: "c-old-1",
      projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq",
      relativePath,
      sessionId: "sess-i622",
      anchor: {
        kind: "image_region",
        x: 0.16,
        y: 0.22,
        width: 0.28,
        height: 0.24,
        imageWidth: 2400,
        imageHeight: 1800,
        fileSha256: OLD_SHA,
        artifactDigest: { sha256: OLD_SHA, bytes: 246000, imageWidth: 2400, imageHeight: 1800, capturedAt: 1_766_900_000_000 },
      },
      body: "左上角 MYC 簇标签略重叠，请调大外边距并加粗坐标轴刻度",
      status: "outdated",
      outdatedReason: "artifact_digest_changed",
      outdatedDetectedSha256: NEW_SHA,
      createdAt: 1_766_900_000_000,
      updatedAt: 1_767_000_000_000,
    },
    {
      id: "c-old-2",
      projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq",
      relativePath,
      sessionId: "sess-i622",
      anchor: {
        kind: "image_pin",
        x: 0.56,
        y: 0.64,
        imageWidth: 2400,
        imageHeight: 1800,
        fileSha256: OLD_SHA,
        artifactDigest: { sha256: OLD_SHA, bytes: 246000, imageWidth: 2400, imageHeight: 1800, capturedAt: 1_766_900_000_000 },
      },
      body: "旧版图例阈值线需写明 FDR < 0.05 与 |log2FC| > 1",
      status: "outdated",
      outdatedReason: "artifact_digest_changed",
      outdatedDetectedSha256: NEW_SHA,
      createdAt: 1_766_900_000_000,
      updatedAt: 1_767_000_000_000,
    },
    {
      id: "c-archived",
      projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq",
      relativePath,
      sessionId: "sess-i622",
      anchor: { kind: "image_pin", x: 0.2, y: 0.8, fileSha256: OLD_SHA },
      body: "已归档历史记录",
      status: "resolved",
      archivedHistory: true,
      createdAt: 1_766_800_000_000,
      updatedAt: 1_766_850_000_000,
    },
  ];
}

export default function Wave3OutdatedCommentsHarness() {
  const params = (host.params ?? {}) as {
    theme?: "light" | "dark";
    screenshot?: boolean;
    imagePath?: string;
    showGhost?: boolean;
  };
  setLanguage("zh");
  applyHarnessTheme(params.theme === "dark" ? "dark" : "light");

  const imgPath = params.imagePath || FALLBACK_PNG;
  const activeArtifactPath = signal(imgPath);
  const activeArtifactId = signal("file:volcano_v2.png");
  const dbByPath = new Map<string, Map<string, ArtifactComment>>([
    [imgPath, new Map<string, ArtifactComment>(initialComments(imgPath).map((c) => [c.id, c]))],
    ["results/heatmap_v2.png", new Map<string, ArtifactComment>()],
  ]);
  const getDb = (rel: string) => dbByPath.get(rel) ?? dbByPath.get(imgPath)!;
  const log = signal<string[]>([]);
  const commentsSig = signal<readonly ArtifactComment[]>([...getDb(imgPath).values()]);
  const annotateSig = signal(false);

  const client = {
    events: { subscribe: () => () => {} },
    comments: {
      list: async (input?: { relativePath?: string }) => [...getDb(input?.relativePath || activeArtifactPath()).values()],
      save: async (input: { id?: string; relativePath?: string; anchor: ArtifactCommentAnchor; body: string; status?: ArtifactComment["status"] }) => {
        const rel = input.relativePath || activeArtifactPath();
        const db = getDb(rel);
        const id = input.id ?? `c-${Date.now()}`;
        const saved: ArtifactComment = {
          id,
          projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq",
          relativePath: rel,
          sessionId: "sess-i622",
          anchor: { ...input.anchor, fileSha256: NEW_SHA },
          body: input.body,
          status: input.status ?? "draft",
          reanchored: Boolean(input.id),
          createdAt: db.get(id)?.createdAt ?? Date.now(),
          updatedAt: Date.now(),
        };
        db.set(id, saved);
        commentsSig.set([...db.values()]);
        log.update((prev) => [...prev, `save:${id}:${saved.status}`]);
        return saved;
      },
      delete: async (input: { id: string; relativePath?: string }) => {
        const db = getDb(input.relativePath || activeArtifactPath());
        db.delete(input.id);
        commentsSig.set([...db.values()]);
        return { deleted: true, id: input.id };
      },
      resolve: async (input: { id: string; relativePath?: string; resolved?: boolean; archiveHistory?: boolean }) => {
        const db = getDb(input.relativePath || activeArtifactPath());
        const prev = db.get(input.id)!;
        const next: ArtifactComment = {
          ...prev,
          status: input.resolved === false ? "draft" : "resolved",
          archivedHistory: input.archiveHistory ? true : prev.archivedHistory,
          updatedAt: Date.now(),
        };
        db.set(input.id, next);
        commentsSig.set([...db.values()]);
        log.update((prevLog) => [...prevLog, `resolve:${input.id}:archive=${Boolean(input.archiveHistory)}`]);
        return next;
      },
      reanchor: async (input?: { relativePath?: string }) => ({ comments: [...getDb(input?.relativePath || activeArtifactPath()).values()], reanchoredCount: 0, outdatedCount: 0 }),
    },
  } as unknown as DroneClient;

  if (params.screenshot) {
    const ctrl = createOutdatedCommentsController({
      getComments: () => commentsSig(),
      saveComment: async (input) => (await client.comments!.save({ ...input, projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq", relativePath: imgPath })),
      resolveComment: async (id, resolved, opts) => {
        await client.comments!.resolve({ projectCwd: "/Users/researcher/Projects/tcga-lihc-rnaseq", relativePath: imgPath, id, resolved, archiveHistory: opts?.archiveHistory });
      },
      setAnnotateMode: (n) => annotateSig.set(n),
      onStartNewAnchor: () => {},
    });
    if (params.showGhost) ctrl.toggleGhost();
    return (
      <View testID="i688-outdated-screenshot-host" style={{ flex: 1, padding: SPACE.lg, gap: SPACE.sm, backgroundColor: palette().surface }}>
        <ArtifactOutdatedCommentsBar
          comments={commentsSig()}
          isImage={true}
          defaultExpanded={true}
          showOutdatedGhost={ctrl.showOutdatedGhost()}
          reanchoringComment={ctrl.reanchoringComment()}
          onToggleGhost={ctrl.toggleGhost}
          onStartReanchor={ctrl.startReanchor}
          onCancelReanchor={ctrl.cancelReanchor}
          onArchiveHistory={ctrl.archiveComment}
        />
        <ArtifactImagePreview
          path={imgPath}
          title="volcano_paired_v2.png"
          maxHeight={560}
          annotateMode={annotateSig()}
          showOutdatedGhost={ctrl.showOutdatedGhost()}
          reanchoringComment={ctrl.reanchoringComment()}
          comments={commentsSig()}
          onCreateAnchor={(a) => void ctrl.handlePickedAnchor(a)}
        />
      </View>
    );
  }

  return (
    <View testID="i688-outdated-comments-host" style={{ flex: 1, padding: SPACE.md, gap: SPACE.sm, backgroundColor: palette().canvas }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        <Text testID="i688-outdated-log">{log().join("|")}</Text>
        <V2Button
          testID="harness-switch-file-btn"
          size="xs"
          variant="secondary"
          onPress={() => {
            activeArtifactId.set("file:heatmap_v2.png");
            activeArtifactPath.set("results/heatmap_v2.png");
          }}
        >
          Switch File
        </V2Button>
        <V2Button
          testID="harness-complete-reanchor-btn"
          size="xs"
          variant="secondary"
          onPress={() => {
            const target = [...getDb(activeArtifactPath()).values()].find((c) => c.id === "c-old-1");
            if (!target) return;
            void client.comments!.save({
              id: target.id,
              projectCwd: target.projectCwd,
              relativePath: target.relativePath,
              anchor: { kind: "image_region", x: 0.24, y: 0.3, width: 0.2, height: 0.18, imageWidth: 1600, imageHeight: 1100 },
              body: target.body,
              status: "draft",
            });
          }}
        >
          Simulate Save
        </V2Button>
      </View>
      <ArtifactPreviewSlot
        artifact={{
          id: activeArtifactId(),
          title: activeArtifactId() === "file:volcano_v2.png" ? "volcano_v2.png" : "heatmap_v2.png",
          kind: "PNG",
          path: activeArtifactPath(),
          dataUrl: FALLBACK_PNG,
          subtitle: activeArtifactPath(),
          loading: false,
          error: null,
        }}
        onClose={() => {}}
        client={client}
        projectCwd="/Users/researcher/Projects/tcga-lihc-rnaseq"
        sessionId="sess-i622"
      />
      <ToastHost />
    </View>
  );
}

mount(() => <Wave3OutdatedCommentsHarness />);
