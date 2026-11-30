import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { QuestionInboxLabel } from "../chat/QuestionInboxLabel";
import {
  compareInboxQuestions,
  finishQuestionJump,
  questionKey,
  requestQuestionJump,
  threadInboxQuestions,
} from "../chat/questionInbox";

export function SidebarQuestionInbox({
  threads,
  serverConfigs,
  environmentLabels,
  onNavigate,
}: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly environmentLabels: ReadonlyMap<EnvironmentId, string>;
  readonly onNavigate: (threadRef: ScopedThreadRef) => Promise<void>;
}) {
  const gt = useGT();
  const enabled = new Set(
    [...serverConfigs].flatMap(([id, config]) =>
      config.settings.questionInboxEnabled ? [id] : [],
    ),
  );
  const entries = (enabled.size === 0 ? [] : threads)
    .flatMap((thread) =>
      enabled.has(thread.environmentId)
        ? threadInboxQuestions(thread).map((question) => ({ thread, question }))
        : [],
    )
    .sort((left, right) => compareInboxQuestions(left.question, right.question));
  if (entries.length === 0) return null;

  return (
    <section
      aria-label={gt("Question inbox")}
      className="mb-2 min-w-0 border-b border-sidebar-border pb-2"
      data-thread-selection-safe
    >
      <h2 className="px-2.5 py-1.5 text-xs font-medium text-sidebar-muted-foreground">
        {gt("Needs you ({count})", { count: entries.length })}
      </h2>
      <ul className="flex flex-col gap-px">
        {entries.map(({ thread, question }) => {
          const threadRef = scopeThreadRef(thread.environmentId, thread.id);
          const environmentLabel = environmentLabels.get(thread.environmentId);
          return (
            <li
              key={JSON.stringify([
                threadRef.environmentId,
                threadRef.threadId,
                questionKey(question.target),
              ])}
            >
              <button
                type="button"
                onClick={() => {
                  const jump = { threadRef, target: question.target };
                  requestQuestionJump(jump);
                  void onNavigate(threadRef).catch(() => finishQuestionJump(jump));
                }}
                className="flex w-full cursor-pointer flex-col gap-1 rounded-md px-2.5 py-2 text-left text-sidebar-foreground hover:bg-sidebar-row-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <QuestionInboxLabel question={question} />
                <span className="min-w-0 wrap-anywhere text-2xs text-sidebar-muted-foreground">
                  {environmentLabel ? `${thread.title} · ${environmentLabel}` : thread.title}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
