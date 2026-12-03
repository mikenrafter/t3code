/* oxlint-disable react/no-array-index-key -- Chart marks follow their position in the axis, round or marker series. */
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import Svg, { Circle, Line, Polygon, Rect } from "react-native-svg";

import { AppText as Text } from "../../components/ui/AppText";
import { radarPoint } from "./panels.logic";
import type { EstimateData, ReviewData, WaitingData } from "@t3tools/contracts";

export const panelColors = {
  questions: "#ff8a65",
  estimate: "#f5b400",
  "work-queue": "#4fd1a5",
  waiting: "#6ea8ff",
  review: "#c084fc",
} as const;

const roundColors = ["#f59e0b", "#6ea8ff", "#c084fc", "#4fd1a5", "#ff8a65", "#f472b6"];
const track = "#26262a";
const nowColor = "#4ade80";

function roundColor(index: number) {
  return roundColors[index % roundColors.length]!;
}

export function formatPanelTime(value: DateTime.Utc) {
  return DateTime.toDateUtc(value).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

// Hour and minute without the AM/PM marker, so axis labels stay short.
export function formatPanelTick(value: DateTime.Utc) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
    .formatToParts(DateTime.toDateUtc(value))
    .filter((part) => part.type !== "dayPeriod")
    .map((part) => part.value)
    .join("")
    .trim();
}

function TickLabel(props: {
  readonly position: number;
  readonly color?: string;
  readonly children: string;
}) {
  return (
    <View
      pointerEvents="none"
      className="absolute items-center"
      style={{ left: `${props.position}%`, width: 80, marginLeft: -40 }}
    >
      <Text
        className={props.color ? "text-xs" : "text-xs text-foreground-muted"}
        style={props.color ? { color: props.color } : undefined}
      >
        {props.children}
      </Text>
    </View>
  );
}

export function PanelRadar(props: { readonly data: ReviewData; readonly mini?: boolean }) {
  const { axes, bar, rounds } = props.data;
  const latest = rounds.at(-1);
  if (!latest || axes.length === 0) return null;
  const size = props.mini ? 20 : 96;
  const points = (scores: readonly number[]) =>
    scores.map((score, index) => radarPoint(size, axes.length, index, score).join(",")).join(" ");
  if (props.mini) {
    return (
      <Svg width={size} height={size}>
        <Polygon points={points(bar)} fill="#ececec" fillOpacity={0.18} />
        <Polygon
          points={points(latest.scores)}
          fill="none"
          stroke={panelColors.review}
          strokeWidth={1.4}
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} testID="thread-panel-radar">
      {[2, 4, 6, 8, 10].map((score) => (
        <Polygon
          key={score}
          points={points(axes.map(() => score))}
          fill="none"
          stroke={score === 10 ? "#2f2f33" : "#232326"}
        />
      ))}
      {axes.map((_, index) => {
        const [x, y] = radarPoint(size, axes.length, index, 10);
        return <Line key={index} x1={size / 2} y1={size / 2} x2={x} y2={y} stroke="#2f2f33" />;
      })}
      {rounds.map((round, index) => (
        <Polygon
          key={index}
          points={points(round.scores)}
          fill={roundColor(index)}
          fillOpacity={round === latest ? 0.2 : 0.04}
        />
      ))}
      {rounds.map((round, index) => (
        <Polygon
          key={index}
          points={points(round.scores)}
          fill="none"
          stroke={roundColor(index)}
          strokeWidth={round === latest ? 2 : 1.2}
          strokeOpacity={round === latest ? 1 : 0.55}
        />
      ))}
      <Polygon
        points={points(bar)}
        fill="none"
        stroke="#e4e4e7"
        strokeWidth={1.4}
        strokeDasharray="5 4"
      />
      {latest.scores.map((score, index) => {
        const [cx, cy] = radarPoint(size, axes.length, index, score);
        return (
          <Circle
            key={index}
            cx={cx}
            cy={cy}
            r={2.5}
            fill={score < bar[index]! ? panelColors.estimate : roundColor(rounds.length - 1)}
          />
        );
      })}
    </Svg>
  );
}

export function PanelRadarLegend({ data }: { readonly data: ReviewData }) {
  const gt = useGT();
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      {data.rounds.map((round, index) => (
        <View key={index} className="flex-row items-center gap-1">
          <View
            style={{ width: 10, height: 3, borderRadius: 2, backgroundColor: roundColor(index) }}
          />
          <Text className="text-xs text-foreground-muted">{round.name}</Text>
        </View>
      ))}
      <View className="flex-row items-center gap-1">
        <Svg width={12} height={4}>
          <Line
            x1={0}
            y1={2}
            x2={12}
            y2={2}
            stroke="#d4d4d8"
            strokeWidth={1.4}
            strokeDasharray="5 4"
          />
        </Svg>
        <Text className="text-xs text-foreground-muted">
          {gt("bar", { $context: "review threshold" })}
        </Text>
      </View>
    </View>
  );
}

function elapsedPercent(start: number, end: number, now: number) {
  return end > start ? Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100)) : 100;
}

function ProgressTrack(props: {
  readonly color: string;
  readonly progress: number;
  readonly markers?: readonly { readonly position: number; readonly color: string }[];
}) {
  return (
    <Svg width="100%" height={14}>
      <Rect x={0} y={3} width="100%" height={8} rx={4} fill={track} />
      <Rect x={0} y={3} width={`${props.progress}%`} height={8} rx={4} fill={props.color} />
      {props.markers?.map(({ position, color }, index) => (
        <Line
          key={index}
          x1={`${position}%`}
          x2={`${position}%`}
          y1={0}
          y2={14}
          stroke={color}
          strokeWidth={2}
        />
      ))}
    </Svg>
  );
}

export function EstimateGraph({
  data,
  now,
}: {
  readonly data: EstimateData;
  readonly now: number;
}) {
  const gt = useGT();
  const start = DateTime.toEpochMillis(data.startedAt);
  const p50 = DateTime.toEpochMillis(data.p50At);
  const p80 = DateTime.toEpochMillis(data.p80At);
  const rangeEnd = Math.max(p80, now) + Math.max(60_000, (p80 - start) / 10);
  const percent = (value: number) => elapsedPercent(start, rangeEnd, value);
  return (
    <View className="gap-1">
      <ProgressTrack
        color={panelColors.estimate}
        progress={percent(now)}
        markers={[
          { position: percent(now), color: nowColor },
          { position: percent(p50), color: "#ececec" },
          { position: percent(p80), color: panelColors.estimate },
        ]}
      />
      <View style={{ height: 16 }}>
        <Text className="absolute left-0 text-xs text-foreground-muted">
          {formatPanelTick(data.startedAt)}
        </Text>
        <TickLabel position={percent(now)} color={nowColor}>
          {gt("now", { $context: "timeline marker" })}
        </TickLabel>
        <TickLabel position={percent(p50)}>{formatPanelTick(data.p50At)}</TickLabel>
        <Text className="absolute right-0 text-xs" style={{ color: panelColors.estimate }}>
          {formatPanelTick(data.p80At)}
        </Text>
      </View>
    </View>
  );
}

export function WaitingGraph({ data, now }: { readonly data: WaitingData; readonly now: number }) {
  const gt = useGT();
  if (!data.expectEndAt) return null;
  const start = DateTime.toEpochMillis(data.startedAt);
  const end = DateTime.toEpochMillis(data.expectEndAt);
  const elapsed = Math.floor(Math.max(0, now - start) / 60_000);
  const total = Math.ceil(Math.max(0, end - start) / 60_000);
  return (
    <View className="gap-1">
      <ProgressTrack color={panelColors.waiting} progress={elapsedPercent(start, end, now)} />
      <Text className="text-xs text-foreground-muted">
        {gt("{label} · {elapsed} of ~{total} min", { label: data.label, elapsed, total })}
        {data.next ? gt(" · {next} next", { next: data.next }) : null}
      </Text>
    </View>
  );
}
