import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { DroneClient, ResearchPlanSnapshot } from "../../../../src/client";
import { createResearchPlanSync } from "../../../../src/screens/research-plan/use-research-plan-sync";

type Listener = (event: unknown) => void;

function makePlan(planId: string, projectDir: string): ResearchPlanSnapshot {
  return {
    planId,
    title: planId,
    projectDir,
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 1000,
    rootBudgetUsed: 0,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:00:00Z",
    tickets: [],
  } as ResearchPlanSnapshot;
}

function makeStub(name: string) {
  const listeners = new Set<Listener>();
  const listenerCount = signal(0);
  const listCalls = signal(0);
  const failures = { left: 0 };
  const store = [makePlan(`${name}-a1`, "/proj/a"), makePlan(`${name}-b1`, "/proj/b")];
  const client = {
    researchPlans: {
      listResearchPlans: async (opts?: { projectDir?: string }) => {
        listCalls.update(n => n + 1);
        if (failures.left > 0) {
          failures.left -= 1;
          throw new Error("boom");
        }
        return store.filter(plan => !opts?.projectDir || plan.projectDir === opts.projectDir);
      },
      getResearchPlan: async (id: string) => {
        if (id === "missing") throw new Error("plan not found");
        return store.find(plan => plan.planId === id) ?? null;
      },
    },
    events: {
      subscribe: (fn: Listener) => {
        listeners.add(fn);
        listenerCount.set(listeners.size);
        return () => {
          listeners.delete(fn);
          listenerCount.set(listeners.size);
        };
      },
    },
  } as unknown as DroneClient;
  const emit = (event: unknown) => {
    for (const fn of Array.from(listeners)) fn(event);
  };
  return { client, emit, listenerCount, listCalls, failures };
}

const one = makeStub("c1");
const two = makeStub("c2");
const useTwo = signal(false);
const projectDir = signal("/proj/a");
const showPill = signal(true);
const showPanel = signal(false);
const panelPlanId = signal<string | undefined>(undefined);
const current = () => (useTwo() ? two : one);

function Consumer(props: { id: string; withFocus: boolean }) {
  const sync = createResearchPlanSync({
    getClient: () => current().client,
    getProjectDir: () => projectDir(),
    ...(props.withFocus ? { getInitialPlanId: () => panelPlanId() } : {}),
  });
  return (
    <Text testID={`plans-${props.id}`}>
      {`${props.id}:${sync.plans().map(plan => plan.planId).join(",")}|err:${sync.loadError() ?? ""}`}
    </Text>
  );
}

function SyncHarness() {
  const btn = (id: string, onPress: () => void) => (
    <Button testID={id} onPress={onPress}><Text>{id}</Text></Button>
  );
  return (
    <View>
      {btn("toggle-pill", () => showPill.update(v => !v))}
      {btn("toggle-panel", () => showPanel.update(v => !v))}
      {btn("focus-missing", () => panelPlanId.set("missing"))}
      {btn("project-b", () => projectDir.set("/proj/b"))}
      {btn("swap-client", () => useTwo.update(v => !v))}
      {btn("fail-1", () => (one.failures.left = 1))}
      {btn("fail-3", () => (one.failures.left = 3))}
      {btn("emit-a-plan", () => current().emit({
        type: "researchPlan.updated",
        plan: { ...makePlan("live-a", "/proj/a"), updatedAt: "2026-12-16T11:00:00Z" },
      }))}
      {btn("emit-connected", () => current().emit({ type: "connection_state", state: "connected" }))}
      <Text testID="stats">
        {`c1:${one.listCalls()}:${one.listenerCount()} c2:${two.listCalls()}:${two.listenerCount()}`}
      </Text>
      <If when={showPill()}><Consumer id="pill" withFocus={false} /></If>
      <If when={showPanel()}><Consumer id="panel" withFocus={true} /></If>
    </View>
  );
}

mount(SyncHarness);
