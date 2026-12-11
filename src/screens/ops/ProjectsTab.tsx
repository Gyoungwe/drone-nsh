import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ProjectSpace } from "../../client";
import { CountBadge, MetaTag } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { opsT } from "./strings";

export interface ProjectsTabProps {
  projects: readonly ProjectSpace[];
  onSelectProject?: (project: ProjectSpace) => void;
}

export function ProjectsTab(props: ProjectsTabProps) {
  return (
    <View testID="ops-projects-tab" style={{ gap: 8 }}>
      <If when={props.projects.length === 0}>
        <Text style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 12 }}>
          {opsT("projectEmpty")}
        </Text>
      </If>
      <Each of={props.projects} key={(p) => p.id}>
        {(project) => (
          <Button
            testID={`ops-project-row-${project().id}`}
            accessibilityLabel={project().name}
            onPress={() => props.onSelectProject?.(project())}
            style={{
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              paddingHorizontal: 12,
              paddingVertical: 10,
              gap: 6,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink, flex: 1 }}>
                {project().name}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <MetaTag tone={project().trusted ? "accent" : "warn"}>
                  {project().trusted ? opsT("projectTrusted") : opsT("projectUntrusted")}
                </MetaTag>
                <CountBadge count={project().sessionCount} />
              </View>
            </View>
            <Text
              style={{
                fontSize: 11,
                fontFamily: "monospace",
                color: palette().inkMuted,
              }}
            >
              {project().cwd}
            </Text>
          </Button>
        )}
      </Each>
    </View>
  );
}
