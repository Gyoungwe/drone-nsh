import { signal } from "nsh";
import { describe, expect, test } from "nsh/test";
import type { ArtifactComment, DroneClient } from "../../client";
import type { SlideDeckSnapshot } from "../../client/protocol.generated";
import { createSlideAnnotations } from "./use-slide-annotations";

function makeSnapshot(slideIndices: readonly number[], revision = 1): SlideDeckSnapshot {
  return {
    deck: {
      id: "deck-1",
      slug: "deck-1",
      title: "Deck 1",
      bindingMode: "standalone",
      deckDir: "/tmp/deck-1",
      workspaceCwd: "/tmp/deck-1",
      sessionId: "sess-1",
      aspectRatio: "16:9",
      generationMode: "quick",
      createdAt: 1,
      updatedAt: 1,
    },
    revision,
    headRevId: `r000${revision}`,
    hasDesignSpec: false,
    slides: slideIndices.map((index) => ({
      index,
      id: `slide_${index}`,
      title: `Slide ${index}`,
      stage: "final" as const,
      svgRelativePath: `svg_final/slide_${String(index).padStart(2, "0")}.svg`,
      hasNote: false,
      updatedAt: 1,
    })),
    pptxFiles: [],
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 10));

describe("use-slide-annotations reactive effect subscriptions", () => {
  test("hot-refresh effect stays subscribed after initial null lockedTarget and closes draft only when locked slide disappears", async () => {
    const snap = signal<SlideDeckSnapshot>(makeSnapshot([1, 2], 1));
    const currentIndex = signal(2);
    const client = {
      comments: {
        list: async () => [],
        delete: async () => undefined,
      },
    } as unknown as DroneClient;

    const annotations = createSlideAnnotations({
      client: () => client,
      snapshot: () => snap(),
      currentIndex: () => currentIndex(),
      activeRelPath: () => `svg_final/slide_${String(currentIndex()).padStart(2, "0")}.svg`,
      activeCanvasSize: () => ({ width: 800, height: 450 }),
      naturalDims: () => ({ width: 1600, height: 900 }),
      annotateMode: () => true,
    });
    await flush();

    // Open a new comment draft on slide 2 after initial mount (when lockedTarget was null)
    annotations.openNewComment({ kind: "image_pin", x: 0.5, y: 0.5 });
    expect(annotations.pendingAnchor()?.page).toBe(2);

    // Hot-refresh where slide 2 still exists: draft MUST stay open
    snap.set(makeSnapshot([1, 2], 2));
    await flush();
    expect(annotations.pendingAnchor()?.page).toBe(2);

    // Hot-refresh where slide 2 disappears: effect MUST fire and close the comment card
    snap.set(makeSnapshot([1], 3));
    await flush();
    expect(annotations.pendingAnchor()).toBeNull();
    expect(annotations.editingComment()).toBeNull();
  });

  test("switching slides resets comment draft and deleting edited comment clears editingComment snapshot", async () => {
    const existing: ArtifactComment = {
      id: "c-1",
      projectCwd: "/tmp/deck-1",
      relativePath: "svg_final/slide_01.svg",
      anchor: { kind: "image_pin", x: 0.25, y: 0.25, page: 1 },
      body: "Fix axis label",
      status: "draft",
      createdAt: 1,
      updatedAt: 1,
    };
    const snap = signal<SlideDeckSnapshot>(makeSnapshot([1, 2], 1));
    const currentIndex = signal(1);
    const client = {
      comments: {
        list: async () => [existing],
        delete: async () => undefined,
      },
    } as unknown as DroneClient;

    const annotations = createSlideAnnotations({
      client: () => client,
      snapshot: () => snap(),
      currentIndex: () => currentIndex(),
      activeRelPath: () => `svg_final/slide_${String(currentIndex()).padStart(2, "0")}.svg`,
      activeCanvasSize: () => ({ width: 800, height: 450 }),
      naturalDims: () => ({ width: 1600, height: 900 }),
      annotateMode: () => true,
    });
    await flush();

    // Open edit card and delete that same comment -> editingComment must not stay stale
    annotations.openEditComment(existing);
    expect(annotations.editingComment()?.id).toBe("c-1");
    await annotations.handleDeleteComment("c-1");
    expect(annotations.editingComment()).toBeNull();

    // Open new draft on slide 1, then switch to slide 2 -> draft closes
    annotations.openNewComment({ kind: "image_pin", x: 0.4, y: 0.4 });
    expect(annotations.pendingAnchor()?.page).toBe(1);
    currentIndex.set(2);
    await flush();
    expect(annotations.pendingAnchor()).toBeNull();
  });
});
