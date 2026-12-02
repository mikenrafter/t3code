import * as DateTime from "effect/DateTime";
import type {
  OrchestrationV2QuestionNumber,
  OrchestrationV2TurnItem,
  RuntimeRequestId,
} from "@t3tools/contracts";

export type QuestionItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "user_input_request" }
>;

export const isQuestionItem = (item: OrchestrationV2TurnItem): item is QuestionItem =>
  item.type === "user_input_request";

const MAX_QUESTION_NUMBER = 99;

const formatQuestionNumber = (value: number) =>
  `Q-${String(value).padStart(2, "0")}` as OrchestrationV2QuestionNumber;

const parseQuestionNumber = (number: string) => Number(number.slice(2));

/**
 * The next number for a thread. It continues from the newest numbered question, wraps after Q-99 and
 * skips numbers that still belong to an open question. The thread's own items hold the state, so a
 * restart cannot lose it.
 */
export function nextQuestionNumber(
  items: ReadonlyArray<QuestionItem>,
  isOpen: (item: QuestionItem) => boolean,
): OrchestrationV2QuestionNumber {
  let last = 0;
  let lastOrdinal = -1;
  const occupied = new Set<number>();
  for (const item of items) {
    if (item.questionNumber === undefined) continue;
    const value = parseQuestionNumber(item.questionNumber);
    if (item.ordinal > lastOrdinal) {
      lastOrdinal = item.ordinal;
      last = value;
    }
    if (isOpen(item)) occupied.add(value);
  }
  let candidate = last;
  for (let step = 0; step < MAX_QUESTION_NUMBER; step++) {
    candidate = (candidate % MAX_QUESTION_NUMBER) + 1;
    if (!occupied.has(candidate)) return formatQuestionNumber(candidate);
  }
  // All 99 numbers are open. A repeat is better than refusing the question.
  return formatQuestionNumber((last % MAX_QUESTION_NUMBER) + 1);
}

const startedMillis = (item: QuestionItem) =>
  item.startedAt === null ? 0 : DateTime.toEpochMillis(item.startedAt);

/** A member may join by id alone, so the title is the first one any member of the series carries. */
export function seriesTitle(item: QuestionItem, items: ReadonlyArray<QuestionItem>): string {
  const seriesId = item.series?.id;
  return (
    item.series?.title ??
    items.find(
      (candidate) => candidate.series?.id === seriesId && candidate.series?.title !== undefined,
    )?.series?.title ??
    seriesId ??
    ""
  );
}

/** Series order: position first (members without one come last), then creation, then ordinal. */
export function seriesMembers(
  items: ReadonlyArray<QuestionItem>,
  seriesId: string,
): ReadonlyArray<QuestionItem> {
  return items
    .filter((item) => item.series?.id === seriesId && item.supersededBy === undefined)
    .toSorted(
      (left, right) =>
        (left.series?.position ?? Number.POSITIVE_INFINITY) -
          (right.series?.position ?? Number.POSITIVE_INFINITY) ||
        startedMillis(left) - startedMillis(right) ||
        left.ordinal - right.ordinal,
    );
}

const label = (item: QuestionItem) =>
  [item.questionNumber, item.questions[0]?.header].filter(Boolean).join(" · ");

export interface AnswerMessageInput {
  readonly item: QuestionItem;
  readonly items: ReadonlyArray<QuestionItem>;
  readonly openRequestIds: ReadonlySet<RuntimeRequestId>;
  /** The answer as the client sent it, before the note is split from the choice. */
  readonly rawAnswer: unknown;
  readonly hasAttachments: boolean;
}

/** The values an answer carries, whether the client sent one string, a list or `{ answers }`. */
function pickedAnswers(raw: unknown): ReadonlyArray<string> {
  return typeof raw === "string"
    ? [raw]
    : Array.isArray(raw)
      ? (raw as ReadonlyArray<string>)
      : typeof raw === "object" && raw !== null && "answers" in raw
        ? (raw.answers as ReadonlyArray<string>)
        : [];
}

/**
 * What a question's answer reads as to its owner: the labels of the options chosen, or the same
 * placeholder the delivered message uses when none were.
 */
export function chosenLabels(item: QuestionItem): string {
  const question = item.questions[0];
  const raw = question === undefined ? undefined : item.questionAnswer?.answers[question.id];
  const labels = pickedAnswers(raw)
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map(
      (value) =>
        question?.options.find((option) => (option.value ?? option.label) === value)?.label ??
        value,
    );
  if (labels.length > 0) return labels.join(", ");
  const attachments =
    question === undefined ? undefined : item.questionAnswer?.attachmentsByQuestionId[question.id];
  return (attachments?.length ?? 0) > 0 ? "(attachments only)" : "(none)";
}

function chosenAndNote(input: AnswerMessageInput) {
  const question = input.item.questions[0]!;
  const raw = input.rawAnswer;
  const picked = pickedAnswers(raw);
  const note =
    typeof raw === "object" && raw !== null && "note" in raw && typeof raw.note === "string"
      ? raw.note.trim()
      : "";
  const chosen = picked
    .map((answer) => answer.trim())
    .filter((answer) => answer.length > 0)
    .map((answer) => {
      const option = question.options.find(
        (candidate) => (candidate.value ?? candidate.label) === answer,
      );
      return option === undefined ? answer : `${option.label} (value: ${option.value ?? answer})`;
    });
  return {
    chosen:
      chosen.length > 0
        ? chosen.join(", ")
        : input.hasAttachments
          ? "(attachments only)"
          : "(none)",
    note,
  };
}

/**
 * The text the agent receives for a numbered question. It is stored on the answer message when the
 * answer arrives, so it describes the state at that moment and is never rebuilt.
 */
export function renderAnswerMessage(input: AnswerMessageInput): string {
  const { item, items } = input;
  const question = item.questions[0]!;
  const byId = new Map(items.map((candidate) => [candidate.requestId, candidate]));
  // A superseded question reports what replaced it, not its series position.
  const inSeries = item.series !== undefined && item.supersededBy === undefined;
  const members = inSeries ? seriesMembers(items, item.series!.id) : [];
  const position = members.findIndex((member) => member.requestId === item.requestId);
  const header = [
    "Answer",
    item.questionNumber,
    question.header,
    `id ${question.id}`,
    ...(!inSeries
      ? []
      : [
          `series "${seriesTitle(item, items)}"${
            position < 0 ? "" : ` ${position + 1}/${members.length}`
          }`,
        ]),
    ...(item.supersededBy === undefined
      ? []
      : [`superseded by ${byId.get(item.supersededBy)?.questionNumber ?? item.supersededBy}`]),
  ];
  const { chosen, note } = chosenAndNote(input);
  const lines = [`[${header.join(" · ")}]`, `Chosen: ${chosen}`];
  if (note.length > 0) lines.push(`Note: ${note}`);
  const replaced = (item.supersedes ?? []).flatMap((requestId) => {
    const target = byId.get(requestId);
    return target === undefined ? [] : [label(target)];
  });
  if (replaced.length > 0) lines.push(`Supersedes: ${replaced.join(", ")}`);
  if (inSeries) {
    const open = members.filter(
      (member) => member.requestId !== item.requestId && input.openRequestIds.has(member.requestId),
    );
    lines.push(
      open.length > 0
        ? `Still open in this series: ${open.map(label).join(", ")}`
        : "Series complete.",
    );
  }
  return lines.join("\n");
}
