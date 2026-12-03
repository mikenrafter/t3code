import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import { cn } from "../../lib/cn";
import { questionUrgency, type MobileInboxQuestion } from "../home/questionInbox";
import { comparePendingQuestions } from "./threadQuestionIndicators";
import { QuestionUrgencyBadge } from "./QuestionUrgencyBadge";

export interface OffscreenThreadQuestion {
  readonly question: MobileInboxQuestion;
  readonly side: "above" | "below";
}

export function ThreadPendingQuestions(props: {
  readonly questions: readonly OffscreenThreadQuestion[];
  readonly variant?: "card" | "square";
  readonly lead?: OffscreenThreadQuestion;
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const sheetBottomInset = useSheetContentBottomInset();
  if (open && props.questions.length === 0) setOpen(false);

  const count = props.questions.length;
  const compact = props.variant === "square";
  const rows = props.variant ? [...props.questions].sort(comparePendingQuestions) : props.questions;
  const lead = props.lead ?? rows[0];
  const urgency = lead ? questionUrgency(lead.question) : "waiting";
  const dotColor = urgency === "blocking" ? "bg-danger-foreground" : "bg-warning-foreground";
  const unanswered = gt(
    "{count, plural, one {{count} unanswered question} other {{count} unanswered questions}}",
    { count },
  );
  return (
    <>
      {lead && props.variant ? (
        <View className={cn("relative mb-1.5", compact && "self-start")}>
          {count > 1 ? (
            <View
              pointerEvents="none"
              className={cn(
                "absolute -bottom-1 inset-x-2 h-5 rounded-xl border border-border bg-card",
                compact && "inset-x-1",
              )}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={compact ? unanswered : undefined}
            accessibilityState={{ expanded: open }}
            className={cn(
              "flex-row items-center rounded-xl border border-border bg-card",
              compact ? "size-11 justify-center" : "gap-2.5 px-3 py-2",
            )}
            onPress={() => setOpen(true)}
          >
            <View
              className={cn(
                "shrink-0 rounded-full",
                dotColor,
                compact ? "absolute right-1.5 top-1.5 size-1.5" : "size-2",
              )}
            />
            {compact ? (
              <Text className="font-sans text-base font-bold text-foreground">{count}</Text>
            ) : (
              <>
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
              </>
            )}
          </Pressable>
        </View>
      ) : count > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className="flex-row items-center gap-2 rounded-xl bg-card px-3 py-2"
          onPress={() => setOpen(true)}
        >
          <SymbolView name="pin" size={16} tintColorClassName="accent-foreground" />
          <Text className="flex-1 font-sans text-sm font-bold text-foreground">
            {gt("Pending questions ({count})", { count: String(count) })}
          </Text>
          <SymbolView name="chevron.down" size={13} tintColorClassName="accent-foreground" />
        </Pressable>
      ) : null}
      {open && props.questions.length > 0 ? (
        <Sheet
          title={props.variant ? gt("Unanswered in this thread") : gt("Pending questions")}
          onClose={() => setOpen(false)}
        >
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ gap: 8, padding: 16, paddingBottom: sheetBottomInset + 20 }}
          >
            <Text className="font-sans text-sm text-foreground-muted">
              {gt("Tap a question to scroll to it.")}
            </Text>
            {rows.map(({ question, side }) => (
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
