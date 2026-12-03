import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import type { Utc } from "effect/DateTime";

export interface PanelPlacement {
  readonly bar: boolean;
  readonly inbox: boolean;
  readonly order: number;
}

export interface EstimateData {
  readonly startedAt: Utc;
  readonly p50At: Utc;
  readonly p80At: Utc;
  readonly nowPhase?: string;
  readonly behindS?: number;
}

export interface WaitingData {
  readonly label: string;
  readonly startedAt: Utc;
  readonly expectEndAt?: Utc;
  readonly next?: string;
  readonly activeUntil?: Utc;
}

export interface ReviewData {
  readonly axes: readonly string[];
  readonly bar: readonly number[];
  readonly rounds: readonly { readonly name: string; readonly scores: readonly number[] }[];
  readonly open: number;
}

type PanelPayload =
  | { readonly kind: "estimate"; readonly data: EstimateData }
  | { readonly kind: "waiting"; readonly data: WaitingData }
  | { readonly kind: "review"; readonly data: ReviewData };

export interface ThreadPanelShell {
  readonly key: string;
  readonly kind: PanelPayload["kind"];
  readonly source: string;
  readonly short: string;
  readonly placement: PanelPlacement;
  readonly updatedAt: Utc;
  readonly idleSince?: Utc;
}

export type ThreadPanel = Omit<ThreadPanelShell, "kind" | "idleSince"> &
  PanelPayload & {
    readonly title: string;
    readonly detail?: string;
    readonly html?: { readonly path: string };
  };

export interface ThreadPanelTarget {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly key: string;
}

export interface ThreadPanelActions {
  readonly viewUrl: (target: ThreadPanelTarget) => Promise<string>;
  readonly remove: (target: ThreadPanelTarget) => Promise<void>;
}
