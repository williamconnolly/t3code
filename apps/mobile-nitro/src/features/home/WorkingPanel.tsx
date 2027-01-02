import type { ReactNode } from "react";
import { ScrollView, ScrollViewContent, View } from "nitro-ui-renderer";

import { useTheme } from "../../ui/theme.ts";
import { ROW_TOUCH_HEIGHT } from "./ThreadListRow.tsx";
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
  // Keep both scroll limits aligned with whole rows, even after a fold or rotation.
  const capacity = Math.max(1, Math.floor(props.maxHeight / ROW_TOUCH_HEIGHT));
  const visibleRows = props.expanded ? Math.min(props.count, capacity) : 0;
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
        layout={{ height: visibleRows * ROW_TOUCH_HEIGHT, flexShrink: 0 }}
      >
        <ScrollViewContent>{props.children}</ScrollViewContent>
      </ScrollView>
      <View layout={{ height: 1 }} style={{ background: theme.borderSubtle }} />
    </>
  );
}
