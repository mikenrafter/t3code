import { expect, it } from "vite-plus/test";

import { compactAnswerLabel, parseAnswerMessage } from "./questionAnswerMessage.ts";

// # catches: reading the first value in the header as the label, or leaving the "(value: …)" suffix on.
it("compacts a series answer to number, header and chosen label", () => {
  const parsed = parseAnswerMessage(
    '[Answer · Q-04 · Platform · id platform · series "Release · checks" 2/5]\n' +
      "Chosen: Android only (value: android), Web (value: web)\nNote: Beta.\nSeries complete.",
  );
  expect(parsed && compactAnswerLabel(parsed)).toBe("Q-04 · Platform → Android only, Web");
});

// # catches: dropping the late-answer marker or accepting free text as an answer message.
it("reads a late answer's replacement and rejects other text", () => {
  expect(
    parseAnswerMessage(
      "[Answer · Q-01 · Three measures · id qs-x · superseded by Q-03]\nChosen: Three (value: three)",
    ),
  ).toEqual({
    questionNumber: "Q-01",
    header: "Three measures",
    chosen: "Three",
    supersededBy: "Q-03",
  });
  expect(parseAnswerMessage("Which platform?\nAndroid")).toBeNull();
});
