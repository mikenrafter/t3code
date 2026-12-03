import type { OrchestrationV2WorkQueue, RuntimeRequestId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { summarizeWorkQueue, WorkQueueRows } from "./ThreadQuestionAndWorkQueue";

/** Fixed, so queue edits never change how far the list sits below the banner. */
export const WORK_QUEUE_BANNER_HEIGHT = 32;
/** Space the banner takes at the top of the feed: its top margin, its height and the gap below. */
export const WORK_QUEUE_BANNER_INSET = WORK_QUEUE_BANNER_HEIGHT + 12;
export const WORK_QUEUE_BANNER_TOP_OFFSET = 6;

const RING_SIZE = 22;
const RING_STROKE = 3;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function WorkQueueRing(props: { readonly done: number; readonly total: number }) {
  const { color: trackColor } = useResolveClassNames("text-subtle-strong");
  const { color: progressColor } = useResolveClassNames("text-primary");
  const fraction = props.total === 0 ? 0 : props.done / props.total;
  const center = RING_SIZE / 2;
  return (
    <Svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
      <Circle
        cx={center}
        cy={center}
        r={RING_RADIUS}
        fill="none"
        stroke={trackColor}
        strokeWidth={RING_STROKE}
      />
      <Circle
        cx={center}
        cy={center}
        r={RING_RADIUS}
        fill="none"
        stroke={progressColor}
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={`${RING_CIRCUMFERENCE * fraction} ${RING_CIRCUMFERENCE}`}
        rotation={-90}
        originX={center}
        originY={center}
      />
    </Svg>
  );
}

/**
 * One line under the thread header. It lives outside the list so queue edits and opening
 * the full list never reach the list's props or its ancestors.
 */
export function ThreadWorkQueueBanner(props: {
  readonly queue: OrchestrationV2WorkQueue;
  readonly canOpenQuestion?: ((requestId: RuntimeRequestId) => boolean) | undefined;
  readonly onOpenQuestion?: ((requestId: RuntimeRequestId) => void) | undefined;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const sheetBottomInset = useSheetContentBottomInset();
  const { canOpenQuestion, onOpenQuestion } = props;
  const questionHandlers = canOpenQuestion !== undefined && onOpenQuestion !== undefined;
  const summary = summarizeWorkQueue(props.queue, questionHandlers ? canOpenQuestion : undefined);
  const needsYou = questionHandlers ? summary.needsYou : 0;
  const status =
    summary.current ??
    (summary.done === summary.total
      ? gt("Done")
      : summary.onlyWaiting
        ? gt("Waiting on you")
        : gt("Queued"));
  const needsYouLabel = gt("{count, plural, one {{count} needs you} other {{count} need you}}", {
    count: needsYou,
  });
  const label = gt("Work queue, {done} of {total} done, {status}", {
    done: String(summary.done),
    total: String(summary.total),
    status,
  });

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={needsYou > 0 ? `${label}, ${needsYouLabel}` : label}
        className="flex-row items-center gap-2 rounded-xl bg-card px-3"
        style={{ height: WORK_QUEUE_BANNER_HEIGHT }}
        onPress={() => setOpen((current) => !current)}
      >
        <WorkQueueRing done={summary.done} total={summary.total} />
        <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-xs text-foreground">
          <Text className="font-sans text-xs font-bold text-foreground">
            {`${summary.done}/${summary.total}`}
          </Text>
          {` · ${status}`}
        </Text>
        {needsYou > 0 ? (
          <View className="rounded-lg bg-warning px-2 py-0.5">
            <Text className="font-sans text-[11px] font-bold text-warning-foreground">
              {needsYouLabel}
            </Text>
          </View>
        ) : null}
        <SymbolView
          name={open ? "chevron.up" : "chevron.down"}
          size={13}
          tintColorClassName="accent-foreground"
        />
      </Pressable>
      {open ? (
        <Sheet title={gt("Work queue")} onClose={() => setOpen(false)}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ gap: 4, padding: 16, paddingBottom: sheetBottomInset + 20 }}
          >
            <WorkQueueRows
              queue={props.queue}
              canOpenQuestion={questionHandlers ? canOpenQuestion : undefined}
              onOpenQuestion={
                questionHandlers
                  ? (requestId) => {
                      setOpen(false);
                      onOpenQuestion(requestId);
                    }
                  : undefined
              }
            />
          </ScrollView>
        </Sheet>
      ) : null}
    </>
  );
}
