import { expect, test } from "nsh/test";
import type { TerminalSession } from "../../client/terminal-pty";
import { createTerminalTabController } from "./EmbeddedTerminalPanel";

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
