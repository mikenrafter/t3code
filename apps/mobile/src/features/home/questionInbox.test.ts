import {
  EnvironmentId,
  RuntimeRequestId,
  ThreadId,
  type OrchestrationV2ProjectedTurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";

import { answerInboxQuestion, questionContextLine, sortInboxEntries } from "./questionInbox";

const entry = {
  environmentId: EnvironmentId.make("linked-environment"),
  threadId: ThreadId.make("delegated-child"),
  threadTitle: "Delegated child",
  requestId: RuntimeRequestId.make("platform-question"),
  questions: [{ id: "platform", header: "Platform", question: "Which platform?", options: [] }],
  kind: "async",
  createdAt: DateTime.makeUnsafe(0),
} as const;

it("orders blocking questions first and older questions earlier without Array#toSorted", () => {
  const async = { question: entry };
  const newer = {
    question: { ...entry, kind: "blocking", createdAt: DateTime.makeUnsafe(2) },
  } as const;
  const older = {
    question: { ...entry, kind: "blocking", createdAt: DateTime.makeUnsafe(1) },
  } as const;
  const entries = [async, newer, older] as const;
  const toSorted = Object.getOwnPropertyDescriptor(Array.prototype, "toSorted")!;
  let result;
  try {
    Reflect.deleteProperty(Array.prototype, "toSorted");
    result = sortInboxEntries(entries);
  } finally {
    Object.defineProperty(Array.prototype, "toSorted", toSorted);
  }
  expect(result).toEqual([older, newer, async]);
  expect(entries).toEqual([async, newer, older]);
});

describe("answerInboxQuestion", () => {
  // why: a question can belong to a child thread on a different server from the selected chat.
  // catches: dispatch through the currently selected thread or environment.
  it("routes the existing answer command through the entry's environment, thread, and request", async () => {
    const respondToUserInput = vi.fn(async () => "answered" as const);
    const refresh = vi.fn(async () => {});
    const result = await answerInboxQuestion(
      entry,
      { platform: "Android" },
      respondToUserInput,
      refresh,
    );

    expect(respondToUserInput.mock.calls).toEqual([
      [
        {
          environmentId: EnvironmentId.make("linked-environment"),
          input: {
            threadId: ThreadId.make("delegated-child"),
            requestId: RuntimeRequestId.make("platform-question"),
            answers: { platform: "Android" },
          },
        },
      ],
    ]);
    expect(result).toBe("answered");
  });

  // why: another device can resolve a request while this device still has its entry open.
  // catches: displaying a generic failure or leaving the stale list untouched.
  it("refreshes the affected environment and reports a stale answer", async () => {
    const respondToUserInput = vi.fn(async () => "already-answered" as const);
    const refresh = vi.fn(async () => {});
    const result = await answerInboxQuestion(
      entry,
      { platform: "Android" },
      respondToUserInput,
      refresh,
    );

    expect({ result, refreshed: refresh.mock.calls }).toEqual({
      result: "already-answered",
      refreshed: [[EnvironmentId.make("linked-environment")]],
    });
  });
});

describe("questionContextLine", () => {
  const row = (
    item:
      | { type: "assistant_message"; text: string }
      | { type: "user_input_request"; requestId: RuntimeRequestId },
    visibility: OrchestrationV2ProjectedTurnItem["visibility"] = "local",
  ): OrchestrationV2ProjectedTurnItem => ({ item, visibility }) as OrchestrationV2ProjectedTurnItem;

  // why: a later reply or inherited message must not be presented as the asking agent's context.
  it("uses the last nonempty line from the latest local assistant message before the request", () => {
    const items = [
      row({ type: "assistant_message", text: "Older note." }),
      row({ type: "assistant_message", text: "First line.\nThe survey is back.\n  " }),
      row({ type: "assistant_message", text: "Inherited context." }, "inherited"),
      row({ type: "user_input_request", requestId: entry.requestId }),
      row({ type: "assistant_message", text: "A reply after the question." }),
    ];

    expect(questionContextLine(items, entry.requestId)).toBe("The survey is back.");
    expect(questionContextLine(items, RuntimeRequestId.make("unloaded"))).toBeNull();
  });
});
