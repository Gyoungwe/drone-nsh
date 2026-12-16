import { describe, expect, test } from "nsh/test";
import {
  classifyZoomBucket,
  computeVisibleGroupLabels,
  resolveGraphLabelMode,
  truncateGraphCaption,
  type GraphClusterLike,
  type GraphGroupMembersLike,
  type GraphPoint,
} from "./graphLabels";

describe("graphLabels zoom hysteresis and hull collision culling", () => {
  test("classifyZoomBucket applies ±10% hysteresis so jitter near thresholds never flickers", () => {
    expect(classifyZoomBucket(0.4)).toBe("overview");
    expect(classifyZoomBucket(0.8)).toBe("regional");
    expect(classifyZoomBucket(1.5)).toBe("detail");

    // Near 0.55 boundary: stays overview until >= 0.605, stays regional until < 0.495
    let bucket = classifyZoomBucket(0.45, null);
    expect(bucket).toBe("overview");
    for (const z of [0.54, 0.56, 0.59, 0.60, 0.52]) {
      bucket = classifyZoomBucket(z, bucket);
      expect(bucket).toBe("overview");
    }
    bucket = classifyZoomBucket(0.61, bucket);
    expect(bucket).toBe("regional");
    for (const z of [0.58, 0.55, 0.50, 0.56]) {
      bucket = classifyZoomBucket(z, bucket);
      expect(bucket).toBe("regional");
    }
    bucket = classifyZoomBucket(0.49, bucket);
    expect(bucket).toBe("overview");

    // Near 1.20 boundary: stays regional until >= 1.32, stays detail until < 1.08
    bucket = classifyZoomBucket(1.0, null);
    expect(bucket).toBe("regional");
    for (const z of [1.18, 1.22, 1.30, 1.15]) {
      bucket = classifyZoomBucket(z, bucket);
      expect(bucket).toBe("regional");
    }
    bucket = classifyZoomBucket(1.33, bucket);
    expect(bucket).toBe("detail");
    for (const z of [1.25, 1.15, 1.09, 1.20]) {
      bucket = classifyZoomBucket(z, bucket);
      expect(bucket).toBe("detail");
    }
    bucket = classifyZoomBucket(1.07, bucket);
    expect(bucket).toBe("regional");
  });

  test("resolveGraphLabelMode hides dense regular labels below 0.90x and restores at >= 1.05x", () => {
    // Sparse graphs always stay auto
    expect(resolveGraphLabelMode(0.3, 1.0, "auto", 40)).toBe("auto");

    // Dense 477-node graph with hysteresis band [0.90, 1.05)
    let mode = resolveGraphLabelMode(0.95, 1.0, "auto", 477);
    expect(mode).toBe("auto");
    mode = resolveGraphLabelMode(0.89, 1.0, mode, 477);
    expect(mode).toBe("never");
    // Jitter inside [0.90, 1.05) stays never
    mode = resolveGraphLabelMode(0.98, 1.0, mode, 477);
    expect(mode).toBe("never");
    mode = resolveGraphLabelMode(1.04, 1.0, mode, 477);
    expect(mode).toBe("never");
    // Zooming in >= 1.05x restores auto
    mode = resolveGraphLabelMode(1.06, 1.0, mode, 477);
    expect(mode).toBe("auto");
  });

  test("computeVisibleGroupLabels greedily culls overlapping hull labels, caps by bucket, and clears in detail", () => {
    const clusters: GraphClusterLike[] = [
      { id: "c0", name: "单细胞转录组核心簇", size: 90, hubId: "n0" },
      { id: "c1", name: "空间转录组重叠簇", size: 70, hubId: "n1" },
      { id: "c2", name: "蛋白质组分析", size: 55, hubId: "n2" },
      { id: "c3", name: "代谢组通路", size: 40, hubId: "n3" },
      { id: "c4", name: "表观遗传调控", size: 30, hubId: "n4" },
    ];
    const groups: GraphGroupMembersLike[] = clusters.map((c) => ({ id: c.id, nodes: [c.hubId] }));
    const positions: Record<string, GraphPoint> = {
      n0: { x: 0, y: 0 },
      n1: { x: 10, y: 2 }, // overlaps c0 at zoom 0.45
      n2: { x: 400, y: 0 },
      n3: { x: 0, y: 200 },
      n4: { x: 400, y: 200 },
    };

    const overview = computeVisibleGroupLabels({
      bucket: "overview",
      zoom: 0.45,
      clusters,
      groups,
      getPosition: (id) => positions[id],
    });
    expect(overview.get("c0")).toBe("单细胞转录组核心簇");
    expect(overview.get("c1")).toBe(""); // culled because it collides with larger c0
    expect(overview.get("c2")).toBe("蛋白质组分析");
    expect(overview.get("c3")).toBe("代谢组通路");
    expect(overview.get("c4")).toBe("表观遗传调控");

    const regional = computeVisibleGroupLabels({
      bucket: "regional",
      zoom: 0.9,
      clusters,
      groups,
      getPosition: (id) => positions[id],
    });
    const regionalShown = [...regional.values()].filter((v) => v.length > 0);
    expect(regionalShown.length).toBeLessThanOrEqual(3);

    const detail = computeVisibleGroupLabels({
      bucket: "detail",
      zoom: 1.5,
      clusters,
      groups,
      getPosition: (id) => positions[id],
    });
    expect([...detail.values()].every((v) => v === "")).toBe(true);
  });

  test("truncateGraphCaption shortens long titles safely", () => {
    expect(truncateGraphCaption("Short Title", 18)).toBe("Short Title");
    expect(truncateGraphCaption("A very long bioinformatics cluster title", 12)).toBe("A very long…");
  });
});
