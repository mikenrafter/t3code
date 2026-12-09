import { describe, expect, it } from "vite-plus/test";

import { createFeedJumpTrace } from "./feedJumpTrace";

const setup = () => {
  const lines: Array<string> = [];
  let clock = 0;
  const trace = createFeedJumpTrace(
    (line) => lines.push(line),
    () => clock,
  );
  return {
    trace,
    lines,
    advance: (ms: number) => {
      clock += ms;
    },
  };
};

describe("createFeedJumpTrace", () => {
  it("reports a jump the reader did not make, with the rows that resized just before", () => {
    const { trace, lines, advance } = setup();
    trace.scrolled("thread", 1_000, () => ({}));
    trace.sizeChanged({ key: "question-1", type: "user-input", from: 400, to: 48 });
    advance(100);
    trace.scrolled("thread", 3_000, () => ({ isFollowingEnd: true }));

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!.replace("[feed-jump] ", ""))).toEqual({
      from: 1_000,
      to: 3_000,
      delta: 2_000,
      programmatic: null,
      resized: [{ key: "question-1", type: "user-input", from: 400, to: 48 }],
      isFollowingEnd: true,
    });
  });

  it("stays quiet while the reader drags or flings, and for small steps", () => {
    const { trace, lines } = setup();
    trace.scrolled("thread", 0, () => ({}));
    trace.dragStart();
    trace.scrolled("thread", 2_000, () => ({}));
    trace.dragEnd();
    trace.momentumStart();
    trace.scrolled("thread", 4_000, () => ({}));
    trace.momentumEnd();
    trace.scrolled("thread", 4_100, () => ({}));

    expect(lines).toEqual([]);
  });

  it("starts fresh on another thread instead of reporting the switch as a jump", () => {
    const { trace, lines } = setup();
    trace.scrolled("a", 5_000, () => ({}));
    trace.scrolled("b", 0, () => ({}));
    trace.scrolled("b", 100, () => ({}));

    expect(lines).toEqual([]);
  });

  it("builds the context only for a reported jump and names a recent programmatic scroll", () => {
    const { trace, lines, advance } = setup();
    let built = 0;
    const context = () => {
      built += 1;
      return {};
    };
    trace.scrolled("thread", 0, context);
    trace.scrolled("thread", 50, context);
    trace.programmatic("jump-to-message");
    trace.scrolled("thread", 900, context);
    trace.scrolled("thread", 0, context);
    advance(1_100);
    trace.scrolled("thread", 900, context);

    expect(built).toBe(2);
    expect(lines.map((line) => JSON.parse(line.replace("[feed-jump] ", "")).programmatic)).toEqual([
      "jump-to-message",
      null,
    ]);
  });
});
