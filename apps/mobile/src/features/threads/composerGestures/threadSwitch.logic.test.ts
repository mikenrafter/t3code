import { expect, it } from "vite-plus/test";

import {
  moveThreadSwitch,
  rebaseThreadSwitch,
  releaseThreadSwitch,
  startThreadSwitch,
  threadSwitchOffset,
} from "./threadSwitch.logic";

const track = { threadIds: ["zulu", "middle", "alpha", "beta"], width: 400 };

it("follows at 1× before a commit and springs through the loop gap after crossing it", () => {
  // # catches: following at 4×, committing early, reversing from the integer slot instead of the
  // finger position at the last commit, or misplacing a backward wrap
  // # reaches: when the drag crosses a loop gap and then reverses just short of another commit
  const origin = startThreadSwitch(track, "zulu", 0);
  const following = moveThreadSwitch(origin, 55);
  expect.soft(following.motion).toBe("follow");
  expect.soft(following.destination).toBeCloseTo(-0.1375, 10);
  expect.soft(following.haptic).toBeUndefined();

  const wrapped = moveThreadSwitch(following.state, 56);
  expect
    .soft([wrapped.motion, wrapped.destination, wrapped.haptic])
    .toEqual(["spring", -1, "heavy"]);
  const back = moveThreadSwitch(wrapped.state, 40);
  // The finger reversed by 16 px since the commit. The camera follows those 16 px across a 400 px slot.
  expect.soft(back.destination).toBeCloseTo(-0.96, 10);
  expect.soft(back.haptic).toBeUndefined();

  const next = moveThreadSwitch(wrapped.state, 112);
  expect.soft([next.destination, next.haptic]).toEqual([-2, "selection"]);
  const forward = moveThreadSwitch(startThreadSwitch(track, "beta", 0), -56);
  expect
    .soft([forward.motion, forward.destination, forward.haptic])
    .toEqual(["spring", 4, "heavy"]);

  // A loop gap adds 84 px to the 400 px between neighbours, also at negative ordinals.
  expect([-1, -0.5, 0, 3, 3.5, 4].map((position) => threadSwitchOffset(track, position))).toEqual([
    -484, -242, 0, 1200, 1442, 1684,
  ]);
});

it("settles a quick release at most one thread away and leaves a short drag on the original", () => {
  // # catches: rounding an uncommitted drag, timing from pointer down, or capping a 500 ms drag
  // # reaches: when a drag locks at 350 ms, release at lock + 499 or + 500 ms in either direction
  const origin = startThreadSwitch(track, "zulu", 350);
  const short = moveThreadSwitch(origin, 54).state;
  const pastStart = moveThreadSwitch(moveThreadSwitch(origin, 56).state, 112).state;
  const last = startThreadSwitch(track, "beta", 350);
  const pastEnd = moveThreadSwitch(moveThreadSwitch(last, -56).state, -112).state;

  expect([
    releaseThreadSwitch(short, 450),
    releaseThreadSwitch(short, 900),
    releaseThreadSwitch(pastStart, 849),
    releaseThreadSwitch(pastStart, 850),
    releaseThreadSwitch(pastEnd, 849),
    releaseThreadSwitch(pastEnd, 850),
  ]).toEqual([
    { position: 0, threadId: "zulu" },
    { position: 0, threadId: "zulu" },
    { position: -1, threadId: "beta" },
    { position: -2, threadId: "alpha" },
    { position: 4, threadId: "zulu" },
    { position: 5, threadId: "middle" },
  ]);
});

it("keeps the committed thread when a neighbour leaves the visible group mid-switch", () => {
  // # catches: retaining the committed ordinal and opening a different thread at that ordinal
  // # reaches: when the displayed group loses an earlier thread, a slow release opens the same id
  const start = startThreadSwitch(track, "zulu", 0);
  const first = moveThreadSwitch(start, -56).state;
  const second = moveThreadSwitch(first, -112).state;
  const updatedTrack = { ...track, threadIds: ["zulu", "alpha", "beta"] };
  const rebased = rebaseThreadSwitch(second, updatedTrack);

  expect([
    releaseThreadSwitch(first, 900),
    releaseThreadSwitch(second, 900),
    releaseThreadSwitch(rebased, 900),
  ]).toEqual([
    { position: 1, threadId: "middle" },
    { position: 2, threadId: "alpha" },
    { position: 1, threadId: "alpha" },
  ]);
});

it("stays on the open thread without ticking in a group of one", () => {
  // # catches: looping back to the same thread and firing the wrap haptic
  // # reaches: when the same drag crosses a loop gap in a larger group, only that group switches
  const alone = { ...track, threadIds: ["beta"] };
  const singleMove = moveThreadSwitch(startThreadSwitch(alone, "beta", 0), -56);
  const groupMove = moveThreadSwitch(startThreadSwitch(track, "beta", 0), -56);

  expect([
    [singleMove.destination, singleMove.haptic, releaseThreadSwitch(singleMove.state, 650)],
    [groupMove.destination, groupMove.haptic, releaseThreadSwitch(groupMove.state, 650)],
  ]).toEqual([
    [0, undefined, { position: 0, threadId: "beta" }],
    [4, "heavy", { position: 4, threadId: "zulu" }],
  ]);
});
