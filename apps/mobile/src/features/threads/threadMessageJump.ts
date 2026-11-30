import type { MessageId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts";
import type { ThreadFeedRow } from "./pending-thread-feed";

export type ThreadQuestionTarget =
  | { readonly kind: "question"; readonly requestId: RuntimeRequestId; readonly turnItemId?: TurnItemId }
  | { readonly kind: "secret"; readonly turnItemId: TurnItemId };

export type ThreadJumpTarget =
  | { readonly kind: "message"; readonly messageId: MessageId }
  | ThreadQuestionTarget;

const PENDING_MESSAGE_JUMP_MS = 30_000;
let pending: {
  readonly threadKey: string;
  readonly target: ThreadJumpTarget;
  readonly at: number;
} | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function requestThreadJump(threadKey: string, target: ThreadJumpTarget): void {
  pending = { threadKey, target, at: Date.now() };
  notify();
}

export function requestThreadMessageJump(threadKey: string, messageId: MessageId): void {
  requestThreadJump(threadKey, { kind: "message", messageId });
}

export function requestThreadQuestionJump(threadKey: string, target: ThreadQuestionTarget): void {
  requestThreadJump(threadKey, target);
}

export function pendingThreadJump(threadKey: string): ThreadJumpTarget | null {
  if (pending?.threadKey !== threadKey) return null;
  if (pending.target.kind === "message" && Date.now() - pending.at >= PENDING_MESSAGE_JUMP_MS) {
    return null;
  }
  return pending.target;
}

export function pendingThreadMessageJump(threadKey: string): MessageId | null {
  const target = pendingThreadJump(threadKey);
  return target?.kind === "message" ? target.messageId : null;
}

export function finishThreadJump(threadKey: string, target: ThreadJumpTarget): void {
  if (pending?.threadKey !== threadKey || pending.target !== target) return;
  pending = null;
  notify();
}

export function threadQuestionMatches(entry: ThreadFeedRow, target: ThreadQuestionTarget): boolean {
  return (
    entry.type === "activity-group" &&
    entry.activities.some(({ projectedItem: { item, visibility } }) =>
      visibility === "local" && (target.kind === "secret"
        ? item.type === "secret_request" && item.id === target.turnItemId
        : item.type === "user_input_request" &&
          item.requestId === target.requestId &&
          (target.turnItemId === undefined || item.id === target.turnItemId)),
    )
  );
}

export function subscribeThreadMessageJump(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
