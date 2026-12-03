import { expect, it } from "vite-plus/test";

import {
  findScrubRange,
  moveScrub,
  rebaseScrub,
  scrubScrollDelta,
  startScrub,
  type ScrubRow,
} from "./scrub.logic";

function rows(kinds: readonly ScrubRow["kind"][]): ScrubRow[] {
  return kinds.map((kind, index) => ({ id: `m${index}`, kind }));
}

const history = rows([
  "user",
  "agent",
  "answer",
  "tool",
  "agent",
  "tool",
  "agent",
  "user",
  "agent",
]);
const range = { stop: 0, first: 4, end: 6 };

it("opens the visible groups for each gesture and starts at the nearest check-in", () => {
  // # catches: using the first history row, the last visible row, or the first check-in below centre
  // # reaches: when two gestures start in different viewports, each uses its visible groups
  const history = rows([
    "user",
    "agent",
    "user",
    "agent",
    "answer",
    "tool",
    "agent",
    "tool",
    "agent",
    "user",
  ]);
  const measured = [
    { index: 0, top: -150, bottom: -100 },
    { index: 1, top: -100, bottom: 5 },
    { index: 2, top: 5, bottom: 80 },
    { index: 3, top: 80, bottom: 150 },
    { index: 4, top: 150, bottom: 195 },
    { index: 5, top: 195, bottom: 230 },
    { index: 6, top: 230, bottom: 290 },
    { index: 7, top: 290, bottom: 320 },
    { index: 8, top: 320, bottom: 380 },
  ];

  expect.soft(findScrubRange(history, measured, { top: 100, bottom: 300 })).toEqual({
    stop: 2,
    first: 4,
    end: 8,
  });
  expect(findScrubRange(history, measured, { top: -130, bottom: 0 })).toEqual({
    stop: 0,
    first: 1,
    end: 1,
  });
});

it("stops at the first loaded row and requests older history when the group opener is missing", () => {
  // # catches: treating the first loaded agent row as a complete group
  // # reaches: when the visible group starts before the loaded page, findScrubRange requests history
  const page = rows(["agent", "tool", "agent", "user"]);
  const measured = [
    { index: 0, top: 0, bottom: 85 },
    { index: 1, top: 85, bottom: 110 },
    { index: 2, top: 110, bottom: 150 },
    { index: 3, top: 150, bottom: 200 },
  ];

  const viewport = { top: 60, bottom: 140 };
  expect.soft(findScrubRange(page, measured, viewport, true)).toEqual({
    stop: 0,
    first: 2,
    end: 2,
    requestOlderHistory: true,
  });
  expect(findScrubRange(page, measured, viewport, false)).toEqual({ stop: 0, first: 2, end: 2 });
});

it("budgets older travel, holds at the stop, and reverses at a constant 1.5×", () => {
  // # catches: sizing by row count or adjacency, charging a detent at the start, dropping carry,
  // retaining overshoot at either end, or changing newer speed across a detent
  // # reaches: when a drag skips tools, crosses an answer, hits both ends, and reverses
  const start = startScrub(history, range, 120);

  // 72 px of usable travel covers four units: 1 to the answer, 2 to leave it, 1 to the stop.
  expect.soft(start.step).toBe(18);
  expect.soft(startScrub(history, range, 50).step).toBe(10);
  expect.soft(startScrub(history, range, 216).step).toBe(26);

  // Four steps across six row boundaries plus one unit to leave the answer.
  expect.soft(startScrub(history, { stop: 0, first: 6, end: 6 }, 150).step).toBe(18);
  // Starting on the answer takes two regular steps. Charging for the starting detent gives 16.
  expect.soft(startScrub(history, { stop: 0, first: 2, end: 6 }, 80).step).toBe(24);
  // The tool between the answer and the next older check-in does not erase the detent.
  const answerAfterTool = rows(["user", "agent", "tool", "answer", "agent"]);
  expect.soft(startScrub(answerAfterTool, { stop: 0, first: 4, end: 4 }, 120).step).toBe(18);

  let state = start;
  const trace = [17, 1, 35, 2, 17, 200, -11, -1, -24, -12, -48, 18].map((delta) => {
    const move = moveScrub(state, delta);
    state = move.state;
    return [state.selectedId, move.steps];
  });

  expect(trace).toEqual([
    ["m4", []],
    ["m2", [{ messageId: "m2", haptic: "rigid" }]],
    ["m2", []],
    ["m1", [{ messageId: "m1", haptic: "selection" }]],
    ["m0", [{ messageId: "m0", haptic: "rigid" }]],
    ["m0", []],
    ["m0", []],
    ["m1", [{ messageId: "m1", haptic: "selection" }]],
    [
      "m4",
      [
        { messageId: "m2", haptic: "rigid" },
        { messageId: "m4", haptic: "selection" },
      ],
    ],
    ["m6", [{ messageId: "m6", haptic: "selection" }]],
    ["m6", []],
    ["m4", [{ messageId: "m4", haptic: "selection" }]],
  ]);
});

it("keeps the selected message when older history is prepended mid-scrub", () => {
  // # catches: retaining the selected array index, or stepping into the newly loaded history
  // # reaches: when rows are prepended after a detent, the same message and the original stop remain selected by id
  const start = startScrub(history, range, 120);
  const beforeLoad = moveScrub(start, 18);
  const older: readonly ScrubRow[] = [
    { id: "older-user", kind: "user" },
    { id: "older-agent", kind: "agent" },
  ];
  const afterLoad = rebaseScrub(beforeLoad.state, [...older, ...history]);
  const atStop = moveScrub(afterLoad, 200);

  expect([
    beforeLoad.state.selectedId,
    afterLoad.rows[4]?.id,
    afterLoad.selectedId,
    atStop.state.selectedId,
    atStop.steps,
  ]).toEqual([
    "m2",
    "m2",
    "m2",
    "m0",
    [
      { messageId: "m1", haptic: "selection" },
      { messageId: "m0", haptic: "rigid" },
    ],
  ]);
});

it("scrolls the selected check-in only far enough to clear the dead zone or preview", () => {
  // # catches: using the row centre or letting the preview lower the dead zone's upper boundary
  // # reaches: when a row or the preview crosses either edge of the dead zone
  const viewport = { top: 100, bottom: 300 };

  expect([
    scrubScrollDelta(viewport, { top: 130, bottom: 270 }),
    scrubScrollDelta(viewport, { top: 123, bottom: 156 }),
    scrubScrollDelta(viewport, { top: 242, bottom: 281 }),
    scrubScrollDelta(viewport, { top: 145, bottom: 188 }, 150),
    scrubScrollDelta(viewport, { top: 123, bottom: 156 }, 110),
    scrubScrollDelta(viewport, { top: 138, bottom: 310 }),
  ]).toEqual([0, -7, 11, -13, -7, 8]);
});
