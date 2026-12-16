import { expect, test } from "nsh/test";
import type { TerminalRef } from "nsh/base";
import type { TerminalSession } from "../../client/terminal-pty";
import { createWorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  createTerminalTabController,
  parseSshHostAddress,
  resolveTerminalUnmountMode,
  TERMINAL_RING_BUFFER_BYTES,
  trimTerminalRingBuffer,
} from "./EmbeddedTerminalPanel";
import { createTerminalControllerRegistry } from "./terminal-controller-registry";

interface MockPtyRecord {
  readonly id: string;
  readonly cwdOrTarget: string;
  closed: boolean;
  output: string;
  emitData?: (chunk: string) => void;
  session: TerminalSession;
}

function makeMockSession(id: string, cwdOrTarget: string, initialOutput = ""): MockPtyRecord {
  const rec: MockPtyRecord = {
    id,
    cwdOrTarget,
    closed: false,
    output: initialOutput,
    session: {
      listen(onData) {
        rec.emitData = onData;
      },
      write(data) {
        rec.output += data;
      },
      resize() {},
      recentOutput(maxBytes = 4096) {
        return rec.output.slice(-maxBytes);
      },
      close() {
        rec.closed = true;
      },
    },
  };
  return rec;
}

test("EmbeddedTerminalPanel controller manages multi-tab local/SSH PTYs, strips ANSI, and closes all on unmount", () => {
  const spawned: MockPtyRecord[] = [];
  const ctrl = createTerminalTabController({
    spawnLocal: (cwd) => {
      const rec = makeMockSession(`local-${spawned.length + 1}`, cwd, "\x1B[31mError:\x1B[0m DESeq2 failed\r\n");
      spawned.push(rec);
      return rec.session;
    },
    spawnSsh: (target) => {
      const rec = makeMockSession(`ssh-${spawned.length + 1}`, target, "\x1B[32msqueue\x1B[0m: job 42 FAILED\n");
      spawned.push(rec);
      return rec.session;
    },
  });

  // 1. Auto-follow project cwd on local shell tab
  const t1 = ctrl.openLocalTab("/Users/lab/lung-gut-atlas");
  expect(t1.title).toBe("lung-gut-atlas");
  expect(spawned[0]!.cwdOrTarget).toBe("/Users/lab/lung-gut-atlas");
  expect(ctrl.activeTabId()).toBe(t1.id);

  // 2. Open SSH tab for a ComputeHost
  const t2 = ctrl.openSshTab({
    id: "hpc-1",
    label: "GPU-Cluster",
    address: "lab@hpc.edu",
    scheduler: "slurm",
    online: true,
    cpuUsage: 20,
    memUsage: 40,
  });
  expect(t2.title).toBe("ssh GPU-Cluster");
  expect(spawned[1]!.cwdOrTarget).toBe("lab@hpc.edu");
  expect(ctrl.tabs().length).toBe(2);
  expect(ctrl.activeTabId()).toBe(t2.id);

  // 3. Read recent output with ANSI codes stripped cleanly
  const sshSnap = ctrl.readCleanRecentOutput(t2.id, 4096);
  expect(sshSnap?.output).toBe("squeue: job 42 FAILED");
  const localSnap = ctrl.readCleanRecentOutput(t1.id, 4096);
  expect(localSnap?.output).toBe("Error: DESeq2 failed");

  // 4. Closing a tab immediately calls session.close() (zero orphans)
  ctrl.closeTab(t2.id);
  expect(spawned[1]!.closed).toBe(true);
  expect(spawned[0]!.closed).toBe(false);
  expect(ctrl.tabs().length).toBe(1);
  expect(ctrl.activeTabId()).toBe(t1.id);

  // 5. Unmount cleanup closes all remaining live PTY sessions
  ctrl.disposeAll();
  expect(spawned[0]!.closed).toBe(true);
  expect(ctrl.tabs().length).toBe(0);
});

test("EmbeddedTerminalPanel controller degrades gracefully when native TerminalPty throws", () => {
  const ctrl = createTerminalTabController({
    spawnLocal: () => {
      throw new Error("TerminalPty unavailable in headless test");
    },
  });

  const tab = ctrl.openLocalTab("/tmp/demo");
  expect(tab.session).toBeNull();
  expect(tab.error).toContain("TerminalPty unavailable");
  expect(ctrl.tabs().length).toBe(1);
  ctrl.disposeAll();
});

test("parseSshHostAddress splits host:port and bracketed IPv6:port safely and rejects invalid ports", () => {
  expect(parseSshHostAddress("lab@hpc.edu")).toEqual({ target: "lab@hpc.edu", port: 0 });
  expect(parseSshHostAddress("lab@hpc.edu:2222")).toEqual({ target: "lab@hpc.edu", port: 2222 });
  expect(parseSshHostAddress("hpc.edu:22")).toEqual({ target: "hpc.edu", port: 22 });
  expect(parseSshHostAddress("root@[::1]:2222")).toEqual({ target: "root@[::1]", port: 2222 });
  expect(parseSshHostAddress("[::1]")).toEqual({ target: "[::1]", port: 0 });
  expect(parseSshHostAddress("fe80::1%eth0")).toEqual({ target: "fe80::1%eth0", port: 0 });

  expect(() => parseSshHostAddress("")).toThrow("Invalid SSH target");
  expect(() => parseSshHostAddress("hpc.edu:0")).toThrow("Invalid SSH port");
  expect(() => parseSshHostAddress("hpc.edu:70000")).toThrow("Invalid SSH port");
  expect(() => parseSshHostAddress("hpc.edu:abc")).toThrow("Invalid SSH port");
  expect(() => parseSshHostAddress("[::1]:notaport")).toThrow("Invalid SSH port");

  // Controller passes parsed target and port separately to spawnSsh
  let captured: { target: string; port?: number } | null = null;
  const ctrl = createTerminalTabController({
    spawnSsh: (target, port) => {
      captured = { target, port };
      return makeMockSession("ssh-port", target).session;
    },
  });
  ctrl.openSshTab({
    id: "hpc-port",
    label: "HPC-2222",
    address: "lab@hpc.edu:2222",
    scheduler: "slurm",
    online: true,
    cpuUsage: 10,
    memUsage: 20,
  });
  expect(captured).toEqual({ target: "lab@hpc.edu", port: 2222 });
  ctrl.disposeAll();
});

test("EmbeddedTerminalPanel controller falls back to $HOME ('') when project cwd does not exist locally", () => {
  const attemptedCwds: string[] = [];
  let fallbackRec: MockPtyRecord | null = null;
  const ctrl = createTerminalTabController({
    spawnLocal: (cwd) => {
      attemptedCwds.push(cwd);
      if (cwd === "/research/lung-gut-atlas") {
        throw new Error("Working directory does not exist");
      }
      fallbackRec = makeMockSession("local-home", cwd, "gaoyangwei@mac ~ % ");
      return fallbackRec.session;
    },
  });

  const tab = ctrl.openLocalTab("/research/lung-gut-atlas");
  expect(attemptedCwds).toEqual(["/research/lung-gut-atlas", ""]);
  expect(tab.session).not.toBeNull();
  expect(tab.error).toBeNull();
  expect(tab.cwd).toBe("");
  expect(tab.title).toBe("shell");
  expect(tab.fallbackNotice).toBe("/research/lung-gut-atlas");
  expect(ctrl.readCleanRecentOutput(tab.id)?.output).toContain("gaoyangwei@mac");

  ctrl.disposeAll();
  expect(fallbackRec!.closed).toBe(true);
});

test("EmbeddedTerminalPanel controller retries $HOME at most once and skips fallback on non-missing-dir errors or empty cwd", () => {
  const attemptsWhenHomeAlsoFails: string[] = [];
  const ctrl1 = createTerminalTabController({
    spawnLocal: (cwd) => {
      attemptsWhenHomeAlsoFails.push(cwd);
      throw new Error("Working directory does not exist");
    },
  });
  const tab1 = ctrl1.openLocalTab("/missing/path");
  expect(attemptsWhenHomeAlsoFails).toEqual(["/missing/path", ""]);
  expect(tab1.session).toBeNull();
  expect(tab1.error).toContain("Working directory does not exist");
  expect(tab1.fallbackNotice).toBeNull();

  const emptyAttempts: string[] = [];
  const ctrl2 = createTerminalTabController({
    spawnLocal: (cwd) => {
      emptyAttempts.push(cwd);
      throw new Error("Working directory does not exist");
    },
  });
  ctrl2.openLocalTab("");
  expect(emptyAttempts).toEqual([""]);

  const otherErrAttempts: string[] = [];
  const ctrl3 = createTerminalTabController({
    spawnLocal: (cwd) => {
      otherErrAttempts.push(cwd);
      throw new Error("Permission denied");
    },
  });
  const tab3 = ctrl3.openLocalTab("/restricted/dir");
  expect(otherErrAttempts).toEqual(["/restricted/dir"]);
  expect(tab3.session).toBeNull();
  expect(tab3.error).toBe("Permission denied");

  ctrl1.disposeAll();
  ctrl2.disposeAll();
  ctrl3.disposeAll();
});

function fakeTerminalRef(sink: string[]): TerminalRef {
  return { write: (data: string) => sink.push(data) } as unknown as TerminalRef;
}

test("PTY survives cross-window relocation: detach keeps the session, a new view replays the ring buffer (#68808)", () => {
  const spawned: MockPtyRecord[] = [];
  const ctrl = createTerminalTabController({
    spawnLocal: (cwd) => {
      const rec = makeMockSession(`local-${spawned.length + 1}`, cwd);
      spawned.push(rec);
      return rec.session;
    },
  });
  const tab = ctrl.openLocalTab("/lab");
  const mainView: string[] = [];
  const mainRef = fakeTerminalRef(mainView);
  ctrl.attachTerminalRef(tab.id, mainRef);
  spawned[0]!.emitData?.("$ export TEST_TAG=alive\r\n");
  expect(mainView).toEqual(["$ export TEST_TAG=alive\r\n"]);
  ctrl.attachTerminalRef(tab.id, mainRef); // same ref re-reported: no duplicate replay
  expect(mainView.length).toBe(1);

  // New window mounts first, then the old view unmounts: scoped detach must not drop the new ref.
  const secView: string[] = [];
  const secRef = fakeTerminalRef(secView);
  ctrl.attachTerminalRef(tab.id, secRef);
  ctrl.detachTerminalRef(tab.id, mainRef);
  spawned[0]!.emitData?.("$ echo $TEST_TAG\r\nalive\r\n");
  expect(secView.join("")).toBe("$ export TEST_TAG=alive\r\n$ echo $TEST_TAG\r\nalive\r\n");
  expect(mainView.length).toBe(1);
  expect(spawned[0]!.closed).toBe(false);

  // Output while no view is attached is buffered (bounded ring) and replayed on re-attach.
  ctrl.detachTerminalRef();
  spawned[0]!.emitData?.("x".repeat(TERMINAL_RING_BUFFER_BYTES + 10));
  const back: string[] = [];
  ctrl.attachTerminalRef(tab.id, fakeTerminalRef(back));
  expect(back[0]!.length).toBe(TERMINAL_RING_BUFFER_BYTES);
  expect(spawned[0]!.closed).toBe(false);
  ctrl.disposeAll();
  expect(spawned[0]!.closed).toBe(true);
});

test("terminal controller registry reuses controllers across remounts and disposes with zero orphans", () => {
  const closed: string[] = [];
  const registry = createTerminalControllerRegistry();
  let created = 0;
  const factory = () => {
    created++;
    return createTerminalTabController({
      spawnLocal: (cwd) => {
        const rec = makeMockSession(`pty-${created}`, cwd);
        const close = rec.session.close;
        rec.session.close = () => { closed.push(rec.id); close(); };
        return rec.session;
      },
    });
  };
  const first = registry.acquire("terminal", factory);
  expect(first.created).toBe(true);
  first.controller.openLocalTab("/a");
  registry.release("terminal", "detach");
  const second = registry.acquire("terminal", factory);
  expect(second.created).toBe(false);
  expect(second.controller).toBe(first.controller);
  expect(second.controller.tabs().length).toBe(1);
  expect(closed).toEqual([]);

  registry.acquire("terminal:aux", factory).controller.openLocalTab("/b");
  expect(registry.size()).toBe(2);
  registry.release("terminal", "dispose");
  expect(closed).toEqual(["pty-1"]);
  expect(registry.get("terminal")).toBeNull();
  registry.disposeAll(); // app quit
  expect(closed).toEqual(["pty-1", "pty-2"]);
  expect(registry.size()).toBe(0);
  registry.release("missing", "dispose");
});

test("unmount policy: moving terminal between windows detaches, explicit close disposes", () => {
  const reg = createWorkbenchWindowRegistry({
    initialMainLayout: {
      center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] },
      bottom: { layout: { type: "tabs", panels: ["terminal"], activeIndex: 0 }, size: 240, open: true },
    },
    relocationGraceMs: 60_000,
  });
  expect(resolveTerminalUnmountMode(reg, "terminal")).toBe("detach"); // e.g. dock zoom remount
  const sec = reg.openPanelInSecondaryWindow("terminal")!;
  expect(reg.isPanelRelocating("terminal")).toBe(true);
  expect(resolveTerminalUnmountMode(reg, "terminal")).toBe("detach");
  reg.finishRelocation("terminal");
  expect(reg.dockPanelBackToMain(sec, "terminal")).toBe(true);
  reg.finishRelocation("terminal");
  expect(resolveTerminalUnmountMode(reg, "terminal")).toBe("detach");
  reg.closePanel("terminal");
  expect(resolveTerminalUnmountMode(reg, "terminal")).toBe("dispose");
  const sec2 = reg.openPanelInSecondaryWindow("terminal")!;
  reg.finishRelocation("terminal");
  reg.closeSecondaryWindow(sec2);
  expect(resolveTerminalUnmountMode(reg, "terminal")).toBe("dispose");

  // Immediate close while still within relocation grace window (moved from main -> secondary) also disposes cleanly (0 orphans)
  reg.movePanelToWindow("terminal", "main", "bottom");
  reg.finishRelocation("terminal");
  const sec3 = reg.openPanelInSecondaryWindow("terminal")!;
  expect(reg.isPanelRelocating("terminal")).toBe(true);
  reg.closeSecondaryWindow(sec3);
  expect(reg.isPanelRelocating("terminal")).toBe(false);
  expect(resolveTerminalUnmountMode(reg, "terminal")).toBe("dispose");
});

test("trimTerminalRingBuffer never splits UTF-16 surrogate pairs or partial ANSI CSI/OSC escape sequences", () => {
  // Surrogate pair boundary: "🧬" is 2 UTF-16 code units (\uD83E\uDDEC)
  const withEmoji = "a".repeat(10) + "🧬" + "b".repeat(5);
  // maxChars = 6 would slice right onto the low surrogate \uDDEC
  const trimmedEmoji = trimTerminalRingBuffer(withEmoji, 6);
  const firstCode = trimmedEmoji.charCodeAt(0);
  expect(firstCode < 0xdc00 || firstCode > 0xdfff).toBe(true);
  expect(trimmedEmoji).toBe("b".repeat(5));

  // ANSI CSI boundary: "\x1B[38;5;196mhello" sliced mid-sequence
  const withAnsi = "x".repeat(20) + "\x1B[38;5;196mhello";
  const trimmedAnsi = trimTerminalRingBuffer(withAnsi, 10);
  expect(trimmedAnsi).toBe("hello");
});
