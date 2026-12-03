import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from "react-native-reanimated";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { questionUrgency, type MobileInboxQuestion } from "../home/questionInbox";
import { useComposerGestureControls } from "./composerGestures/ComposerGestureTarget";
import { PendingQuestionSheet, type OffscreenThreadQuestion } from "./PendingQuestionSheet";
import {
  comparePendingQuestions,
  getPendingQuestionPresentation,
} from "./threadQuestionIndicators";

export function ComposerPendingQuestions(props: {
  readonly questions: readonly OffscreenThreadQuestion[];
  readonly keyboardVisible: boolean;
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const gt = useGT();
  const controls = useComposerGestureControls();
  const session = controls?.session;
  const settling = controls?.settling;
  const gestureInProgress = useDerivedValue(() => {
    const phase = session?.get().press.phase;
    return phase === "armed" || phase === "scrub" || phase === "switch" || settling?.get() === true;
  });
  const opacity = useAnimatedStyle(() => ({
    opacity: withTiming(gestureInProgress.get() ? 0 : 1, { duration: 100 }),
  }));
  const [gestureActive, setGestureActive] = useState(false);
  useAnimatedReaction(
    () => gestureInProgress.get(),
    (active, previous) => {
      if (active !== previous) runOnJS(setGestureActive)(active);
    },
  );

  const hiddenForGesture = controls !== null && gestureActive;
  const [questions, setQuestions] = useState(props.questions);
  // Scrubbing scrolls the feed and changes viewability. Keep the pre-gesture inset until it ends.
  if (!hiddenForGesture && questions !== props.questions) setQuestions(props.questions);
  const [open, setOpen] = useState(false);
  const presentation = getPendingQuestionPresentation({
    enabled: true,
    phone: true,
    keyboardVisible: props.keyboardVisible,
    gestureActive: hiddenForGesture,
    questions,
  });
  const orderedQuestions = [...questions].sort(comparePendingQuestions);
  const lead =
    presentation.kind === "card" || presentation.kind === "square"
      ? presentation.lead
      : orderedQuestions[0];
  if (!lead) {
    if (open) setOpen(false);
    return null;
  }

  const count = questions.length;
  const compact = props.keyboardVisible;
  const urgency = questionUrgency(lead.question);
  const dotColor = urgency === "blocking" ? "bg-danger-foreground" : "bg-warning-foreground";
  return (
    <>
      <Animated.View
        className="relative px-3"
        style={opacity}
        pointerEvents={hiddenForGesture ? "none" : "box-none"}
        accessibilityElementsHidden={hiddenForGesture}
        importantForAccessibility={hiddenForGesture ? "no-hide-descendants" : "auto"}
      >
        {/* The card keeps its measured height while the keyboard shows the square over it. */}
        <View
          className={cn("relative mb-1.5", compact && "opacity-0")}
          pointerEvents={compact ? "none" : "box-none"}
          accessibilityElementsHidden={compact}
          importantForAccessibility={compact ? "no-hide-descendants" : "auto"}
        >
          {count > 1 ? (
            <View
              pointerEvents="none"
              className="absolute -bottom-1 inset-x-2 h-5 rounded-xl border border-border bg-card"
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            disabled={compact}
            className="flex-row items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2"
            onPress={() => setOpen(true)}
          >
            <View className={cn("size-2 shrink-0 rounded-full", dotColor)} />
            <View className="min-w-0 flex-1">
              <Text className="font-sans text-xs text-foreground-muted">
                {gt("{count} unanswered · {urgency}", {
                  count,
                  urgency:
                    urgency === "blocking"
                      ? gt("needs you now")
                      : urgency === "default"
                        ? gt("has a default")
                        : gt("waiting on you"),
                })}
              </Text>
              <Text numberOfLines={1} className="font-sans text-sm text-foreground">
                {lead.question.questions[0]?.question}
              </Text>
            </View>
            <SymbolView
              name={lead.side === "above" ? "arrow.up" : "arrow.down"}
              size={14}
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        </View>
        {compact ? (
          <View className="absolute bottom-1.5 left-3">
            {count > 1 ? (
              <View
                pointerEvents="none"
                className="absolute -bottom-1 inset-x-1 h-5 rounded-xl border border-border bg-card"
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt(
                "{count, plural, one {{count} unanswered question} other {{count} unanswered questions}}",
                { count },
              )}
              accessibilityState={{ expanded: open }}
              className="size-11 items-center justify-center rounded-xl border border-border bg-card"
              onPress={() => setOpen(true)}
            >
              <View className={cn("absolute right-1.5 top-1.5 size-1.5 rounded-full", dotColor)} />
              <Text className="font-sans text-base font-bold text-foreground">{count}</Text>
            </Pressable>
          </View>
        ) : null}
      </Animated.View>
      {open ? (
        <PendingQuestionSheet
          title={gt("Unanswered in this thread")}
          questions={orderedQuestions}
          onClose={() => setOpen(false)}
          onJump={props.onJump}
        />
      ) : null}
    </>
  );
}
