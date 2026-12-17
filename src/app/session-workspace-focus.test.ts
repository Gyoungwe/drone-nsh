import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type { WorkspaceEntry } from "../client";
import {
  createProjectScopedCwd,
  createWorkspaceFocus,
  resolveSessionProjectCwd,
} from "./session-workspace-focus";

const PROJECT_A = "/Users/me/Research/旌蛉文章";
const PROJECT_B = "/Users/me/Research/test";

const file = (name: string): WorkspaceEntry => ({ name, path: name, kind: "file" }) as WorkspaceEntry;
const A_FILES = Array.from({ length: 13 }, (_, i) => file(`Manuscript_MER_全文_${i}.docx`));
const B_FILES = [file("background.md"), file("data.csv")];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("resolveSessionProjectCwd maps a session to its own registered project folder", () => {
  const projects = [
    { cwd: PROJECT_A, archived: false },
    { cwd: PROJECT_B, archived: false },
    { cwd: "/Users/me/Research", archived: false },
  ];
  expect(resolveSessionProjectCwd({ cwd: `${PROJECT_B}/` }, projects, PROJECT_A)).toBe(PROJECT_B);
  expect(resolveSessionProjectCwd({ cwd: `${PROJECT_B}/analysis` }, projects, PROJECT_A)).toBe(PROJECT_B);
  expect(resolveSessionProjectCwd({ cwd: "/tmp/elsewhere" }, projects, PROJECT_A)).toBe("/tmp/elsewhere");
  expect(resolveSessionProjectCwd({ cwd: "" }, projects, PROJECT_A)).toBe(PROJECT_A);
});

test("switching from project A to project B never shows A files, even when A answers last", async () => {
  const workspaceFiles = signal<WorkspaceEntry[]>([]);
  const activeCwd = createProjectScopedCwd(PROJECT_A, workspaceFiles);
  const pending = new Map<string, ReturnType<typeof deferred<WorkspaceEntry[]>>>();
  const focus = createWorkspaceFocus({
    activeCwd,
    workspaceFiles,
    listFiles: (cwd) => {
      const d = deferred<WorkspaceEntry[]>();
      pending.set(cwd, d);
      return d.promise;
    },
  });

  workspaceFiles.set(A_FILES);
  const slowA = focus.switchCwd(PROJECT_A);
  const toB = focus.switchCwd(PROJECT_B);
  // Stale project A files are dropped synchronously on the switch.
  expect(activeCwd()).toBe(PROJECT_B);
  expect(workspaceFiles()).toEqual([]);

  pending.get(PROJECT_B)!.resolve(B_FILES);
  await toB;
  expect(workspaceFiles().map((f) => f.name)).toEqual(["background.md", "data.csv"]);

  // Out-of-order: the slow project A listing arrives after B and must be ignored.
  pending.get(PROJECT_A)!.resolve(A_FILES);
  await slowA;
  expect(workspaceFiles().map((f) => f.name)).toEqual(["background.md", "data.csv"]);
  expect(workspaceFiles().some((f) => f.name.startsWith("Manuscript_MER"))).toBe(false);
});

test("a failed listing of the new project shows nothing instead of the previous project's files", async () => {
  const workspaceFiles = signal<WorkspaceEntry[]>(A_FILES);
  const activeCwd = createProjectScopedCwd(PROJECT_A, workspaceFiles);
  const focus = createWorkspaceFocus({
    activeCwd,
    workspaceFiles,
    listFiles: () => Promise.reject(new Error("unreadable")),
  });
  await focus.switchCwd(PROJECT_B);
  expect(activeCwd()).toBe(PROJECT_B);
  expect(workspaceFiles()).toEqual([]);
});

test("any direct project write clears stale files; same-project writes keep them", () => {
  const workspaceFiles = signal<WorkspaceEntry[]>(A_FILES);
  const activeCwd = createProjectScopedCwd(PROJECT_A, workspaceFiles);
  activeCwd.set(`${PROJECT_A}/`);
  expect(workspaceFiles().length).toBe(13);
  activeCwd.set(PROJECT_B);
  expect(workspaceFiles()).toEqual([]);
});
