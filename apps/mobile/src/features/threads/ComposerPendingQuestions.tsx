import { useState } from "react";
import { View } from "react-native";
import { runOnJS, useAnimatedReaction } from "react-native-reanimated";

import type { MobileInboxQuestion } from "../home/questionInbox";
import { useComposerGestureControls } from "./composerGestures/ComposerGestureTarget";
import { ThreadPendingQuestions, type OffscreenThreadQuestion } from "./ThreadPendingQuestions";
import { getPendingQuestionPresentation } from "./threadQuestionIndicators";

export function ComposerPendingQuestions(props: {
  readonly questions: readonly OffscreenThreadQuestion[];
  readonly keyboardVisible: boolean;
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const controls = useComposerGestureControls();
  const session = controls?.session;
  const settling = controls?.settling;
  const [gestureActive, setGestureActive] = useState(false);
  useAnimatedReaction(
    () => {
      const phase = session?.get().press.phase;
      return (
        phase === "armed" || phase === "scrub" || phase === "switch" || settling?.get() === true
      );
    },
    (active, previous) => {
      if (active !== previous) runOnJS(setGestureActive)(active);
    },
  );

  const presentation = getPendingQuestionPresentation({
    enabled: true,
    phone: true,
    keyboardVisible: props.keyboardVisible,
    gestureActive: controls !== null && gestureActive,
    questions: props.questions,
  });
  if (presentation.kind !== "card" && presentation.kind !== "square") return null;
  return (
    <View className="px-3">
      <ThreadPendingQuestions
        questions={props.questions}
        variant={presentation.kind}
        lead={presentation.lead}
        onJump={props.onJump}
      />
    </View>
  );
}
