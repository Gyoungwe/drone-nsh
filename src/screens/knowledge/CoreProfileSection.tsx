import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { language } from "../../i18n";
import {
  Checkbox,
  fieldStyle,
  FilterPillGroup,
  inputFocusStyle,
  MetaTag,
  Segmented,
  UiIcon,
  V2Button,
} from "../../primitives";
import { CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export type CoreProfileCategory = "identity" | "writing" | "plotting" | "compute" | "convention";

export interface CoreProfileItem {
  readonly id: string;
  readonly layer: "global" | "project";
  readonly projectCwd?: string;
  readonly category: CoreProfileCategory;
  readonly text: string;
  readonly locked: boolean;
  readonly origin?: "auto_chat" | "ask_user" | "sleep_tidy" | "tool_save" | "user_manual";
  readonly updatedAt: string;
}

export interface CoreProfileUpsertInput {
  readonly id?: string;
  readonly layer: "global" | "project";
  readonly projectCwd?: string;
  readonly category: CoreProfileCategory;
  readonly text: string;
  readonly locked?: boolean;
}

export interface CoreProfileSectionProps {
  readonly items: readonly CoreProfileItem[];
  readonly maxTotal?: number;
  readonly activeProjectCwd?: string;
  readonly activeProjectName?: string;
  readonly busy?: boolean;
  readonly onUpsert: (input: CoreProfileUpsertInput) => void | Promise<void>;
  readonly onToggleLock: (id: string, locked: boolean, projectCwd?: string) => void | Promise<void>;
  readonly onDemote: (item: CoreProfileItem) => void | Promise<void>;
  readonly testID?: string;
}

const MAX_RULE_CHARS = 120;
const CATEGORIES: readonly CoreProfileCategory[] = ["identity", "writing", "plotting", "compute", "convention"];

export function coreProfileCategoryLabel(category: CoreProfileCategory, zh: boolean): string {
  switch (category) {
    case "identity": return zh ? "身份" : "Identity";
    case "writing": return zh ? "写作" : "Writing";
    case "plotting": return zh ? "绘图" : "Plotting";
    case "compute": return zh ? "算力" : "Compute";
    case "convention": return zh ? "规范" : "Convention";
  }
}

/** Section 1 of SharedMemoryPane: Core Profile & Rules (N / 30). */
export function CoreProfileSection(props: CoreProfileSectionProps) {
  const isZh = () => language() === "zh";
  const maxTotal = () => props.maxTotal ?? 30;
  const count = () => props.items.length;
  const fillPct = () => Math.min(100, Math.round((count() / Math.max(1, maxTotal())) * 100));
  const atCapacity = () => count() >= maxTotal();

  const formOpen = signal<boolean>(false);
  const editingId = signal<string | null>(null);
  const draftCategory = signal<CoreProfileCategory>("convention");
  const draftLayer = signal<"global" | "project">("global");
  const draftText = signal<string>("");
  const draftLocked = signal<boolean>(false);

  const openAddForm = () => {
    editingId.set(null);
    draftCategory.set("convention");
    draftLayer.set(props.activeProjectCwd ? "project" : "global");
    draftText.set("");
    draftLocked.set(false);
    formOpen.set(true);
  };

  const openEditForm = (item: CoreProfileItem) => {
    editingId.set(item.id);
    draftCategory.set(item.category);
    draftLayer.set(item.layer);
    draftText.set(item.text);
    draftLocked.set(item.locked);
    formOpen.set(true);
  };

  const closeForm = () => {
    formOpen.set(false);
    editingId.set(null);
    draftText.set("");
  };

  const charCount = () => draftText().trim().length;
  const canSave = () => !props.busy && charCount() > 0 && charCount() <= MAX_RULE_CHARS;

  const handleSave = async () => {
    if (!canSave()) return;
    const layer = draftLayer();
    await props.onUpsert({
      id: editingId() ?? undefined,
      layer,
      projectCwd: layer === "project" ? props.activeProjectCwd : undefined,
      category: draftCategory(),
      text: draftText().trim(),
      locked: draftLocked(),
    });
    closeForm();
  };

  return (
    <View
      testID={props.testID ?? "core-profile-section"}
      style={{ paddingBottom: SPACE.md, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.sm }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 180 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "我的画像与铁律" : "Core Profile & Rules"}
          </Text>
          <View
            testID="core-profile-capacity-pill"
            style={{
              paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xxs, borderRadius: RADIUS.pill,
              backgroundColor: atCapacity() ? palette().warnSurface : palette().surfaceSubtle,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: atCapacity() ? palette().warn : palette().inkMuted }}>
              {`${count()} / ${maxTotal()}`}
            </Text>
          </View>
          <View testID="core-profile-progress-track" style={{ width: 56, height: SPACE.xs, borderRadius: RADIUS.swatch, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
            <View style={{ width: `${fillPct()}%`, height: SPACE.xs, borderRadius: RADIUS.swatch, backgroundColor: atCapacity() ? palette().warn : palette().primary }} />
          </View>
        </View>

        <V2Button testID="core-profile-add-btn" variant="secondary" size="xs" icon="plus" disabled={props.busy} onPress={() => (formOpen() ? closeForm() : openAddForm())}>
          {formOpen() ? (isZh() ? "收起" : "Close") : (isZh() ? "新增铁律" : "Add Rule")}
        </V2Button>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
        <UiIcon name="lock" size={12} color={palette().inkSubtle} />
        <Text testID="core-profile-subtitle" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, flex: 1 }}>
          {isZh() ? "每次新对话 100% 自动携带；加锁铁律 AI 无权静默修改" : "Auto-carried into every new chat; locked rules cannot be silently modified by AI"}
        </Text>
      </View>

      <If when={formOpen()}>
        <View testID="core-profile-form" style={{ padding: SPACE.md, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <FilterPillGroup
              testID="core-profile-category-picker"
              ariaLabel={isZh() ? "选择铁律分类" : "Rule category"}
              onToggle={(id) => draftCategory.set(id as CoreProfileCategory)}
              items={CATEGORIES.map((cat) => ({ id: cat, label: coreProfileCategoryLabel(cat, isZh()), active: draftCategory() === cat, testID: `core-profile-cat-${cat}` }))}
            />
            <If when={Boolean(props.activeProjectCwd)}>
              <Segmented<"global" | "project">
                testID="core-profile-scope-picker"
                label={isZh() ? "作用域" : "Scope"}
                value={draftLayer()}
                onChange={(v) => draftLayer.set(v)}
                options={[
                  { value: "global", label: isZh() ? "全局" : "Global" },
                  { value: "project", label: props.activeProjectName || (isZh() ? "当前项目" : "Project") },
                ]}
              />
            </If>
          </View>

          <Input
            testID="core-profile-text-input"
            value={draftText()}
            placeholder={isZh() ? "一句精炼事实或铁律（不超过 120 字）…" : "Concise fact or rule (up to 120 chars)…"}
            onChange={(e) => draftText.set(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={fieldStyle({ density: "compact", tone: "surface" })}
          />

          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Checkbox
              testID="core-profile-lock-checkbox"
              checked={draftLocked()}
              onCheckedChange={(v) => draftLocked.set(v)}
              label={isZh() ? "加锁保护（AI 无权静默修改）" : "Lock rule (AI cannot silently alter)"}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
              <Text testID="core-profile-char-counter" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: charCount() > MAX_RULE_CHARS ? palette().destructive : palette().inkSubtle }}>
                {`${charCount()} / ${MAX_RULE_CHARS}`}
              </Text>
              <V2Button testID="core-profile-cancel-btn" variant="ghost" size="xs" onPress={closeForm}>
                {isZh() ? "取消" : "Cancel"}
              </V2Button>
              <V2Button testID="core-profile-save-btn" variant="primary" size="xs" disabled={!canSave()} busy={props.busy} onPress={() => void handleSave()}>
                {editingId() ? (isZh() ? "更新铁律" : "Update") : (isZh() ? "保存铁律" : "Save")}
              </V2Button>
            </View>
          </View>
        </View>
      </If>

      <If when={props.items.length === 0 && !formOpen()}>
        <Text testID="core-profile-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingVertical: SPACE.xs }}>
          {isZh() ? "暂无核心铁律，点击「新增铁律」固定高频习惯与科研规范。" : "No core rules yet. Add your persistent research preferences."}
        </Text>
      </If>

      <View testID="core-profile-list">
        <Each of={props.items} key={(item) => item.id}>
          {(item) => (
            <View
              testID={`core-profile-row-${item().id}`}
              style={{ minHeight: CARBON_DENSITY.short.row, flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingVertical: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border }}
            >
              <MetaTag testID={`core-profile-row-cat-${item().id}`} tone={item().category === "compute" ? "accent" : "default"}>
                {coreProfileCategoryLabel(item().category, isZh())}
              </MetaTag>
              <Text testID={`core-profile-row-text-${item().id}`} style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {item().text}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                <V2Button
                  testID={`core-profile-edit-${item().id}`}
                  variant="ghost" size="xs" icon="pencil" iconOnly={true} disabled={props.busy}
                  accessibilityLabel={isZh() ? "编辑铁律" : "Edit rule"}
                  onPress={() => openEditForm(item())}
                />
                <V2Button
                  testID={`core-profile-lock-${item().id}`}
                  variant="ghost" size="xs" icon="lock" selected={item().locked} disabled={props.busy}
                  accessibilityLabel={item().locked ? (isZh() ? "解锁铁律" : "Unlock rule") : (isZh() ? "加锁铁律" : "Lock rule")}
                  onPress={() => void props.onToggleLock(item().id, !item().locked, item().projectCwd)}
                >
                  {item().locked ? (isZh() ? "已加锁" : "Locked") : (isZh() ? "加锁" : "Lock")}
                </V2Button>
                <V2Button testID={`core-profile-demote-${item().id}`} variant="ghost" size="xs" disabled={props.busy} onPress={() => void props.onDemote(item())}>
                  {isZh() ? "降级" : "Demote"}
                </V2Button>
              </View>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
