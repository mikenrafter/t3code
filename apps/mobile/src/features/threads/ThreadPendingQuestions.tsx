import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import type { MobileInboxQuestion } from "../home/questionInbox";
import { PendingQuestionSheet, type OffscreenThreadQuestion } from "./PendingQuestionSheet";

export function ThreadPendingQuestions(props: {
  readonly questions: readonly OffscreenThreadQuestion[];
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const count = props.questions.length;
  if (count === 0) {
    if (open) setOpen(false);
    return null;
  }
  return (
    <>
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
      {open ? (
        <PendingQuestionSheet
          title={gt("Pending questions")}
          questions={props.questions}
          onClose={() => setOpen(false)}
          onJump={props.onJump}
        />
      ) : null}
    </>
  );
}
