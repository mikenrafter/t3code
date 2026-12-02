import {
  compactAnswerBody,
  compactAnswerLabel,
  parseAnswerMessage,
} from "@t3tools/shared/questionAnswerMessage";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { QuestionNumberPill } from "./QuestionNumberPill";

/**
 * An answered numbered question as one row: "Q-07 · Header → chosen answer". It opens, inside the
 * same box, to the exact text the server stored and sent to the agent, never a rebuild from current
 * state. The label wraps rather than truncating.
 */
export function CompactAnswerRow({ text }: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  const parsed = parseAnswerMessage(text);
  if (parsed === null) return null;
  return (
    <div className="py-1.5" data-compact-answer>
      <div className="rounded-xl border border-success/25 bg-success/8">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={compactAnswerLabel(parsed)}
          className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-success/8 focus:outline-2 focus:-outline-offset-2 focus:outline-ring"
          onClick={() => setExpanded((open) => !open)}
        >
          <CheckIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success-foreground" />
          <QuestionNumberPill number={parsed.questionNumber} />
          <span className="min-w-0 flex-1 wrap-anywhere">{compactAnswerBody(parsed)}</span>
          <ChevronDownIcon
            aria-hidden
            className={cn(
              "mt-0.5 size-3.5 shrink-0 text-muted-foreground",
              expanded && "rotate-180",
            )}
          />
        </button>
        {expanded ? (
          <pre className="px-3 pb-2.5 font-mono text-xs/relaxed whitespace-pre-wrap wrap-anywhere text-muted-foreground">
            {text}
          </pre>
        ) : null}
      </div>
    </div>
  );
}
