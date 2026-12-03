import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import type { MobileInboxQuestion } from "../home/questionInbox";
import { QuestionUrgencyBadge } from "./QuestionUrgencyBadge";

export interface OffscreenThreadQuestion {
  readonly question: MobileInboxQuestion;
  readonly side: "above" | "below";
}

export function ThreadPendingQuestions(props: {
  readonly questions: readonly OffscreenThreadQuestion[];
  readonly variant?: "card" | "square";
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const sheetBottomInset = useSheetContentBottomInset();
  if (open && props.questions.length === 0) setOpen(false);

  return (
    <>
      {props.questions.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className="flex-row items-center gap-2 rounded-xl bg-card px-3 py-2"
          onPress={() => setOpen(true)}
        >
          <SymbolView name="pin" size={16} tintColorClassName="accent-foreground" />
          <Text className="flex-1 font-sans text-sm font-bold text-foreground">
            {gt("Pending questions ({count})", { count: String(props.questions.length) })}
          </Text>
          <SymbolView name="chevron.down" size={13} tintColorClassName="accent-foreground" />
        </Pressable>
      ) : null}
      {open && props.questions.length > 0 ? (
        <Sheet title={gt("Pending questions")} onClose={() => setOpen(false)}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ gap: 8, padding: 16, paddingBottom: sheetBottomInset + 20 }}
          >
            <Text className="font-sans text-sm text-foreground-muted">
              {gt("Tap a question to scroll to it.")}
            </Text>
            {props.questions.map(({ question, side }) => (
              <Pressable
                key={question.requestId}
                accessibilityRole="button"
                className="flex-row items-start gap-2 rounded-xl bg-card px-3 py-2.5"
                onPress={() => {
                  setOpen(false);
                  props.onJump(question);
                }}
              >
                <SymbolView
                  name={question.secret ? { ios: "lock", android: "lock" } : "questionmark.bubble"}
                  size={16}
                  tintColorClassName="accent-foreground"
                />
                <View className="min-w-0 flex-1 gap-1">
                  <Text className="font-sans text-sm font-medium text-foreground">
                    {question.questions[0]?.question}
                  </Text>
                  <Text className="font-sans text-xs text-foreground-muted">
                    {side === "above" ? gt("Above") : gt("Below")}
                  </Text>
                </View>
                <QuestionUrgencyBadge question={question} />
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}
    </>
  );
}
