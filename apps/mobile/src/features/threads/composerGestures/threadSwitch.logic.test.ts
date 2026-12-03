import { expect, it } from "vite-plus/test";

import {
  moveThreadSwitch,
  releaseThreadSwitch,
  startThreadSwitch,
  threadSwitchOffset,
} from "./threadSwitch.logic";

const track = { threadCount: 4, width: 400 };

it("follows at 1× before a commit and springs through the loop gap after crossing it", () => {
  // catches: moving at the 4× decision speed, committing early, or misplacing a backward wrap
  // reaches: moveThreadSwitch and threadSwitchOffset on either side of both loop gaps
  const origin = startThreadSwitch(track, 0);
  const following = moveThreadSwitch(origin, 55);
  expect.soft(following.motion).toBe("follow");
  expect.soft(following.destination).toBeCloseTo(-0.1375, 10);
  expect.soft(following.haptic).toBeUndefined();

  const wrapped = moveThreadSwitch(following.state, 56);
  expect
    .soft([wrapped.motion, wrapped.destination, wrapped.haptic])
    .toEqual(["spring", -1, "heavy"]);
  const next = moveThreadSwitch(wrapped.state, 112);
  expect.soft([next.motion, next.destination, next.haptic]).toEqual(["spring", -2, "selection"]);
  const forward = moveThreadSwitch(startThreadSwitch(track, 3), -56);
  expect
    .soft([forward.motion, forward.destination, forward.haptic])
    .toEqual(["spring", 4, "heavy"]);

  // A loop gap adds 84 px to the 400 px between neighbours, also at negative ordinals.
  expect([-1, -0.5, 0, 3, 3.5, 4].map((position) => threadSwitchOffset(track, position))).toEqual([
    -484, -242, 0, 1200, 1442, 1684,
  ]);
});

it("settles a quick release at most one thread away and leaves a short drag on the original", () => {
  // catches: rounding an uncommitted drag into a switch, capping a 500 ms drag,
  // or clamping the wrapped index instead of the signed distance from the origin
  // reaches: releaseThreadSwitch just before and at the time boundary in both directions
  const origin = startThreadSwitch(track, 0);
  const short = moveThreadSwitch(origin, 54).state;
  const pastStart = moveThreadSwitch(moveThreadSwitch(origin, 56).state, 112).state;
  const last = startThreadSwitch(track, 3);
  const pastEnd = moveThreadSwitch(moveThreadSwitch(last, -56).state, -112).state;

  expect([
    releaseThreadSwitch(short, 100),
    releaseThreadSwitch(pastStart, 499),
    releaseThreadSwitch(pastStart, 500),
    releaseThreadSwitch(pastEnd, 499),
    releaseThreadSwitch(pastEnd, 500),
  ]).toEqual([
    { position: 0, threadIndex: 0 },
    { position: -1, threadIndex: 3 },
    { position: -2, threadIndex: 2 },
    { position: 4, threadIndex: 0 },
    { position: 5, threadIndex: 1 },
  ]);
});
