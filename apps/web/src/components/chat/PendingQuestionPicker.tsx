import { T, useGT } from "gt-react";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Popover, PopoverClose, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { QuestionInboxLabel } from "./QuestionInboxLabel";
import { type InboxQuestion, type QuestionTarget, questionKey } from "./questionInbox";

export interface OffscreenQuestion {
  readonly question: InboxQuestion;
  readonly side: "above" | "below";
}

export function PendingQuestionPicker({
  questions,
  onSelect,
}: {
  readonly questions: readonly OffscreenQuestion[];
  readonly onSelect: (target: QuestionTarget) => void;
}) {
  const gt = useGT();
  const [returnFocus, setReturnFocus] = useState(true);
  if (questions.length === 0) return null;

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) setReturnFocus(true);
      }}
    >
      <PopoverTrigger render={<Button size="sm" variant="secondary" />}>
        <ArrowUpDownIcon aria-hidden />
        {gt(
          "{count, plural, one {# pending question outside view} other {# pending questions outside view}}",
          { count: questions.length },
        )}
      </PopoverTrigger>
      <PopoverPopup width="md" finalFocus={returnFocus}>
        <PopoverTitle>
          <T>Pending questions</T>
        </PopoverTitle>
        <ul className="mt-2 flex flex-col gap-1 pb-8">
          {questions.map(({ question, side }) => {
            const Icon = side === "above" ? ArrowUpIcon : ArrowDownIcon;
            return (
              <li key={questionKey(question.target)}>
                <PopoverClose
                  className="flex w-full cursor-pointer flex-col gap-1 rounded-md p-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  onClick={() => {
                    setReturnFocus(false);
                    onSelect(question.target);
                  }}
                >
                  <QuestionInboxLabel question={question} />
                  <span className="inline-flex items-center gap-1 text-2xs text-muted-foreground">
                    <Icon aria-hidden className="size-3" />
                    {side === "above" ? <T>Above</T> : <T>Below</T>}
                  </span>
                </PopoverClose>
              </li>
            );
          })}
        </ul>
      </PopoverPopup>
    </Popover>
  );
}
