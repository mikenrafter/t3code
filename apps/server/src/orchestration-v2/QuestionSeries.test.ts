import { describe, expect, it } from "vite-plus/test";

import { chosenLabels, type QuestionItem } from "./QuestionSeries.ts";

const answered = (answers: ReadonlyArray<string>, attachments: ReadonlyArray<string> = []) =>
  ({
    questions: [
      {
        id: "platform",
        options: [{ label: "Android only", description: "", value: "android" }],
      },
    ],
    questionAnswer: {
      answers: { platform: answers },
      attachmentsByQuestionId: { platform: attachments },
    },
  }) as unknown as QuestionItem;

describe("chosenLabels", () => {
  // why: a late answer with nothing chosen must still read as an answer, or mobile leaves the
  // resolved superseded row tappable (fix-r2 nit 6). Same wording as the delivered message.
  // # catches: returning "" for an attachment-only or empty answer.
  it.each([
    ["an option", answered(["android"]), "Android only"],
    ["attachments only", answered([], ["attachment-1"]), "(attachments only)"],
    ["nothing", answered([]), "(none)"],
    ["a blank answer with attachments", answered([" "], ["attachment-1"]), "(attachments only)"],
  ])("labels %s", (_name, item, expected) => {
    expect(chosenLabels(item)).toBe(expected);
  });
});
