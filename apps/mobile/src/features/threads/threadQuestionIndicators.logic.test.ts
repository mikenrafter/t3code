import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import type { MobileInboxQuestion, QuestionUrgency } from "../home/questionInbox";
import {
  getAppBackBadge,
  getPendingQuestionPresentation,
  getQuestionBackBadge,
  markThreadQuestionsSeen,
} from "./threadQuestionIndicators";

const current = { environmentId: EnvironmentId.make("host-a"), threadId: ThreadId.make("current") };
const other = { ...current, threadId: ThreadId.make("background") };
const remote = { ...current, environmentId: EnvironmentId.make("host-b") };

function question(
  thread: typeof current,
  id: string,
  urgency: QuestionUrgency = "waiting",
  createdAt = 0,
): MobileInboxQuestion {
  return {
    ...thread,
    threadTitle: thread.threadId,
    requestId: RuntimeRequestId.make(id),
    questions: [{ id, header: id, question: id, options: [] }],
    kind: urgency === "blocking" ? "blocking" : "async",
    ...(urgency === "blocking" ? {} : { urgency }),
    createdAt: DateTime.makeUnsafe(createdAt),
  };
}

it("counts only unseen open requests outside the current thread and caps the label above nine", () => {
  // # catches: counting seen/current/closed requests, ignoring remote threads with the same thread ID, or capping at nine
  // # reaches: the same badge reads successive open snapshots at ten, nine, and zero unseen requests
  const stillOpen = [
    ...Array.from({ length: 7 }, (_, index) => question(other, `background-${index}`)),
    question(remote, "different-host"),
  ];
  const resolved = ["answered", "dismissed", "withdrawn", "superseded"].map((id) =>
    question(other, id),
  );
  const permanent = [question(current, "asking-here"), question(other, "seen")];
  const replacement = {
    ...question(other, "replacement"),
    replaces: [{ ...resolved[3]!, supersededBy: RuntimeRequestId.make("replacement") }],
  };
  const read = (openQuestions: readonly MobileInboxQuestion[]) =>
    getQuestionBackBadge({
      enabled: true,
      phone: true,
      currentThread: current,
      openQuestions,
      seen: { "host-a": ["seen"] },
    });

  expect([
    read([...permanent, ...stillOpen, ...resolved]),
    read([...permanent, ...stillOpen, ...resolved.slice(1)]),
    read([...permanent, ...stillOpen, ...resolved.slice(2)]),
    read([...permanent, ...stillOpen, resolved[2]!, replacement]),
    read([...permanent, ...stillOpen, replacement]),
    read(permanent),
  ]).toEqual([
    { count: 12, label: "9+" },
    { count: 11, label: "9+" },
    { count: 10, label: "9+" },
    { count: 10, label: "9+" },
    { count: 9, label: "9" },
    null,
  ]);
});

it("remembers the request IDs seen on entry when the same thread resyncs with a new question", () => {
  // # catches: marking all threads, comparing snapshot object identity, or remembering the thread instead of its requests
  // # reaches: entry marks one thread, then a fresh snapshot replaces objects and adds a second request in the opened thread
  const beforeOpening = [
    question(other, "old"),
    question(remote, "old"),
    question(remote, "independent"),
  ];
  const resync = beforeOpening.map((entry) => ({ ...entry }));
  const afterOpening = markThreadQuestionsSeen({}, other, beforeOpening);
  const read = (openQuestions: readonly MobileInboxQuestion[], seen: typeof afterOpening) =>
    getQuestionBackBadge({
      enabled: true,
      phone: true,
      currentThread: current,
      openQuestions,
      seen,
    });

  expect([
    read(beforeOpening, {}),
    read(resync, afterOpening),
    read([...resync, question(other, "new")], afterOpening),
  ]).toEqual([
    { count: 3, label: "3" },
    { count: 2, label: "2" },
    { count: 3, label: "3" },
  ]);
});

it("keeps the existing banner placement for callers outside the phone lab", () => {
  // # catches: showing phone-only indicators in split layout or with the lab disabled
  // # reaches: the same nonempty questions and unseen badge with phone and lab independently disabled
  const openElsewhere = question(other, "elsewhere");
  const questions = [{ question: question(current, "here"), side: "below" }] as const;
  const read = (enabled: boolean, phone: boolean) => [
    getQuestionBackBadge({
      enabled,
      phone,
      currentThread: current,
      openQuestions: [openElsewhere],
      seen: {},
    }),
    getPendingQuestionPresentation({
      enabled,
      phone,
      keyboardVisible: true,
      gestureActive: false,
      questions,
    }).kind,
  ];

  expect([read(false, true), read(true, false), read(true, true)]).toEqual([
    [null, "header"],
    [null, "header"],
    [{ count: 1, label: "1" }, "square"],
  ]);
});

it("chooses urgency before age and hides the phone banner during a composer gesture", () => {
  // # catches: using array order or oldest overall, swapping waiting/default priority, or showing the banner over a gesture
  // # reaches: each urgency leads in turn, then keyboard, gesture, and empty inputs change the presentation
  const oldDefault = {
    question: question(current, "default", "default", 1),
    side: "above",
  } as const;
  const waiting = { question: question(current, "waiting", "waiting", 2), side: "above" } as const;
  const newer = { question: question(current, "newer", "blocking", 4), side: "above" } as const;
  const older = { question: question(current, "older", "blocking", 3), side: "below" } as const;
  const all = [oldDefault, newer, waiting, older];
  const present = (questions: typeof all, keyboardVisible = false, gestureActive = false) =>
    getPendingQuestionPresentation({
      enabled: true,
      phone: true,
      questions,
      keyboardVisible,
      gestureActive,
    });

  expect([
    present(all),
    present([oldDefault, waiting]),
    present([oldDefault]),
    present(all, true),
    present(all, true, true),
    present(all, false, true),
    present([]),
  ]).toEqual([
    { kind: "card", lead: older },
    { kind: "card", lead: waiting },
    { kind: "card", lead: oldDefault },
    { kind: "square", lead: older },
    { kind: "none" },
    { kind: "none" },
    { kind: "none" },
  ]);
});

it("counts the opening thread's requests on a full-screen app, and an approval once", () => {
  // # catches: leaving out the thread that opened the app, counting seen requests, or counting an approval beside its listed question
  // # reaches: an app opened from the current thread while requests wait there and elsewhere
  const read = (originAwaiting: boolean, openQuestions: readonly MobileInboxQuestion[]) =>
    getAppBackBadge({
      origin: current,
      originAwaiting,
      openQuestions,
      seen: { "host-a": ["seen"] },
    });

  expect(read(false, [])).toBeNull();
  expect(read(true, [])).toEqual({ count: 1, label: "1" });
  expect(read(true, [question(current, "asking-here"), question(other, "background")])).toEqual({
    count: 2,
    label: "2",
  });
  expect(read(false, [question(other, "seen")])).toBeNull();
});
