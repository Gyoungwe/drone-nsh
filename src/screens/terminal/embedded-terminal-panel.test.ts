import { expect, test } from "nsh/test";
import type { TerminalSession } from "../../client/terminal-pty";
import { createTerminalTabController, parseSshHostAddress } from "./EmbeddedTerminalPanel";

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
