import type { RuntimeRequestId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { use, useState } from "react";

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { QuestionInboxLabel } from "./QuestionInboxLabel";
import { QuestionNumberPill } from "./QuestionNumberPill";
import { SecretRequestCard } from "./SecretRequestCard";
import type { InboxQuestion } from "./questionInbox";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";

const QUESTION_CARD_CLASS =
  "flex w-full cursor-pointer rounded-xl border border-border/60 bg-card px-3.5 py-3 text-left hover:bg-accent/35 focus:outline-2 focus:outline-offset-2 focus:outline-ring";

export function TimelineQuestionCard({
  row,
  question,
  onOpenQuestion,
}: {
  readonly row: Extract<TimelineRow, { kind: "event" }>;
  readonly question: InboxQuestion;
  readonly onOpenQuestion: ((requestId: RuntimeRequestId) => void) | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const [secureFormOpen, setSecureFormOpen] = useState(false);
  const { item, visibility } = row.projectedItem;
  if (item.type === "secret_request") {
    return (
      <Collapsible className="py-2.5" open={secureFormOpen} onOpenChange={setSecureFormOpen}>
        <CollapsibleTrigger className={QUESTION_CARD_CLASS} data-question-card>
          <QuestionInboxLabel question={question} />
        </CollapsibleTrigger>
        <CollapsiblePanel animate={false}>
          {secureFormOpen ? (
            <div className="pt-2">
              <SecretRequestCard
                environmentId={ctx.activeThreadEnvironmentId}
                item={item}
                visibility={visibility}
              />
            </div>
          ) : null}
        </CollapsiblePanel>
      </Collapsible>
    );
  }
  if (item.type !== "user_input_request") return null;
  return (
    <div className="py-2.5">
      <div className="rounded-xl border border-border/60 bg-card">
        <button
          type="button"
          className="flex w-full cursor-pointer rounded-xl px-3.5 py-3 text-left hover:bg-accent/35 focus:outline-2 focus:outline-offset-2 focus:outline-ring"
          data-question-card
          disabled={onOpenQuestion === undefined}
          onClick={() => onOpenQuestion?.(item.requestId)}
        >
          <QuestionInboxLabel question={question} number={item.questionNumber} />
        </button>
        {row.replaces?.map((replaced) => (
          <div
            key={replaced.requestId}
            className="space-y-0.5 pb-2.5 ps-[3.25rem] pe-3.5 text-xs text-muted-foreground"
            data-replaced-question
          >
            <div className="flex flex-wrap items-center gap-1">
              <T>replaces</T>{" "}
              {replaced.questionNumber === undefined ? null : (
                <QuestionNumberPill number={replaced.questionNumber} muted />
              )}{" "}
              <s>{replaced.header}</s>
            </div>
            {replaced.lateAnswer === undefined ? null : (
              <div className="text-warning-foreground" data-late-answer>
                {gt("↩ Late answer to {number} sent to agent: {answer}", {
                  number: replaced.questionNumber ?? replaced.header,
                  answer: replaced.lateAnswer,
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
