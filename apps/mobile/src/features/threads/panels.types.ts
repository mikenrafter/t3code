import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

export interface ThreadPanelTarget {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly key: string;
}

export interface ThreadPanelActions {
  readonly viewUrl: (target: ThreadPanelTarget) => Promise<string>;
  readonly remove: (target: ThreadPanelTarget) => Promise<void>;
}
