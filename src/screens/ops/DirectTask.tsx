import { signal, Text, View, Scroll } from "nsh";
import { Input } from "nsh/base";
import type { DirectReview, DroneClient } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, fieldStyle, InlineBanner, V2Button } from "../../primitives";
import { palette } from "../../theme";

const copy = (zh: string, en: string) => (language() === "zh" ? zh : en);
const control = () => fieldStyle({ tone: "surface" });

export interface DirectTaskProps {
  hostId: string;
  hostLabel?: string;
  ops: DroneClient["ops"];
  sessionId?: string | null;
  projectDir?: string;
  buttonLabel?: string;
  buttonSize?: "xs" | "sm";
  buttonVariant?: "primary" | "secondary" | "ghost";
  testID?: string;
}

export function DirectTask(props: DirectTaskProps) {
  const open = signal(false);
  const busy = signal(false);
  const error = signal("");
  const root = signal("");
  const cwd = signal("");
  const command = signal("");
  const result = signal("");
  const resources = signal("");
  const review = signal<DirectReview | null>(null);

  const reviewOpts = () =>
    props.sessionId || props.projectDir
      ? {
          ...(props.sessionId ? { sessionId: props.sessionId } : {}),
          ...(props.projectDir ? { projectDir: props.projectDir } : {}),
        }
      : undefined;

  const close = () => {
    if (busy()) return;
    const draft = review();
    if (draft) {
      void props.ops
        .reviewDirect(draft.id, false, reviewOpts())
        .catch(() => error.set(copy("取消失败", "Could not discard")));
    }
    review.set(null);
    open.set(false);
  };

  const submit = async () => {
    if (busy()) return;
    error.set("");
    busy.set(true);
    try {
      const draft = review();
      if (draft) {
        await props.ops.reviewDirect(draft.id, true, reviewOpts());
        open.set(false);
        review.set(null);
        command.set("");
      } else {
        review.set(
          await props.ops.prepareDirect(props.hostId, {
            root: root(),
            cwd: cwd() || root(),
            command: command(),
            result: result(),
            resources: resources(),
          }),
        );
      }
    } catch {
      error.set(
        review()
          ? copy("未确认启动，请先检查作业列表。", "Start not confirmed. Check jobs before retrying.")
          : copy("请核对根目录、工作目录和结果路径。", "Check the root, working directory and result path."),
      );
      review.set(null);
    } finally {
      busy.set(false);
    }
  };

  const subtitle = () => review()?.host ?? props.hostLabel ?? props.hostId;

  return (
    <View>
      <V2Button
        testID={props.testID ?? `ops-direct-task-btn-${props.hostId}`}
        size={props.buttonSize ?? "xs"}
        variant={props.buttonVariant ?? "secondary"}
        onPress={() => {
          error.set("");
          open.set(true);
        }}
      >
        {props.buttonLabel ?? copy("+ 新建直连任务", "+ Direct Task")}
      </V2Button>
      <EditorialModal
        open={open()}
        onClose={close}
        closeOnBackdropClick={false}
        title={
          review()
            ? copy("审批直接后台任务", "Review background job")
            : copy("新建直接后台任务", "New direct background job")
        }
        subtitle={subtitle()}
        actions={[
          { id: "cancel", label: copy("取消", "Cancel"), onPress: close, disabled: busy() },
          {
            id: "submit",
            label: busy()
              ? copy("处理中…", "Working…")
              : review()
                ? copy("允许一次", "Allow once")
                : copy("检查并审批", "Review"),
            variant: "primary",
            disabled: busy() || !root().trim() || !command().trim(),
            onPress: () => void submit(),
          },
        ]}
      >
        <Scroll style={{ maxHeight: 380 }} contentStyle={{ gap: 10 }}>
          <Text style={{ color: palette().ink, fontSize: 13, lineHeight: 20 }}>
            {copy(
              "该主机无调度器，任务将以你的账户直接在后台运行。命令可以访问根目录以外的文件。资源说明不构成限额。",
              "No scheduler. Commands run under your account and may access files outside the root. Resource notes are not limits.",
            )}
          </Text>
          <If when={!review()}>
            <View style={{ gap: 9 }}>
              <Input
                testID="direct-task-root-input"
                style={control()}
                value={root()}
                placeholder={copy("根目录（远端绝对路径）", "Remote root (absolute)")}
                onChange={(event) => root.set(event.value)}
              />
              <Input
                testID="direct-task-cwd-input"
                style={control()}
                value={cwd()}
                placeholder={copy("工作目录（默认根目录）", "Working directory (defaults to root)")}
                onChange={(event) => cwd.set(event.value)}
              />
              <Input
                testID="direct-task-cmd-input"
                style={control()}
                value={command()}
                placeholder={copy("完整命令，不要填写密钥", "Full command, without secrets")}
                onChange={(event) => command.set(event.value)}
              />
              <Input
                style={control()}
                value={resources()}
                placeholder={copy("资源说明（选填）", "Resource notes (optional)")}
                onChange={(event) => resources.set(event.value)}
              />
              <Input
                style={control()}
                value={result()}
                placeholder={copy(
                  "结果文件相对路径（选填，预览末尾 32 KiB）",
                  "Relative result file (optional, last 32 KiB)",
                )}
                onChange={(event) => result.set(event.value)}
              />
            </View>
          </If>
          <If when={!!review()}>
            <Text style={{ color: palette().ink, fontSize: 13, fontFamily: "monospace", lineHeight: 21 }}>
              {[
                copy("根目录", "Root") + ": " + review()?.root,
                copy("工作目录", "Working directory") + ": " + review()?.cwd,
                copy("资源", "Resources") + ": " + (review()?.resources || "—"),
                copy("结果", "Result") + ": " + (review()?.result || "—"),
                "",
                review()?.command,
              ].join("\n")}
            </Text>
          </If>
          <If when={!!error()}>
            <InlineBanner tone="err">{error()}</InlineBanner>
          </If>
        </Scroll>
      </EditorialModal>
    </View>
  );
}
