import { compactAnswerLabel, parseAnswerMessage } from "@t3tools/shared/questionAnswerMessage";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";

/**
 * An answered numbered question as one line: "Q-07 · Header → chosen answer". It opens to the exact
 * text the server stored and sent to the agent, never a rebuild from current state.
 */
export function CompactAnswerRow({ text }: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  const parsed = parseAnswerMessage(text);
  if (parsed === null) return null;
  return (
    <div className="py-1.5" data-compact-answer>
      <button
        type="button"
        aria-expanded={expanded}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 text-left text-sm hover:bg-accent/35 focus:outline-2 focus:-outline-offset-2 focus:outline-ring"
        onClick={() => setExpanded((open) => !open)}
      >
        <CheckIcon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
        <span className="min-w-0 flex-1 truncate">{compactAnswerLabel(parsed)}</span>
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 text-muted-foreground", expanded && "rotate-180")}
        />
      </button>
      {expanded ? (
        <pre className="mt-1.5 whitespace-pre-wrap wrap-anywhere rounded-lg bg-muted/40 px-3 py-2 font-sans text-xs text-muted-foreground">
          {text}
        </pre>
      ) : null}
    </div>
  );
}
