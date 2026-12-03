import {
  threadRuntimeIsActive,
  type ThreadStructureRuntime,
} from "@t3tools/client-runtime/state/models";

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
  written: readonly Panel[],
  content: { readonly openQuestionCount: number; readonly workQueueItemCount: number },
): readonly PanelEntry<Panel>[] {
  const entries: PanelEntry<Panel>[] = written.map((panel) => ({
    kind: "written",
    key: panel.key,
    bar: panel.placement.bar,
    order: panel.placement.order,
    panel,
  }));
  if (content.openQuestionCount > 0) {
    entries.push({ kind: "questions", key: "questions", bar: true, order: -1 });
  }
  if (content.workQueueItemCount > 0) {
    entries.push({ kind: "work-queue", key: "work-queue", bar: true, order: 20 });
  }
  return entries.sort(
    (left, right) =>
      left.order - right.order || (left.key < right.key ? -1 : Number(left.key > right.key)),
  );
}

export function threadPanelIsIdle(runtime: ThreadStructureRuntime | null | undefined): boolean {
  return !threadRuntimeIsActive(runtime);
}

export function threadPanelAge(
  timestampMs: number,
  nowMs: number,
):
  | { readonly unit: "just-now" }
  | { readonly unit: "minutes" | "hours" | "days"; readonly count: number } {
  const minutes = Math.floor((nowMs - timestampMs) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return { unit: "just-now" };
  if (minutes < 60) return { unit: "minutes", count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: "hours", count: hours };
  return { unit: "days", count: Math.floor(hours / 24) };
}

export function radarPoint(size: number, axes: number, index: number, score: number) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / axes;
  const center = size / 2;
  const radius = ((center - 2) * score) / 10;
  return [center + Math.cos(angle) * radius, center + Math.sin(angle) * radius] as const;
}

export function isPanelViewNavigation(signedUrl: string, destination: string): boolean {
  return signedUrl.split("#", 1)[0] === destination.split("#", 1)[0];
}

export const THREAD_STATUS_BAR_HEIGHT = 38;
