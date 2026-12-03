import { expect, it } from "vite-plus/test";

import { initialComposerGestureSession, updateComposerGesture } from "./session.logic";

const enabled = { enabled: true, focused: false };

function replay(
  inputs: readonly Parameters<typeof updateComposerGesture>[1][],
  context: Parameters<typeof updateComposerGesture>[2] = enabled,
) {
  let session = initialComposerGestureSession;
  return inputs.map((input) => {
    const update = updateComposerGesture(session, input, context);
    session = update.session;
    return update;
  });
}

function replayEffects(inputs: Parameters<typeof replay>[0]) {
  return replay(inputs).map(({ effects }) => effects);
}

it("arms at 200 ms unless the finger crossed the slop, and focuses on a tap or held release", () => {
  // # catches: early arming, per-axis slop, keeping a canceled press captured, or focusing on cancel
  // # reaches: when an ordinary press taps, holds, crosses diagonal slop, or is canceled
  const canceledBySlop = replay([
    { type: "down", at: 0 },
    { type: "move", at: 120, translationX: 6, translationY: 6 },
    { type: "hold", at: 200 },
    { type: "up", at: 250 },
  ]);

  expect.soft(canceledBySlop[1]?.handling).toBe("native");
  expect([
    replayEffects([
      { type: "down", at: 0 },
      { type: "up", at: 60 },
    ]),
    replayEffects([
      { type: "down", at: 0 },
      { type: "move", at: 120, translationX: 0, translationY: 8 },
      { type: "hold", at: 199 },
      { type: "hold", at: 200 },
      { type: "up", at: 250 },
    ]),
    canceledBySlop.map(({ effects }) => effects),
    replayEffects([
      { type: "down", at: 0 },
      { type: "hold", at: 200 },
      { type: "cancel", at: 250 },
    ]),
  ]).toEqual([
    [[], ["focus"]],
    [[], [], [], ["medium"], ["focus"]],
    [[], [], [], []],
    [[], ["medium"], []],
  ]);
});

it("locks to the first valid axis and ends the plain-drag window on tap or expiry", () => {
  // # catches: locking downward, changing axes, timing from down, failing to renew after a plain
  // drag, or retaining the plain-drag window across a tap or expiry
  // # reaches: when scrub starts the window, a fast switch renews it until timeout or focus
  const scrub = [
    { type: "down", at: 0 },
    { type: "hold", at: 200 },
    { type: "move", at: 210, translationX: 0, translationY: -12 },
    { type: "move", at: 220, translationX: 0, translationY: 13 },
    { type: "move", at: 230, translationX: 0, translationY: -13 },
    { type: "move", at: 240, translationX: 30, translationY: -4 },
    { type: "up", at: 300 },
  ] as const;

  expect
    .soft(replayEffects(scrub))
    .toEqual([[], ["medium"], [], [], ["start-scrub"], [], ["end-scrub"]]);
  expect
    .soft(
      replayEffects([
        ...scrub,
        { type: "down", at: 4299 },
        { type: "move", at: 4300, translationX: 8, translationY: 0 },
        { type: "move", at: 4301, translationX: 9, translationY: 0 },
        { type: "move", at: 4302, translationX: 13, translationY: 0 },
        { type: "up", at: 4320 },
        { type: "down", at: 8000 },
        { type: "move", at: 8010, translationX: 13, translationY: 0 },
      ]).slice(scrub.length),
    )
    .toEqual([
      [],
      [],
      ["medium"],
      [{ type: "start-switch", at: 4302 }],
      ["end-switch"],
      [],
      ["medium", { type: "start-switch", at: 8010 }],
    ]);

  expect([
    replayEffects([
      ...scrub,
      { type: "down", at: 4300 },
      { type: "move", at: 4310, translationX: 13, translationY: 0 },
    ]).slice(scrub.length),
    replayEffects([
      ...scrub,
      { type: "down", at: 320 },
      { type: "up", at: 350 },
      { type: "down", at: 360 },
      { type: "move", at: 370, translationX: 13, translationY: 0 },
    ]).slice(scrub.length),
  ]).toEqual([
    [[], []],
    [[], ["focus"], [], []],
  ]);
});

it("leaves native focus available with the lab off or the composer already focused", () => {
  // # catches: the lab intercepting native focus by default, or arming over text selection
  // # reaches: when the same hold and drag runs with the lab enabled, disabled, or already focused
  const holdAndDrag = [
    { type: "down", at: 0 },
    { type: "hold", at: 200 },
    { type: "move", at: 210, translationX: -25, translationY: 0 },
    { type: "up", at: 260 },
  ] as const;
  const enabledDrag = replay(holdAndDrag);
  expect
    .soft(enabledDrag.map(({ effects }) => effects))
    .toEqual([[], ["medium"], [{ type: "start-switch", at: 210 }], ["end-switch"]]);
  expect.soft(enabledDrag[2]?.handling).toBe("gesture");

  const disabled = { enabled: false, focused: false };
  const unset = { focused: false };
  const focused = { enabled: true, focused: true };
  const nativeDrag = [
    ["native", []],
    ["native", []],
    ["native", []],
    ["native", []],
  ];
  const disabledAndFocusedDrags = [disabled, unset, focused].map((context) =>
    replay(holdAndDrag, context).map(({ handling, effects }) => [handling, effects]),
  );
  expect.soft(disabledAndFocusedDrags).toEqual([nativeDrag, nativeDrag, nativeDrag]);

  const tap = replay(
    [
      { type: "down", at: 0 },
      { type: "up", at: 40 },
    ],
    unset,
  );
  expect(tap.map(({ handling, effects }) => [handling, effects])).toEqual([
    ["native", []],
    ["native", []],
  ]);
});
