import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import { ArtifactPreviewSlot } from "../../../src/app/ArtifactPreviewSlot";
import type { ArtifactPreviewState } from "../../../src/app/use-drone-app";

const SAMPLE_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=";

const FIXTURES: Readonly<Record<string, ArtifactPreviewState>> = {
  png: {
    id: "file:fig1.png",
    title: "fig1.png",
    kind: "PNG",
    path: SAMPLE_PNG_DATA_URI,
    subtitle: "figures/fig1.png",
    loading: false,
    error: null,
  },
  json: {
    id: "file:config.json",
    title: "config.json",
    kind: "JSON",
    path: "/workspace/config.json",
    subtitle: "config.json",
    content: JSON.stringify(
      {
        pipeline: "rnaseq-v2",
        samples: Array.from({ length: 18 }, (_, i) => ({ id: `S${i + 1}`, reads: 120000 + i * 500 })),
      },
      null,
      2,
    ),
    loading: false,
    error: null,
  },
  md: {
    id: "file:notes.md",
    title: "notes.md",
    kind: "MD",
    path: "/workspace/notes.md",
    subtitle: "notes.md",
    content: "# Methods\n\n" + Array.from({ length: 30 }, (_, i) => `- Step ${i + 1}: QC and alignment`).join("\n"),
    loading: false,
    error: null,
  },
  nwk: {
    id: "file:tree.nwk",
    title: "tree.nwk",
    kind: "NWK",
    path: "/workspace/tree.nwk",
    subtitle: "tree.nwk",
    content: "((Human:0.1,Chimp:0.12):0.2,(Mouse:0.3,Rat:0.28):0.25);",
    loading: false,
    error: null,
  },
};

function ArtifactPreviewHarness() {
  const activeKey = signal<keyof typeof FIXTURES>("png");

  return (
    <View style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Button testID="switch-png" onPress={() => activeKey.set("png")}>PNG</Button>
        <Button testID="switch-json" onPress={() => activeKey.set("json")}>JSON</Button>
        <Button testID="switch-md" onPress={() => activeKey.set("md")}>MD</Button>
        <Button testID="switch-nwk" onPress={() => activeKey.set("nwk")}>NWK</Button>
      </View>
      <View style={{ flex: 1, width: "100%" }}>
        <ArtifactPreviewSlot artifact={FIXTURES[activeKey()]!} onClose={() => {}} />
      </View>
    </View>
  );
}

mount(ArtifactPreviewHarness);
