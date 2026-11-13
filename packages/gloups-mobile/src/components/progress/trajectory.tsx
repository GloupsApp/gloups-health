import type { Progress } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { memo, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import type { GestureResponderEvent } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  Polygon,
  Polyline,
  Rect,
  Text as SvgText,
} from "react-native-svg";

import {
  formatDay,
  formatKg,
  formatShortDay,
  formatTargetKg,
} from "@/lib/progress-format";
import { useTheme } from "@/theme/use-theme";

import { Segmented } from "./segmented";

const CHART_HEIGHT = 200;
const COMPACT_HEIGHT = 128;
const DAY_MS = 86_400_000;

/** The short views on offer; only those shorter than the road so far are shown, and only the longest few. */
const PERIODS = [
  { days: 14, id: "twoWeeks" },
  { days: 30, id: "month" },
  { days: 91, id: "threeMonths" },
  { days: 182, id: "sixMonths" },
  { days: 365, id: "year" },
] as const;

/** Three short views and the whole road keep the row on one line on the narrowest phone. */
const MAX_SHORT_PERIODS = 3;
const WHOLE = { days: null, id: "whole" } as const;

/** A road younger than this is shown whole by default; an older one, its last three months. */
const DEFAULT_DAYS = 91;
const SCRUBBED_KEY = "gloups.progress.scrubbed";

const time = (iso: string) => Date.parse(`${iso}T12:00:00.000Z`);

/**
 * The weight curve and the dashed road to the target. Compact, it is a glance without axes that opens
 * the Poids view; in full, the periods, the dates and the finger running along every reading.
 * One reading draws no curve: nothing is rendered under two.
 */
export const Trajectory = memo(
  ({
    progress,
    compact = false,
  }: {
    progress: Progress;
    compact?: boolean;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const { target, projection } = progress;
    const height = compact ? COMPACT_HEIGHT : CHART_HEIGHT;
    const [width, setWidth] = useState(0);
    const [active, setActive] = useState<number | null>(null);
    // A day on the dashed road ahead, when the finger runs past the last reading.
    const [ahead, setAhead] = useState<number | null>(null);

    // Hidden until storage says the finger has never run along the curve.
    const [scrubbed, setScrubbed] = useState(true);
    useEffect(() => {
      if (compact) return;
      AsyncStorage.getItem(SCRUBBED_KEY)
        .then((value) => setScrubbed(value !== null))
        .catch(() => undefined);
    }, [compact]);

    // The road starts at the install: what Health knew before is not drawn.
    const road = useMemo(
      () =>
        progress.weights.filter((point) => point.date >= progress.startedOn),
      [progress.weights, progress.startedOn]
    );
    const periods = useMemo(() => {
      const span =
        road.length === 0
          ? 0
          : (time(road[road.length - 1].date) - time(progress.startedOn)) /
            DAY_MS;
      return [
        ...PERIODS.filter((option) => option.days < span).slice(
          -MAX_SHORT_PERIODS
        ),
        WHOLE,
      ];
    }, [road, progress.startedOn]);
    const [period, setPeriod] = useState<number | null>(() =>
      periods.some((option) => option.days === DEFAULT_DAYS)
        ? DEFAULT_DAYS
        : null
    );
    const picked: (typeof periods)[number] =
      periods.find((option) => option.days === period) ?? WHOLE;

    const chart = useMemo(() => {
      if (width === 0 || road.length < 2) return null;
      const last = road[road.length - 1];
      const cutoff =
        picked.days === null
          ? -Infinity
          : time(last.date) - picked.days * DAY_MS;
      const shown = road.filter((point) => time(point.date) >= cutoff);
      const from = time(shown[0].date);
      const lastAt = time(last.date);
      // The future gets at most as much room as the past, so the history never shrinks to a stub.
      const history = Math.max(lastAt - from, 14 * DAY_MS);
      const arrival =
        projection === null
          ? null
          : time(projection.latest ?? projection.onDate);
      const to =
        arrival === null ? lastAt : Math.min(arrival, lastAt + history);

      const values = shown.flatMap((point) => [point.kg, point.smoothedKg]);
      if (projection !== null && target !== null) values.push(target.kg);
      const low = Math.min(...values) - 0.3;
      const high = Math.max(...values) + 0.3;

      const x = (at: number) =>
        to === from ? width / 2 : ((at - from) / (to - from)) * width;
      const y = (kg: number) =>
        8 + (1 - (kg - low) / (high - low)) * (height - 16);
      // The dashed road runs from the last trend point to the target on the projected day.
      const onAt = projection === null ? 0 : time(projection.onDate);
      const roadAhead =
        projection === null || target === null || Math.min(onAt, to) <= lastAt
          ? null
          : { until: Math.min(onAt, to), onAt };
      return { shown, x, y, lastAt, last, from, to, roadAhead };
    }, [width, road, picked, projection, target, height]);

    if (road.length < 2) return null;

    const predicted = (at: number) =>
      chart === null || chart.roadAhead === null || target === null
        ? 0
        : chart.last.smoothedKg +
          ((target.kg - chart.last.smoothedKg) * (at - chart.lastAt)) /
            (chart.roadAhead.onAt - chart.lastAt);

    const scrub = (event: GestureResponderEvent) => {
      if (chart === null) return;
      if (!scrubbed) {
        setScrubbed(true);
        AsyncStorage.setItem(SCRUBBED_KEY, "1").catch(() => undefined);
      }
      const touched = event.nativeEvent.locationX;
      if (chart.roadAhead !== null && touched > chart.x(chart.lastAt) + 4) {
        const at = chart.from + (touched / width) * (chart.to - chart.from);
        const day =
          chart.lastAt +
          Math.max(1, Math.round((at - chart.lastAt) / DAY_MS)) * DAY_MS;
        setAhead(Math.min(day, chart.roadAhead.until));
        setActive(null);
        return;
      }
      setAhead(null);
      let nearest = 0;
      for (const [index, point] of chart.shown.entries()) {
        if (
          Math.abs(chart.x(time(point.date)) - touched) <
          Math.abs(chart.x(time(chart.shown[nearest].date)) - touched)
        ) {
          nearest = index;
        }
      }
      setActive(nearest);
    };

    const touched =
      chart !== null && active !== null ? (chart.shown[active] ?? null) : null;
    const aheadDate =
      ahead === null ? null : new Date(ahead).toISOString().slice(0, 10);
    // VoiceOver steps through the readings the finger would scrub, from the latest, then a week at a time down the road ahead.
    const step = (by: number) => {
      if (chart === null) return;
      const lastIndex = chart.shown.length - 1;
      if (ahead !== null) {
        const next = ahead + by * 7 * DAY_MS;
        if (next <= chart.lastAt) {
          setAhead(null);
          setActive(lastIndex);
        } else if (chart.roadAhead !== null)
          setAhead(Math.min(next, chart.roadAhead.until));
        return;
      }
      const index = (active ?? lastIndex) + by;
      if (index > lastIndex && chart.roadAhead !== null) {
        setActive(null);
        setAhead(Math.min(chart.lastAt + 7 * DAY_MS, chart.roadAhead.until));
        return;
      }
      setActive(Math.min(lastIndex, Math.max(0, index)));
    };
    const summary =
      chart === null
        ? t("home.progress.trajectory.curve")
        : t("home.progress.trajectory.summary", {
            spoken: t(`home.progress.trajectory.periods.${picked.id}.spoken`),
            kg: formatKg(chart.last.smoothedKg),
            delta: formatKg(
              chart.last.smoothedKg - chart.shown[0].smoothedKg,
              true
            ),
            date: formatDay(chart.shown[0].date),
          });

    const tint = theme.color.accent;
    const lastX = chart === null ? 0 : chart.x(chart.lastAt);
    // At rest, the line reads the last reading; under the finger, the one touched.
    const reading = touched ?? chart?.last ?? null;

    const plot = chart !== null && (
      <Svg width={width} height={height}>
        <Defs>
          <ClipPath id="plot">
            <Rect x={0} y={0} width={width} height={height} />
          </ClipPath>
        </Defs>
        <G clipPath="url(#plot)">
          {target !== null && projection !== null && (
            <>
              <Line
                x1={0}
                x2={width}
                y1={chart.y(target.kg)}
                y2={chart.y(target.kg)}
                stroke={theme.color.inkSecondary}
                strokeOpacity={0.5}
                strokeWidth={1}
                strokeDasharray="2 4"
              />
              <SvgText
                x={0}
                y={Math.max(11, chart.y(target.kg) - 5)}
                fill={theme.color.inkSecondary}
                fontSize={11}
                fontWeight="600"
              >
                {`${formatTargetKg(target.kg)}\u00a0kg`}
              </SvgText>
              {/* How uncertain the arrival is: the fan between the earliest and the latest day. */}
              <Polygon
                points={[
                  `${lastX},${chart.y(chart.last.smoothedKg)}`,
                  `${chart.x(time(projection.earliest))},${chart.y(target.kg)}`,
                  `${projection.latest === null ? width * 2 : chart.x(time(projection.latest))},${chart.y(target.kg)}`,
                ].join(" ")}
                fill={tint}
                fillOpacity={0.12}
              />
              <Line
                x1={lastX}
                y1={chart.y(chart.last.smoothedKg)}
                x2={chart.x(time(projection.onDate))}
                y2={chart.y(target.kg)}
                stroke={tint}
                strokeWidth={2}
                strokeDasharray="4 5"
                strokeLinecap="round"
              />
              <Circle
                cx={chart.x(time(projection.onDate))}
                cy={chart.y(target.kg)}
                r={3.5}
                fill={theme.color.card}
                stroke={tint}
                strokeWidth={2}
              />
            </>
          )}
          {chart.shown.map((point) => (
            <Circle
              key={point.date}
              cx={chart.x(time(point.date))}
              cy={chart.y(point.kg)}
              r={2.2}
              fill={tint}
              fillOpacity={0.4}
            />
          ))}
          <Polyline
            points={chart.shown
              .map(
                (point) =>
                  `${chart.x(time(point.date))},${chart.y(point.smoothedKg)}`
              )
              .join(" ")}
            fill="none"
            stroke={tint}
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {touched === null && ahead === null && (
            <Circle
              cx={lastX}
              cy={chart.y(chart.last.smoothedKg)}
              r={5}
              fill={tint}
              stroke={theme.color.card}
              strokeWidth={2.5}
            />
          )}
          {ahead !== null && (
            <>
              <Line
                x1={chart.x(ahead)}
                x2={chart.x(ahead)}
                y1={0}
                y2={height}
                stroke={theme.color.inkTertiary}
                strokeWidth={1}
              />
              <Circle
                cx={chart.x(ahead)}
                cy={chart.y(predicted(ahead))}
                r={4}
                fill={theme.color.card}
                stroke={tint}
                strokeWidth={2}
              />
            </>
          )}
          {touched !== null && (
            <>
              <Line
                x1={chart.x(time(touched.date))}
                x2={chart.x(time(touched.date))}
                y1={0}
                y2={height}
                stroke={theme.color.inkTertiary}
                strokeWidth={1}
              />
              <Circle
                cx={chart.x(time(touched.date))}
                cy={chart.y(touched.smoothedKg)}
                r={4}
                fill={tint}
              />
            </>
          )}
        </G>
      </Svg>
    );

    if (compact) {
      return (
        <Pressable
          onPress={() => router.push("/weight")}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          accessibilityRole="button"
          accessibilityLabel={summary}
          accessibilityHint={t("home.progress.trajectory.hint")}
          style={({ pressed }) => ({
            marginTop: 12,
            height,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          {plot}
        </Pressable>
      );
    }

    return (
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          borderCurve: "continuous",
          padding: 16,
          paddingTop: 12,
        }}
      >
        {periods.length > 1 && (
          <View style={{ marginBottom: 12 }}>
            <Segmented
              options={periods.map((option) => ({
                key: option.days,
                label: t(`home.progress.trajectory.periods.${option.id}.label`),
                accessibilityLabel:
                  option.days === null
                    ? t("home.progress.trajectory.curveWhole")
                    : t("home.progress.trajectory.curveOver", {
                        spoken: t(
                          `home.progress.trajectory.periods.${option.id}.spoken`
                        ),
                      }),
              }))}
              value={picked.days}
              onChange={(days) => {
                setPeriod(days);
                setActive(null);
                setAhead(null);
              }}
            />
          </View>
        )}
        <Text
          style={[
            theme.text.meta,
            { minHeight: 18, color: theme.color.inkSecondary },
          ]}
        >
          {aheadDate !== null && ahead !== null
            ? t("home.progress.trajectory.aheadReadout", {
                date: formatShortDay(aheadDate),
                kg: formatKg(predicted(ahead)),
              })
            : reading === null
              ? ""
              : t("home.progress.trajectory.readout", {
                  date: formatShortDay(reading.date),
                  kg: formatKg(reading.kg),
                  average: formatKg(reading.smoothedKg),
                })}
        </Text>
        <View
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          // The finger stays on the curve until it lifts, even when it drifts up or down.
          onResponderTerminationRequest={() => false}
          onResponderGrant={scrub}
          onResponderMove={scrub}
          onResponderRelease={() => {
            setActive(null);
            setAhead(null);
          }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={summary}
          accessibilityValue={{
            text:
              aheadDate !== null && ahead !== null
                ? t("home.progress.trajectory.aheadValue", {
                    date: formatDay(aheadDate),
                    kg: formatKg(predicted(ahead)),
                  })
                : touched === null
                  ? undefined
                  : t("home.progress.trajectory.value", {
                      date: formatDay(touched.date),
                      kg: formatKg(touched.kg),
                      average: formatKg(touched.smoothedKg),
                    }),
          }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) =>
            step(event.nativeEvent.actionName === "increment" ? 1 : -1)
          }
          style={{ marginTop: 6, height }}
        >
          {plot}
        </View>
        {chart !== null && (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ height: 16, marginTop: 4 }}
          >
            <Text
              style={[
                theme.text.caption,
                {
                  position: "absolute",
                  left: 0,
                  fontSize: 11,
                  lineHeight: 16,
                  color: theme.color.inkSecondary,
                },
              ]}
            >
              {formatShortDay(chart.shown[0].date)}
            </Text>
            {chart.roadAhead !== null && lastX > 60 && lastX < width - 60 && (
              <Text
                style={[
                  theme.text.caption,
                  {
                    position: "absolute",
                    left: lastX - 40,
                    width: 80,
                    textAlign: "center",
                    fontSize: 11,
                    lineHeight: 16,
                    color: theme.color.inkSecondary,
                  },
                ]}
              >
                {formatShortDay(chart.last.date)}
              </Text>
            )}
            {chart.to > chart.from && (
              <Text
                style={[
                  theme.text.caption,
                  {
                    position: "absolute",
                    right: 0,
                    fontSize: 11,
                    lineHeight: 16,
                    color: theme.color.inkSecondary,
                  },
                ]}
              >
                {formatShortDay(new Date(chart.to).toISOString().slice(0, 10))}
              </Text>
            )}
          </View>
        )}
        {!scrubbed && (
          <Text
            style={[
              theme.text.caption,
              { marginTop: 6, color: theme.color.inkSecondary },
            ]}
          >
            {t("home.progress.trajectory.scrubHint")}
          </Text>
        )}
      </View>
    );
  }
);
