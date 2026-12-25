import { effect } from "nsh";
import { Window } from "nsh/desktop";
import type { DroneClient } from "../client";
import { language } from "../i18n";
import { droneToast } from "../primitives/ToastHost";
import { formatVersionTag } from "../screens/settings/update-summary-model";
import { SoftwareUpdateModal } from "../screens/shell/SoftwareUpdateModal";
import {
  bindGlobalUpdatesClient,
  consumePendingUpdateNotice,
  openGlobalUpdateModal,
  useGlobalUpdates,
} from "./use-global-updates";

export { openGlobalUpdateModal } from "./use-global-updates";

export interface GlobalUpdatesHostProps {
  readonly client: DroneClient;
  readonly connected: boolean;
  readonly notifyDesktop?: (opts: { id: string; title: string; body?: string }) => Promise<boolean>;
  readonly isWindowFocused?: () => boolean;
}

function defaultIsMainWindowFocused(): boolean {
  try {
    const main = Window.get("main") as { isFocused?: () => boolean } | null | undefined;
    if (main && typeof main.isFocused === "function") return Boolean(main.isFocused());
  } catch { /* fallback to foreground toast */ }
  return true;
}

/**
 * Root-mounted host that binds the global update store, dispatches once-only
 * foreground toast / background native OS notification, and renders SoftwareUpdateModal.
 */
export function GlobalUpdatesHost(props: GlobalUpdatesHostProps) {
  const updates = useGlobalUpdates();
  let disposed = false;

  effect(() => () => { disposed = true; });
  effect(() => bindGlobalUpdatesClient(props.client, props.connected));

  effect(() => {
    const pending = updates.pendingNotice();
    if (!pending) return;
    queueMicrotask(() => {
      if (disposed) return;
      const notice = consumePendingUpdateNotice();
      if (!notice || disposed) return;
      const zh = language() === "zh";
      const ver = formatVersionTag(notice.version);
      const isReady = notice.stage === "ready";
      const title = isReady
        ? (zh ? "新版本已就绪" : "Update Ready")
        : (zh ? "发现新版本" : "Update Available");
      const body = isReady
        ? (zh ? `${ver} 已在后台准备完成，点击查看更新内容并重启生效` : `${ver} is ready in the background. Click to review and restart.`)
        : (zh ? `新版本 ${ver} 已发布，点击查看更新内容` : `Version ${ver} is available. Click to view what's new.`);

      const pushInteractiveToast = () => {
        if (disposed) return;
        droneToast.push({
          id: "drone-update-ready",
          title,
          description: isReady
            ? (zh ? `${ver} 已在后台准备完成` : `${ver} is ready in the background`)
            : (zh ? `新版本 ${ver} 可用` : `Version ${ver} is available`),
          tone: "info",
          durationMs: 7000,
          action: {
            label: zh ? "查看更新内容" : "View Updates",
            onPress: openGlobalUpdateModal,
          },
        });
      };

      const focused = (props.isWindowFocused ?? defaultIsMainWindowFocused)();
      if (!focused && props.notifyDesktop) {
        void Promise.resolve(props.notifyDesktop({ id: "drone://update", title: `Drone ${title}`, body }))
          .then((shown) => { if (!shown) pushInteractiveToast(); })
          .catch(() => { pushInteractiveToast(); });
        return;
      }

      pushInteractiveToast();
    });
  });

  return <SoftwareUpdateModal />;
}
