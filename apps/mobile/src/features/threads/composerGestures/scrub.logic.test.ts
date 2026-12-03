import { expect, it } from "vite-plus/test";

import {
  findScrubRange,
  moveScrub,
  scrubScrollDelta,
  startScrub,
  type ScrubRow,
} from "./scrub.logic";

const history: readonly ScrubRow[] = [
  "user",
  "agent",
  "answer",
  "tool",
  "agent",
  "tool",
  "agent",
  "user",
  "agent",
];

const range = { stop: 0, first: 4, end: 6 };

it("opens the groups intersecting the viewport and starts at the nearest check-in", () => {
  // catches: selecting the centre tool row or cutting either group at a viewport edge
  // reaches: findScrubRange with a partially visible group at each edge
  const viewport = { top: 100, bottom: 300 };
  const measuredRows = [
    { index: 0, top: 5, bottom: 80 },
    { index: 1, top: 80, bottom: 130 },
    { index: 2, top: 130, bottom: 180 },
    { index: 3, top: 180, bottom: 215 },
    { index: 4, top: 215, bottom: 240 },
    { index: 5, top: 240, bottom: 299 },
    { index: 6, top: 299, bottom: 355 },
    { index: 7, top: 355, bottom: 419 },
  ];

  expect(findScrubRange(history, measuredRows, viewport)).toEqual(range);
});

it("budgets older travel, holds at the stop, and reverses at a constant 1.5×", () => {
  // catches: counting tool rows, ignoring the answer detent, retaining drag at the stop,
  // or changing newer speed once past the starting check-in
  // reaches: startScrub and moveScrub with a split drag, overshoot, and reversal
  const start = startScrub(history, range, 120);

  // 72 px of usable travel covers four units: 1 to the answer, 2 to leave it, 1 to the stop.
  expect.soft(start.step).toBe(18);
  expect.soft(startScrub(history, range, 50).step).toBe(10);
  expect.soft(startScrub(history, range, 216).step).toBe(26);

  let state = start;
  const trace = [17, 1, 35, 1, 18, 200, -11, -1, -24, -12, -48].map((delta) => {
    const move = moveScrub(state, delta);
    state = move.state;
    return [state.selected, move.steps];
  });

  expect(trace).toEqual([
    [4, []],
    [2, [{ index: 2, haptic: "rigid" }]],
    [2, []],
    [1, [{ index: 1, haptic: "selection" }]],
    [0, [{ index: 0, haptic: "rigid" }]],
    [0, []],
    [0, []],
    [1, [{ index: 1, haptic: "selection" }]],
    [
      4,
      [
        { index: 2, haptic: "rigid" },
        { index: 4, haptic: "selection" },
      ],
    ],
    [6, [{ index: 6, haptic: "selection" }]],
    [6, []],
  ]);
});

it("scrolls the selected check-in only far enough to clear the dead zone or preview", () => {
  // catches: using the row centre or ignoring the preview card's lower edge
  // reaches: scrubScrollDelta with rows touching either edge and a tall selected row
  const viewport = { top: 100, bottom: 300 };

  expect([
    scrubScrollDelta(viewport, { top: 130, bottom: 270 }),
    scrubScrollDelta(viewport, { top: 123, bottom: 156 }),
    scrubScrollDelta(viewport, { top: 242, bottom: 281 }),
    scrubScrollDelta(viewport, { top: 145, bottom: 188 }, 150),
    scrubScrollDelta(viewport, { top: 138, bottom: 310 }),
  ]).toEqual([0, -7, 11, -13, 8]);
});
