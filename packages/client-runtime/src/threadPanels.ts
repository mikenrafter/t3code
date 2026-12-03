import type { ThreadStructureRuntime } from "./state/models.ts";

interface WrittenPanel {
  readonly key: string;
  readonly placement: { readonly order: number; readonly bar: boolean };
}

type PanelEntry<Panel> =
  | {
      readonly kind: "questions";
      readonly key: "questions";
      readonly bar: true;
      readonly order: -1;
    }
  | {
      readonly kind: "work-queue";
      readonly key: "work-queue";
      readonly bar: true;
      readonly order: 20;
    }
  | {
      readonly kind: "written";
      readonly key: string;
      readonly bar: boolean;
      readonly order: number;
      readonly panel: Panel;
    };

export function orderThreadPanels<Panel extends WrittenPanel>(
  _written: readonly Panel[],
  _content: { readonly openQuestionCount: number; readonly workQueueItemCount: number },
): readonly PanelEntry<Panel>[] {
  return [];
}

export function threadPanelIsIdle(
  _runtime: Pick<ThreadStructureRuntime, "status"> | null | undefined,
): boolean {
  return false;
}

export function threadPanelAge(
  _timestampMs: number,
  _nowMs: number,
):
  | { readonly unit: "just-now" }
  | { readonly unit: "minutes" | "hours" | "days"; readonly count: number } {
  return { unit: "just-now" };
}
