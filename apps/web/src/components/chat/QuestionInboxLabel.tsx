import { T } from "gt-react";
import { CircleAlertIcon, CircleArrowRightIcon, ClockIcon, LockIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { QuestionNumberPill } from "./QuestionNumberPill";
import type { InboxQuestion } from "./questionInbox";

const urgencyClass = (urgency: InboxQuestion["urgency"]) =>
  urgency === "blocking"
    ? "text-destructive-foreground"
    : urgency === "waiting"
      ? "text-warning-foreground"
      : "text-success-foreground";

const urgencyIcon = (urgency: InboxQuestion["urgency"]) =>
  urgency === "blocking"
    ? CircleAlertIcon
    : urgency === "waiting"
      ? ClockIcon
      : CircleArrowRightIcon;

function UrgencyWord({ urgency }: { readonly urgency: InboxQuestion["urgency"] }) {
  return urgency === "blocking" ? (
    <T>Blocking</T>
  ) : urgency === "waiting" ? (
    <T>Waiting</T>
  ) : (
    <T>Default</T>
  );
}

export function QuestionInboxLabel({
  question,
  number,
}: {
  readonly question: InboxQuestion;
  readonly number?: string | undefined;
}) {
  if (number !== undefined) {
    const Icon = urgencyIcon(question.urgency);
    // A numbered question reads as one line: its pill, its text, and the urgency at the end.
    return (
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <QuestionNumberPill number={number} className="mt-0.5" />
        <span className="min-w-0 flex-1 wrap-anywhere text-sm leading-snug">{question.label}</span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 text-xs font-bold",
            urgencyClass(question.urgency),
          )}
        >
          <Icon aria-hidden className="size-3" />
          <UrgencyWord urgency={question.urgency} />
        </span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-1.5 text-2xs">
        {question.target.type === "secret" ? (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <LockIcon aria-hidden className="size-3" />
            <T>Password request</T>
          </span>
        ) : null}
        <span
          className={cn(
            "rounded px-1.5 py-0.5 font-medium",
            question.urgency === "blocking" && "bg-destructive/10 text-destructive-foreground",
            question.urgency === "waiting" && "bg-warning-surface text-warning-foreground",
            question.urgency === "default" && "bg-success/10 text-success-foreground",
          )}
        >
          <UrgencyWord urgency={question.urgency} />
        </span>
      </span>
      <span className="min-w-0 wrap-anywhere text-sm leading-snug">{question.label}</span>
    </span>
  );
}
