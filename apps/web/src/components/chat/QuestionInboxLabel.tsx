import { T } from "gt-react";
import { LockIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import type { InboxQuestion } from "./questionInbox";

export function QuestionInboxLabel({ question }: { readonly question: InboxQuestion }) {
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
          {question.urgency === "blocking" ? (
            <T>Blocking</T>
          ) : question.urgency === "waiting" ? (
            <T>Waiting</T>
          ) : (
            <T>Default</T>
          )}
        </span>
      </span>
      <span className="min-w-0 wrap-anywhere text-sm leading-snug">{question.label}</span>
    </span>
  );
}
