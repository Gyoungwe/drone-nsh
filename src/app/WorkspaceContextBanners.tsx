import { View } from "nsh";
import type { ProjectSpace } from "../client";
import { isSameProjectScope } from "./job-project-scope";
import { MemoryGroomSuggestionBanner } from "./MemoryGroomSuggestionBanner";
import { UntrustedWorkspaceBanner } from "./UntrustedWorkspaceBanner";
import type { DroneAppController } from "./use-drone-app";

export interface WorkspaceContextBannersProps {
  readonly app: DroneAppController;
  readonly cwd?: string;
  readonly showGroomSuggestion?: boolean;
}

/**
 * Shared top-of-workspace banners for untrusted workspace trust action and
 * same-project `memory_groom_suggested` inline suggestions.
 */
export function WorkspaceContextBanners(props: WorkspaceContextBannersProps) {
  const effectiveCwd = () => (props.cwd ?? props.app.activeCwd()).trim();
  const matchedProject = (): ProjectSpace | null => {
    const cwd = effectiveCwd();
    if (!cwd) return null;
    return props.app.projects().find((p) => !p.archived && isSameProjectScope(p.cwd, cwd)) ?? null;
  };

  const handleProjectTrusted = (updated: ProjectSpace) => {
    if (updated.trusted !== true) return;
    props.app.projects.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
  };

  return (
    <View>
      <UntrustedWorkspaceBanner
        client={props.app.client()}
        project={matchedProject()}
        onProjectTrusted={handleProjectTrusted}
      />
      <If when={props.showGroomSuggestion !== false}>
        <MemoryGroomSuggestionBanner
          client={props.app.client()}
          activeCwd={effectiveCwd() || undefined}
          projectName={matchedProject()?.name}
          onApplied={() => props.app.memoryRevision.update((n) => n + 1)}
        />
      </If>
    </View>
  );
}
