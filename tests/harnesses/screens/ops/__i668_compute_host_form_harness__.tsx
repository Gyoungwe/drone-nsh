import { host, mount, signal, Text, View } from "nsh";
import type {
  AddComputeHostInput,
  ComputeHost,
  ComputeHostExtended,
  DiscoveredSshHost,
  DiscoveredSshKey,
  DroneClient,
  UpdateComputeHostPatch,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ScrollArea } from "../../../../src/primitives";
import { ComputeHostsSection } from "../../../../src/screens/ops/ComputeHostsSection";
import { applyDroneTheme, palette, SPACE } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

export function I668ComputeHostFormHarness() {
  applyDroneTheme();
  setLanguage("zh");

  const params = (host.params ?? {}) as {
    readonly emptyDiscovery?: boolean;
  };

  const baseClient = createMockFixtureDriver();
  const initialHosts: ComputeHostExtended[] = [
    {
      id: "hpc-existing",
      alias: "existing-cluster",
      label: "Existing Cluster",
      address: "existing-cluster",
      hostname: "existing.lab.edu",
      port: 22,
      username: "bio",
      authType: "password",
      passwordSet: true,
      defaultRemoteDir: "/data/lab",
      scheduler: "slurm",
      online: true,
      cpuUsage: 15,
      memUsage: 30,
    },
  ];
  const hosts = signal<ComputeHost[]>(initialHosts);
  const lastAddPayload = signal<string>("");
  const lastUpdatePayload = signal<string>("");
  const lastTestedHostId = signal<string>("");
  const errorMsg = signal<string | null>(null);
  const noticeMsg = signal<string | null>(null);

  const discoveredHosts: DiscoveredSshHost[] = params.emptyDiscovery
    ? []
    : [
        {
          alias: "existing-cluster",
          hostname: "existing.lab.edu",
          port: 22,
          user: "bio",
          identityFiles: [],
        },
        {
          alias: "gpu-node-01",
          hostname: "10.20.30.40",
          port: 2222,
          user: "gaoyang",
          identityFiles: ["~/.ssh/id_ed25519"],
        },
      ];

  const discoveredKeys: DiscoveredSshKey[] = params.emptyDiscovery
    ? []
    : [
        { name: "id_ed25519", path: "~/.ssh/id_ed25519", hasPublicKey: true },
        { name: "id_rsa_hpc", path: "~/.ssh/id_rsa_hpc", hasPublicKey: false },
      ];

  const ops: DroneClient["ops"] = {
    ...baseClient.ops,
    discoverLocalSsh: async () => ({ hosts: discoveredHosts, keys: discoveredKeys }),
    testHost: async (id: string) => {
      lastTestedHostId.set(id);
      return { ok: true, latencyMs: 18, message: "在线" };
    },
  };

  const handleAddHost = async (input: AddComputeHostInput): Promise<ComputeHost> => {
    lastAddPayload.set(JSON.stringify(input));
    const created: ComputeHostExtended = {
      id: `host-${hosts().length + 1}`,
      label: input.label,
      address: input.address,
      scheduler: input.scheduler,
      online: true,
      cpuUsage: 0,
      memUsage: 0,
      alias: input.alias,
      hostname: input.hostname,
      port: input.port,
      username: input.username,
      authType: input.authType,
      identityFile: input.identityFile,
      passwordSet: Boolean(input.password),
      passphraseSet: Boolean(input.passphrase),
      defaultRemoteDir: input.defaultRemoteDir,
    };
    hosts.set([...hosts(), created]);
    return created;
  };

  const handleUpdateHost = async (
    hostId: string,
    patch: UpdateComputeHostPatch,
  ): Promise<ComputeHost> => {
    lastUpdatePayload.set(JSON.stringify(patch));
    let updatedHost: ComputeHostExtended | null = null;
    hosts.set(
      hosts().map((h) => {
        if (h.id !== hostId) return h;
        const ext = h as ComputeHostExtended;
        const next: ComputeHostExtended = {
          ...ext,
          label: patch.label ?? ext.label,
          address: patch.address ?? ext.address,
          scheduler: patch.scheduler ?? ext.scheduler,
          hostname: patch.hostname ?? ext.hostname,
          port: patch.port ?? ext.port,
          username: patch.username ?? ext.username,
          authType: patch.authType ?? ext.authType,
          identityFile: patch.identityFile ?? ext.identityFile,
          defaultRemoteDir: patch.defaultRemoteDir ?? ext.defaultRemoteDir,
          passwordSet: patch.clearPassword ? false : patch.password ? true : ext.passwordSet,
        };
        updatedHost = next;
        return next;
      }),
    );
    return updatedHost!;
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: SPACE.lg }}>
      <ScrollArea style={{ flex: 1 }}>
        <View style={{ gap: SPACE.md }}>
          <ComputeHostsSection
            hosts={hosts()}
            ops={ops}
            onAddHost={handleAddHost}
            onUpdateHost={handleUpdateHost}
            onDeleteHost={async (id) => hosts.set(hosts().filter((h) => h.id !== id))}
            onError={(msg) => errorMsg.set(msg)}
            onNotice={(msg) => noticeMsg.set(msg)}
          />
          <Text testID="harness-last-add">{lastAddPayload()}</Text>
          <Text testID="harness-last-update">{lastUpdatePayload()}</Text>
          <Text testID="harness-last-tested">{lastTestedHostId()}</Text>
          <Text testID="harness-notice">{noticeMsg() ?? ""}</Text>
          <Text testID="harness-error">{errorMsg() ?? ""}</Text>
        </View>
      </ScrollArea>
    </View>
  );
}

mount(I668ComputeHostFormHarness);
