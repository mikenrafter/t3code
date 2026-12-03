import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import type { ThreadPanelShell } from "@t3tools/contracts";
import { orderThreadPanels, threadPanelIsIdle } from "@t3tools/client-runtime/thread-panels";
import { panelColors } from "./ThreadPanelGraphs";

const idleColor = "#6d6d73";

export function ThreadInboxPanels(props: {
  readonly thread: EnvironmentThreadShell & { readonly panels?: readonly ThreadPanelShell[] };
  readonly queue?: { readonly done: number; readonly total: number } | undefined;
}) {
  const gt = useGT();
  const { queue, thread } = props;
  const idle = threadPanelIsIdle(thread.runtime);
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
        let text = `☑ ${queue?.done ?? 0}/${queue?.total ?? 0}`;
        if (entry.kind === "written") {
          const { short } = entry.panel;
          if (kind === "estimate") text = `⏱ ${short}`;
          else if (kind === "waiting") text = idle ? `◌ ${gt("Idle")}` : `● ${short}`;
          else text = short;
        }
        return (
          <Text
            key={entry.key}
            numberOfLines={1}
            className="text-xs"
            style={{ color: idle ? idleColor : panelColors[kind] }}
          >
            {text}
          </Text>
        );
      })}
    </View>
  );
}
