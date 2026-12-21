import { effect, Scroll, signal, Text, View } from "nsh";
import type { DroneClient, MemoryGroomSuggestion } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, InlineBanner, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { MemoryGroomSuggestionCard, type GroomItemError } from "./MemoryGroomSuggestionCard";

export interface MemoryGroomModalProps {
  readonly open: boolean;
  readonly client: DroneClient;
  readonly scope: MemoryGroomSuggestion["scope"];
  readonly projectCwd?: string;
  readonly scopeTitle: string;
  readonly onClose: () => void;
  readonly onApplied?: () => void;
}

function errorCodeOf(err: unknown): string | undefined {
  if (err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string") {
    return (err as { code: string }).code;
  }
  return undefined;
}

function isUnsupportedErrorCode(code: string | undefined): boolean {
  return (
    code === "GROOM_UNSUPPORTED" ||
    code === "METHOD_NOT_FOUND" ||
    code === "UNSUPPORTED_METHOD"
  );
}

function defaultUnsupportedText(zh: boolean): string {
  return zh
    ? "当前宿主或记忆内核暂不支持园艺预览（需要 @gyoungwe/pi-core >= 1.5.0）。"
    : "Memory grooming is not supported by the current host/pi-core version (requires @gyoungwe/pi-core >= 1.5.0).";
}

function formatApplyError(err: unknown, zh: boolean): GroomItemError {
  const code = errorCodeOf(err);
  if (code === "BASELINE_HASH_MISMATCH") {
    return {
      conflict: true,
      text: zh
        ? "受影响记忆已发生并发更新（基线哈希不匹配），已中止写入以防覆盖最新内容，请刷新预览。"
        : "Affected memory changed concurrently (baselineHash mismatch). Write aborted — refresh preview to review the latest state.",
    };
  }
  if (code === "GROOM_INVALID") {
    return {
      conflict: true,
      text: zh
        ? "该园艺建议已失效或目标条目已变更，请刷新预览后重新审核。"
        : "Grooming suggestion is no longer valid — refresh preview to review the latest state.",
    };
  }
  if (code === "USER_PROTECTED") {
    return {
      conflict: false,
      text: zh
        ? "该建议涉及用户手工编辑保护的条目，系统禁止通过园艺覆盖。"
        : "Blocked: includes user-edited protected memory entries.",
    };
  }
  if (isUnsupportedErrorCode(code)) {
    return {
      conflict: false,
      text: defaultUnsupportedText(zh),
    };
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return {
    conflict: false,
    text: msg || (zh ? "应用该园艺建议失败，请重试。" : "Failed to apply grooming suggestion."),
  };
}

/**
 * `/memory-groom` preview & item-by-item review modal.
 * Never performs silent batch rewrites; enforces `baselineHash` conflict handling
 * and `userProtected` (`edited:user`) safeguards.
 */
export function MemoryGroomModal(props: MemoryGroomModalProps) {
  const isZh = () => language() === "zh";
  const loading = signal(false);
  const supported = signal(true);
  const unsupportedReason = signal<string | null>(null);
  const suggestions = signal<readonly MemoryGroomSuggestion[]>([]);
  const dismissedIds = signal<Readonly<Record<string, true>>>({});
  const appliedIds = signal<Readonly<Record<string, true>>>({});
  const applyingId = signal<string | null>(null);
  const itemErrors = signal<Readonly<Record<string, GroomItemError>>>({});
  const loadError = signal<string | null>(null);
  let reqSeq = 0;

  const fetchPreview = async () => {
    const seq = ++reqSeq;
    loading.set(true);
    supported.set(true);
    unsupportedReason.set(null);
    suggestions.set([]);
    loadError.set(null);
    itemErrors.set({});
    dismissedIds.set({});
    appliedIds.set({});
    try {
      const api = props.client.memory?.groomPreview;
      if (!api) {
        if (seq !== reqSeq) return;
        supported.set(false);
        unsupportedReason.set(defaultUnsupportedText(isZh()));
        suggestions.set([]);
        return;
      }
      const res = await api({
        scope: props.scope,
        projectCwd: props.scope === "project" ? props.projectCwd : undefined,
      });
      if (seq !== reqSeq) return;
      supported.set(res.supported);
      unsupportedReason.set(res.unsupportedReason ?? null);
      suggestions.set(res.supported ? (res.suggestions ?? []) : []);
    } catch (err) {
      if (seq !== reqSeq) return;
      const code = errorCodeOf(err);
      if (isUnsupportedErrorCode(code)) {
        supported.set(false);
        unsupportedReason.set(defaultUnsupportedText(isZh()));
        suggestions.set([]);
        return;
      }
      loadError.set(
        err instanceof Error && err.message
          ? err.message
          : isZh() ? "无法生成记忆园艺预览，请重试。" : "Failed to load grooming preview.",
      );
    } finally {
      if (seq === reqSeq) loading.set(false);
    }
  };

  const handleRefresh = () => {
    if (loading() || applyingId() !== null) return;
    void fetchPreview();
  };

  effect(() => {
    const open = props.open;
    void props.scope;
    void props.projectCwd;
    if (open) {
      void fetchPreview();
    } else {
      reqSeq += 1;
      loading.set(false);
    }
  });

  const visibleSuggestions = () =>
    suggestions().filter((s) => !dismissedIds()[s.id] && !appliedIds()[s.id]);
  const appliedCount = () => Object.keys(appliedIds()).length;

  const handleApply = async (item: MemoryGroomSuggestion) => {
    if (item.userProtected || applyingId() !== null || loading()) return;
    const api = props.client.memory?.groomApply;
    if (!api) {
      itemErrors.set({
        ...itemErrors(),
        [item.id]: {
          conflict: false,
          text: defaultUnsupportedText(isZh()),
        },
      });
      return;
    }
    const applySeq = reqSeq;
    applyingId.set(item.id);
    const nextErrs = { ...itemErrors() };
    delete nextErrs[item.id];
    itemErrors.set(nextErrs);
    try {
      await api({
        proposalId: item.id,
        baselineHash: item.baselineHash,
        scope: item.scope ?? props.scope,
        projectCwd: (item.scope ?? props.scope) === "project" ? (item.projectCwd ?? props.projectCwd) : undefined,
      });
      props.onApplied?.();
      if (applySeq !== reqSeq) return;
      appliedIds.set({ ...appliedIds(), [item.id]: true });
    } catch (err) {
      if (applySeq !== reqSeq) return;
      itemErrors.set({ ...itemErrors(), [item.id]: formatApplyError(err, isZh()) });
    } finally {
      if (applyingId() === item.id) applyingId.set(null);
    }
  };

  return (
    <EditorialModal
      open={props.open}
      size="lg"
      testID="memory-groom-modal"
      closeTestID="groom-close-x-btn"
      title={isZh() ? "记忆园艺建议（预览）" : "Memory Grooming Preview"}
      subtitle={
        isZh()
          ? `${props.scopeTitle} · 仅展示可验证的闭集整理建议，需逐项确认后才会写入`
          : `${props.scopeTitle} · Deterministic suggestions reviewed item-by-item; never batch-applied`
      }
      badgeText={
        loading()
          ? isZh() ? "扫描中…" : "Scanning…"
          : loadError()
            ? isZh() ? "预览失败" : "Error"
            : !supported()
              ? isZh() ? "暂不可用" : "Unavailable"
              : isZh() ? `${visibleSuggestions().length} 条待审核` : `${visibleSuggestions().length} pending`
      }
      badgeTestID="groom-pending-badge"
      onClose={props.onClose}
      footer={
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {appliedCount() > 0
              ? isZh()
                ? `本次已逐项采纳 ${appliedCount()} 条建议`
                : `Applied ${appliedCount()} suggestion(s) this session`
              : isZh()
                ? "逐项采纳或忽略 · 绝不静默批量改写"
                : "Apply or dismiss individually · No silent batch rewrites"}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="groom-refresh-btn"
              variant="secondary"
              size="sm"
              disabled={loading() || applyingId() !== null}
              onPress={handleRefresh}
            >
              {isZh() ? "重新预览" : "Refresh Preview"}
            </V2Button>
            <V2Button
              testID="groom-close-btn"
              variant="ghost"
              size="sm"
              onPress={props.onClose}
            >
              {isZh() ? "关闭" : "Close"}
            </V2Button>
          </View>
        </View>
      }
    >
      <View style={{ gap: 10, maxHeight: 460 }}>
        <If when={Boolean(loadError())}>
          <InlineBanner
            testID="groom-load-error"
            tone="err"
            title={isZh() ? "预览加载失败" : "Preview Failed"}
          >
            {loadError() ?? ""}
          </InlineBanner>
        </If>

        <If when={!loading() && !loadError() && !supported()}>
          <InlineBanner
            testID="groom-unsupported-banner"
            tone="warn"
            title={isZh() ? "暂不可用" : "Unavailable"}
          >
            {unsupportedReason() ?? defaultUnsupportedText(isZh())}
          </InlineBanner>
        </If>

        <If when={loading()}>
          <View testID="groom-loading" style={{ paddingVertical: 28, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
              {isZh() ? "正在分析当前作用域的共享记忆…" : "Analyzing shared memory entries…"}
            </Text>
          </View>
        </If>

        <If when={!loading() && supported() && !loadError() && visibleSuggestions().length === 0}>
          <View testID="groom-empty" style={{ paddingVertical: 28, alignItems: "center", gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>
              {appliedCount() > 0
                ? isZh() ? "全部建议已审核完毕" : "All suggestions reviewed"
                : isZh() ? "当前记忆整洁，暂无整理建议" : "No grooming suggestions"}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {isZh()
                ? "未发现需要合并、取代或压缩的重复条目。"
                : "No duplicate, superseded, or compressible entries detected."}
            </Text>
          </View>
        </If>

        <If when={!loading() && !loadError() && supported() && visibleSuggestions().length > 0}>
          <Scroll testID="groom-suggestions-list" style={{ maxHeight: 420 }} contentStyle={{ gap: 12 }}>
            <Each of={visibleSuggestions()} key={(s) => s.id}>
              {(item) => (
                <MemoryGroomSuggestionCard
                  suggestion={item()}
                  applying={applyingId() === item().id}
                  anyApplying={applyingId() !== null}
                  error={itemErrors()[item().id]}
                  onApply={() => void handleApply(item())}
                  onDismiss={() => dismissedIds.set({ ...dismissedIds(), [item().id]: true })}
                  onRefreshPreview={handleRefresh}
                />
              )}
            </Each>
          </Scroll>
        </If>
      </View>
    </EditorialModal>
  );
}
