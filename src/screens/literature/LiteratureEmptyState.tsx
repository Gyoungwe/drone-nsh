import { View } from "nsh";
import { EmptyState, V2Button } from "../../primitives";
import { lt } from "./strings";

interface LiteratureEmptyStateProps {
  testID: string;
  hasActiveFilter?: boolean;
  searchQuery?: string;
  onClearFilters?: () => void;
  onOnlineImport?: (query: string) => void;
}

export function LiteratureEmptyState(props: LiteratureEmptyStateProps) {
  return (
    <EmptyState
      testID={props.testID}
      title={lt("lit.emptyTable")}
      hint={props.hasActiveFilter ? lt("lit.emptySearchHint") : undefined}
      action={
        props.hasActiveFilter ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 6 }}>
            <If when={Boolean(props.onClearFilters)}>
              <V2Button
                variant="secondary"
                size="sm"
                testID="lit-empty-clear-btn"
                onPress={props.onClearFilters}
              >
                {lt("lit.emptyClearFilters")}
              </V2Button>
            </If>
            <If when={Boolean(props.searchQuery?.trim()) && Boolean(props.onOnlineImport)}>
              <V2Button
                variant="primary"
                size="sm"
                testID="lit-empty-online-import-btn"
                onPress={() => props.onOnlineImport?.(props.searchQuery!.trim())}
              >
                {lt("lit.emptyOnlineImport")}
              </V2Button>
            </If>
          </View>
        ) : undefined
      }
    />
  );
}
