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
  // catches: early arming, an inclusive 8 px cancellation, or focusing after scroll intent
  // reaches: updateComposerGesture with timestamps on both sides of hold and slop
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
    replayEffects([
      { type: "down", at: 0 },
      { type: "move", at: 120, translationX: 0, translationY: 9 },
      { type: "hold", at: 200 },
      { type: "up", at: 250 },
    ]),
  ]).toEqual([
    [[], ["focus"]],
    [[], [], [], ["medium"], ["focus"]],
    [[], [], [], []],
  ]);
});

it("locks to the first valid axis and ends the plain-drag window on tap or expiry", () => {
  // catches: reacting to a downward first drag, switching axes mid-scrub,
  // requiring a second hold in the window, or extending it across tap or expiry
  // reaches: updateComposerGesture through scrub, a fast switch, then timeout or focus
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
      ]).slice(scrub.length),
    )
    .toEqual([[], [], ["medium"], ["start-switch"], ["end-switch"]]);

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
  // catches: the lab intercepting the native composer by default, or arming over text selection
  // reaches: updateComposerGesture on the same hold and drag with the lab on and off
  const holdAndDrag = [
    { type: "down", at: 0 },
    { type: "hold", at: 200 },
    { type: "move", at: 210, translationX: -25, translationY: 0 },
    { type: "up", at: 260 },
  ] as const;
  const enabledDrag = replay(holdAndDrag);
  expect
    .soft(enabledDrag.map(({ effects }) => effects))
    .toEqual([[], ["medium"], ["start-switch"], ["end-switch"]]);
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
