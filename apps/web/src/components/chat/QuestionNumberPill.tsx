import { cn } from "~/lib/utils";

/**
 * The `Q-nn` pill of the question series design: monospace, bold, on the info tint. `muted` is the
 * answered or replaced variant.
 */
export function QuestionNumberPill({
  number,
  muted = false,
  className,
}: {
  readonly number: string;
  readonly muted?: boolean;
  readonly className?: string;
}) {
  return (
    <span
      data-question-number
      className={cn(
        "inline-block shrink-0 rounded-md px-[5px] py-0.5 font-mono text-xs/none font-bold whitespace-nowrap",
        muted ? "bg-muted text-muted-foreground" : "bg-info/15 text-info-foreground",
        className,
      )}
    >
      {number}
    </span>
  );
}
