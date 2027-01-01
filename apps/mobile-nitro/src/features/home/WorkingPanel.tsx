import type { ReactNode } from "react";
import { ScrollView, ScrollViewContent, View } from "nitro-ui-renderer";

import { useTheme } from "../../ui/theme.ts";
import { ShelfHeader } from "./ThreadListParts.tsx";

export function WorkingPanel(props: {
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly sidebarPane: boolean;
  readonly maxHeight: number;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <>
      <ShelfHeader
        kind="working"
        count={props.count}
        expanded={props.expanded}
        onToggle={props.onToggle}
        sidebarPane={props.sidebarPane}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="never"
        layout={{ flex: 0, maxHeight: props.maxHeight }}
      >
        <ScrollViewContent>{props.children}</ScrollViewContent>
      </ScrollView>
      <View layout={{ height: 1 }} style={{ background: theme.borderSubtle }} />
    </>
  );
}
