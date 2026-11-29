// @vitest-environment jsdom
import { RuntimeRequestId, type OrchestrationV2WorkQueue } from "@t3tools/contracts";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Pressable: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/AppSymbol", () => ({
  SymbolView: ({ name }: { name: string }) => <span data-symbol={name} />,
}));
vi.mock("../../components/ui/Button", () => ({ Button: () => null }));

import { ThreadWorkQueue } from "./ThreadQuestionAndWorkQueue";

it("removes the question marker and action from a queue row once its reference closes", () => {
  const requestId = RuntimeRequestId.make("ask-async:queue-question");
  const queue: OrchestrationV2WorkQueue = {
    version: 1,
    items: [{ id: "review", text: "Confirm scope", status: "waiting_on_owner", requestId }],
  };
  const host = document.createElement("div");
  const root = createRoot(host);
  const openQuestion = vi.fn();
  const render = (pending: boolean) =>
    act(() =>
      root.render(
        <ThreadWorkQueue
          queue={queue}
          canOpenQuestion={() => pending}
          onOpenQuestion={openQuestion}
        />,
      ),
    );
  try {
    render(true);
    act(() => host.querySelector("button")?.click());
    expect(openQuestion).toHaveBeenCalledWith(requestId);
    expect(host.querySelector('[data-symbol="questionmark.bubble"]')).not.toBeNull();

    render(false);
    expect(host.textContent).toContain("Confirm scope");
    expect(host.textContent).not.toContain("Waiting on you");
    expect(host.querySelector("button")).toBeNull();
    expect(host.querySelector('[data-symbol="questionmark.bubble"]')).toBeNull();
    expect(host.querySelector('[data-symbol="checkmark.circle.fill"]')).not.toBeNull();
  } finally {
    act(() => root.unmount());
  }
});
