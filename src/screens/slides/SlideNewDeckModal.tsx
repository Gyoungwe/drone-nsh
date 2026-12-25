import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { PendingSlideDraft } from "../../app/slide-studio-linkage";
import type { DroneClient, KnowledgeNode, LiteratureRecord, ProjectSpace, WorkspaceEntry } from "../../client";
import type {
  CreateSlideDeckInput,
  SlideAssetRefInput,
  SlideBindingMode,
  SlideGenerationMode,
  SlideTemplateInfo,
} from "../../client/protocol.generated";
import { EditorialModal, fieldStyle, inputFocusStyle, Segmented, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { SlideAssetPickerSection, type SlideAssetTab } from "./SlideAssetPickerSection";
import { st } from "./slide-strings";

export interface SlideNewDeckModalProps {
  readonly open: boolean;
  readonly client: DroneClient;
  readonly projects: readonly ProjectSpace[];
  readonly templates: readonly SlideTemplateInfo[];
  readonly pendingDraft: PendingSlideDraft | null;
  readonly creating: boolean;
  readonly onClose: () => void;
  readonly onImportTemplate: () => Promise<SlideTemplateInfo | null> | void;
  readonly onCreate: (input: CreateSlideDeckInput) => Promise<void> | void;
  readonly testID?: string;
}

const MAX_SELECTED_ASSETS = 12;
const ASSET_EXT_RE = /\.(?:png|jpe?g|svg|pdf|csv|tsv)$/i;

function flattenKnowledgeNodes(nodes: readonly KnowledgeNode[], out: SlideAssetRefInput[] = []): SlideAssetRefInput[] {
  for (const node of nodes) {
    if (node.kind === "note") {
      out.push({ kind: "knowledge_note", label: node.title, pathOrId: node.path });
    } else if (node.children?.length) {
      flattenKnowledgeNodes(node.children, out);
    }
    if (out.length >= 24) break;
  }
  return out;
}

/**
 * State B: New Deck modal built on EditorialModal (zero raw <Dialog>).
 * Supports dual-mode workspace binding, generation mode, 3-category research asset picker (max 12),
 * and custom .pptx template selection/import.
 */
export function SlideNewDeckModal(props: SlideNewDeckModalProps) {
  const title = signal("");
  const prompt = signal("");
  const bindingMode = signal<SlideBindingMode>("standalone");
  const selectedProjectId = signal<string>("");
  const customDir = signal("");
  const generationMode = signal<SlideGenerationMode>("quick");
  const templateId = signal<string>("");
  const assetTab = signal<SlideAssetTab>("project_file");
  const selectedAssets = signal<readonly SlideAssetRefInput[]>([]);
  const projectAssets = signal<readonly SlideAssetRefInput[]>([]);
  const literatureAssets = signal<readonly SlideAssetRefInput[]>([]);
  const knowledgeAssets = signal<readonly SlideAssetRefInput[]>([]);

  const activeProjects = () => props.projects.filter((p) => !p.archived);
  const selectedProject = () => activeProjects().find((p) => p.id === selectedProjectId()) ?? activeProjects()[0] ?? null;

  let wasOpen = false;
  effect(() => {
    const isOpen = props.open;
    const draft = props.pendingDraft;
    if (!isOpen) {
      wasOpen = false;
      return;
    }
    if (wasOpen) return;
    wasOpen = true;
    queueMicrotask(() => {
      prompt.set("");
      customDir.set("");
      templateId.set("");
      generationMode.set("quick");
      if (draft) {
        title.set(draft.prefillTitle ?? "");
        bindingMode.set(draft.bindingMode);
        const matched = activeProjects().find((p) => p.id === draft.projectId || p.cwd === draft.projectCwd);
        selectedProjectId.set(matched?.id ?? activeProjects()[0]?.id ?? "");
        selectedAssets.set((draft.suggestedAssets ?? []).slice(0, MAX_SELECTED_ASSETS));
        assetTab.set(draft.bindingMode === "project-bound" ? "project_file" : "literature");
      } else {
        const firstProj = activeProjects()[0];
        title.set("");
        selectedProjectId.set(firstProj?.id ?? "");
        bindingMode.set(firstProj ? "project-bound" : "standalone");
        selectedAssets.set([]);
        assetTab.set(firstProj ? "project_file" : "literature");
      }
    });
  });

  effect(() => {
    if (!props.open) return;
    void props.client.literature.list().then((rows: LiteratureRecord[]) => {
      literatureAssets.set(
        rows.slice(0, 24).map((r) => ({ kind: "literature", label: r.title || r.id, pathOrId: r.id })),
      );
    }).catch(() => literatureAssets.set([]));

    void props.client.knowledge.tree().then((tree) => {
      knowledgeAssets.set(flattenKnowledgeNodes(tree));
    }).catch(() => knowledgeAssets.set([]));
  });

  effect(() => {
    const isOpen = props.open;
    const mode = bindingMode();
    const proj = selectedProject();
    if (!isOpen || mode !== "project-bound" || !proj?.cwd) {
      queueMicrotask(() => projectAssets.set([]));
      return;
    }
    void props.client.workspace.listFiles(proj.cwd).then((entries: WorkspaceEntry[]) => {
      const filtered = entries
        .filter((e) => e.kind === "file" && ASSET_EXT_RE.test(e.name))
        .slice(0, 24)
        .map((e): SlideAssetRefInput => ({ kind: "project_file", label: e.name, pathOrId: e.path }));
      projectAssets.set(filtered);
    }).catch(() => projectAssets.set([]));
  });

  const purgeProjectFileAssets = () => {
    selectedAssets.set(selectedAssets().filter((a) => a.kind !== "project_file"));
  };

  const isSelected = (asset: SlideAssetRefInput) =>
    selectedAssets().some((a) => a.kind === asset.kind && a.pathOrId === asset.pathOrId);

  const toggleAsset = (asset: SlideAssetRefInput) => {
    const current = selectedAssets();
    if (isSelected(asset)) {
      selectedAssets.set(current.filter((a) => !(a.kind === asset.kind && a.pathOrId === asset.pathOrId)));
      return;
    }
    if (current.length >= MAX_SELECTED_ASSETS) return;
    selectedAssets.set([...current, asset]);
  };

  const currentAssetChoices = (): readonly SlideAssetRefInput[] => {
    if (assetTab() === "project_file") return projectAssets();
    if (assetTab() === "literature") return literatureAssets();
    return knowledgeAssets();
  };

  const handlePickDir = async () => {
    const picked = await props.client.workspace.pickProjectFolder?.();
    if (picked) customDir.set(picked);
  };

  const handleSubmit = async () => {
    const trimmed = title().trim();
    if (!trimmed || props.creating) return;
    const mode = bindingMode();
    const proj = mode === "project-bound" ? selectedProject() : null;
    await props.onCreate({
      title: trimmed,
      prompt: prompt().trim() || undefined,
      bindingMode: proj ? "project-bound" : "standalone",
      projectId: proj?.id,
      projectCwd: proj?.cwd,
      customDir: !proj && customDir().trim() ? customDir().trim() : undefined,
      sourceSessionId: props.pendingDraft?.sourceSessionId,
      aspectRatio: "16:9",
      generationMode: generationMode(),
      templateId: templateId() || undefined,
      assets: selectedAssets(),
    });
  };

  return (
    <EditorialModal
      testID={props.testID ?? "slide-new-deck-modal"}
      open={props.open}
      title={st("newDeck.title")}
      size="lg"
      onClose={props.onClose}
      actions={[
        { id: "cancel", label: st("gallery.cancel"), variant: "ghost", onPress: props.onClose },
        {
          id: "create",
          label: props.creating ? st("newDeck.creating") : st("newDeck.submit"),
          variant: "primary",
          disabled: !title().trim() || props.creating,
          onPress: () => void handleSubmit(),
        },
      ]}
    >
      <Scroll style={{ maxHeight: 480 }} contentStyle={{ gap: 16, paddingRight: 4 }}>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {st("newDeck.topicLabel")}
          </Text>
          <Input
            testID="slide-new-title-input"
            value={title()}
            placeholder={st("newDeck.topicPlaceholder")}
            onChange={(e) => title.set(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={fieldStyle({ density: "normal", tone: "surface" })}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {st("newDeck.goalLabel")}
          </Text>
          <Input
            testID="slide-new-goal-input"
            value={prompt()}
            placeholder={st("newDeck.goalPlaceholder")}
            onChange={(e) => prompt.set(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={fieldStyle({ density: "normal", tone: "surface" })}
          />
        </View>

        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {st("newDeck.bindingLabel")}
          </Text>
          <Segmented
            testID="slide-new-binding-segmented"
            label={st("newDeck.bindingLabel")}
            value={bindingMode()}
            onChange={(v) => {
              const next = v as SlideBindingMode;
              bindingMode.set(next);
              if (next === "standalone") {
                purgeProjectFileAssets();
                if (assetTab() === "project_file") assetTab.set("literature");
              }
            }}
            options={[
              { value: "project-bound", label: st("newDeck.binding.project") },
              { value: "standalone", label: st("newDeck.binding.standalone") },
            ]}
          />

          <If when={bindingMode() === "project-bound"}>
            <If
              when={activeProjects().length > 0}
              else={<Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{st("newDeck.noProjects")}</Text>}
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Each of={activeProjects()} key={(p) => p.id}>
                  {(proj) => {
                    const active = () => selectedProject()?.id === proj().id;
                    return (
                      <V2Button
                        testID={`slide-bind-project-${proj().id}`}
                        variant={active() ? "secondary" : "ghost"}
                        size="xs"
                        onPress={() => {
                          if (selectedProjectId() !== proj().id) {
                            selectedProjectId.set(proj().id);
                            purgeProjectFileAssets();
                          }
                        }}
                      >
                        {proj().name}
                      </V2Button>
                    );
                  }}
                </Each>
              </View>
            </If>
          </If>

          <If when={bindingMode() === "standalone"}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1 }}>
                {customDir() || st("newDeck.defaultStandaloneDir")}
              </Text>
              <V2Button testID="slide-new-pick-dir" variant="ghost" size="xs" icon="folder-open" onPress={() => void handlePickDir()}>
                {st("newDeck.customDir")}
              </V2Button>
            </View>
          </If>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {st("newDeck.modeLabel")}
          </Text>
          <Segmented
            testID="slide-new-mode-segmented"
            label={st("newDeck.modeLabel")}
            value={generationMode()}
            onChange={(v) => generationMode.set(v as SlideGenerationMode)}
            options={[
              { value: "quick", label: st("newDeck.mode.quick") },
              { value: "guided", label: st("newDeck.mode.guided") },
            ]}
          />
        </View>

        <SlideAssetPickerSection
          bindingMode={bindingMode()}
          assetTab={assetTab()}
          onAssetTabChange={(tab) => assetTab.set(tab)}
          choices={currentAssetChoices()}
          selectedAssets={selectedAssets()}
          onToggleAsset={toggleAsset}
        />

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {st("newDeck.templateLabel")}
            </Text>
            <V2Button testID="slide-new-import-template" variant="ghost" size="xs" icon="upload" onPress={() => void props.onImportTemplate()}>
              {st("settings.importTemplate")}
            </V2Button>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <V2Button
              testID="slide-tpl-default"
              variant={templateId() === "" ? "secondary" : "ghost"}
              size="xs"
              onPress={() => templateId.set("")}
            >
              {st("newDeck.templateDefault")}
            </V2Button>
            <Each of={props.templates} key={(tpl) => tpl.id}>
              {(tpl) => (
                <V2Button
                  testID={`slide-tpl-${tpl().id}`}
                  variant={templateId() === tpl().id ? "secondary" : "ghost"}
                  size="xs"
                  onPress={() => templateId.set(tpl().id)}
                >
                  {tpl().name}
                </V2Button>
              )}
            </Each>
          </View>
        </View>
      </Scroll>
    </EditorialModal>
  );
}
