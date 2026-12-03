import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { orderThreadPanels } from "./panels.logic";
import type { ThreadPanelShell } from "./panels.types";
import { panelColors } from "./ThreadPanelGraphs";

export function ThreadInboxPanels(props: {
  readonly thread: EnvironmentThreadShell & { readonly panels?: readonly ThreadPanelShell[] };
  readonly queue?: { readonly done: number; readonly total: number } | undefined;
}) {
  const { queue, thread } = props;
  const panels = orderThreadPanels(thread.panels?.filter((panel) => panel.placement.inbox) ?? [], {
    openQuestionCount: 0,
    workQueueItemCount: queue?.total ?? 0,
  });
  if (panels.length === 0) return null;
  return (
    <View
      className="mt-1 flex-row flex-wrap items-center gap-x-2.5 gap-y-1"
      testID="thread-inbox-panels"
    >
      {panels.map((entry) => {
        if (entry.kind === "questions") return null;
        const kind = entry.kind === "written" ? entry.panel.kind : entry.kind;
        const text =
          entry.kind === "written"
            ? entry.panel.short
            : `☑ ${queue?.done ?? 0}/${queue?.total ?? 0}`;
        return (
          <Text
            key={entry.key}
            numberOfLines={1}
            className="text-xs"
            style={{ color: panelColors[kind] }}
          >
            {text}
          </Text>
        );
      })}
    </View>
  );
}
