import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { ThreadId } from "./baseSchemas.ts";

export const THREAD_PANEL_LIMIT = 8;
export const THREAD_PANEL_MAX_BODY_BYTES = 2048;

export const ThreadPanelKey = Schema.String.check(
  Schema.isPattern(/^[a-z0-9-]{1,32}(?![\s\S])/),
  Schema.makeFilter((key) => key !== "questions" && key !== "work-queue"),
);
export const ThreadPanelKind = Schema.Literals(["estimate", "waiting", "review"]);
export type ThreadPanelKind = typeof ThreadPanelKind.Type;

const text = (limit: number) =>
  Schema.String.check(Schema.makeFilter((value) => value.length <= limit));
const count = (min: number, max: number) =>
  Schema.Int.check(Schema.isBetween({ minimum: min, maximum: max }));
const score = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10 }));
const timestamp = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z(?![\s\S])/),
).pipe(Schema.decodeTo(Schema.DateTimeUtcFromString));

export const EstimateData = Schema.Struct({
  startedAt: timestamp,
  p50At: timestamp,
  p80At: timestamp,
  nowPhase: Schema.optionalKey(text(40)),
  behindS: Schema.optionalKey(Schema.Int),
}).check(
  Schema.makeFilter(
    ({ startedAt, p50At, p80At }) =>
      DateTime.Order(startedAt, p50At) <= 0 && DateTime.Order(p50At, p80At) <= 0,
  ),
);
export type EstimateData = typeof EstimateData.Type;

export const WaitingData = Schema.Struct({
  label: text(40),
  startedAt: timestamp,
  expectEndAt: Schema.optionalKey(timestamp),
  next: Schema.optionalKey(text(40)),
  activeUntil: Schema.optionalKey(timestamp),
});
export type WaitingData = typeof WaitingData.Type;

export const ReviewData = Schema.Struct({
  axes: Schema.Array(text(16)).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
  bar: Schema.Array(score).check(Schema.isMaxLength(8)),
  rounds: Schema.Array(
    Schema.Struct({ name: text(8), scores: Schema.Array(score).check(Schema.isMaxLength(8)) }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  open: count(0, 999),
}).check(
  Schema.makeFilter(
    ({ axes, bar, rounds }) =>
      bar.length === axes.length && rounds.every(({ scores }) => scores.length === axes.length),
  ),
);
export type ReviewData = typeof ReviewData.Type;

const placement = Schema.Struct({
  bar: Schema.Boolean,
  inbox: Schema.Boolean,
  order: count(0, 99),
});
const summaryFields = {
  source: text(32),
  short: text(40),
  placement,
};
const bodyFields = {
  ...summaryFields,
  title: text(40),
  detail: Schema.optionalKey(text(120)),
  html: Schema.optionalKey(Schema.Struct({ path: Schema.String })),
};
const estimate = Schema.Struct({
  ...bodyFields,
  kind: Schema.Literal("estimate"),
  data: EstimateData,
});
const waiting = Schema.Struct({
  ...bodyFields,
  kind: Schema.Literal("waiting"),
  data: WaitingData,
});
const review = Schema.Struct({ ...bodyFields, kind: Schema.Literal("review"), data: ReviewData });
export const ThreadPanelWrite = Schema.Union([estimate, waiting, review]);
export type ThreadPanelWrite = typeof ThreadPanelWrite.Type;

const storedFields = { key: ThreadPanelKey, updatedAt: timestamp };
export const ThreadPanelJson = Schema.Union([
  Schema.Struct({ ...estimate.fields, ...storedFields }),
  Schema.Struct({ ...waiting.fields, ...storedFields }),
  Schema.Struct({ ...review.fields, ...storedFields }),
]);
export const ThreadPanel = Schema.toType(ThreadPanelJson);
export type ThreadPanel = typeof ThreadPanel.Type;

const ThreadPanelShellJson = Schema.Struct({
  ...summaryFields,
  ...storedFields,
  kind: ThreadPanelKind,
  idleSince: Schema.optionalKey(timestamp),
});
export type ThreadPanelShell = typeof ThreadPanelShellJson.Type;

const lenientPanels = <Panel extends Schema.Top>(panel: Panel) =>
  Schema.Array(
    Schema.NullOr(panel).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
  ).pipe(
    Schema.decodeTo(
      Schema.Array(Schema.toType(panel)),
      SchemaTransformation.transform<
        ReadonlyArray<Panel["Type"]>,
        ReadonlyArray<Panel["Type"] | null>
      >({
        decode: (panels) => panels.filter((entry) => entry !== null),
        encode: (panels) => panels,
      }),
    ),
    Schema.catchDecoding(() => Effect.succeedSome([])),
  );

export const ThreadPanels = lenientPanels(ThreadPanel);
export const ThreadPanelsJson = lenientPanels(ThreadPanelJson);
export const ThreadPanelShells = lenientPanels(Schema.toType(ThreadPanelShellJson));
export const ThreadPanelShellsJson = lenientPanels(ThreadPanelShellJson);

export const ThreadPanelTarget = Schema.Struct({ threadId: ThreadId, key: ThreadPanelKey });
export type ThreadPanelTarget = typeof ThreadPanelTarget.Type;
export const ThreadPanelViewUrl = Schema.Struct({
  relativeUrl: Schema.String,
  expiresAt: Schema.Number,
});
export type ThreadPanelViewUrl = typeof ThreadPanelViewUrl.Type;

export const ThreadPanelErrorCode = Schema.Literals([
  "panel.unauthorized",
  "panel.forbidden-thread",
  "panel.key-invalid",
  "panel.too-large",
  "panel.invalid",
  "panel.html-path",
  "panel.limit",
  "panel.thread-not-found",
  "panel.rate",
  "panel.view-not-found",
  "panel.internal",
]);
export type ThreadPanelErrorCode = typeof ThreadPanelErrorCode.Type;

export class ThreadPanelError extends Schema.TaggedError<ThreadPanelError>()("ThreadPanelError", {
  code: ThreadPanelErrorCode,
}) {}

/** A waiting panel in vigil's idle form (spec A16) returns when it went idle. */
export function waitingPanelIdleSince(panel: ThreadPanel): ThreadPanel["updatedAt"] | undefined {
  return panel.kind === "waiting" &&
    panel.data.label === "Idle" &&
    panel.data.expectEndAt === undefined
    ? panel.data.startedAt
    : undefined;
}
