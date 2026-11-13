import type { DaySummary, HungerLevel } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgGradient,
  Path,
  Stop,
} from "react-native-svg";
import type { CircleProps } from "react-native-svg";

import { AnimatedNumber } from "@/components/animated-number";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatGrams, formatKcal } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { todayKey } from "@/store/day";
import { figure, STAGGER_MS } from "@/theme/motion";
import { darkTheme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

const SIZE = 132;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** The movement ring sits inside the day's, as Activity nests its rings, its bolt on the top. */
const INNER_STROKE = 10;
const INNER_RADIUS = RADIUS - STROKE / 2 - 3 - INNER_STROKE / 2;
const INNER_CIRCUMFERENCE = 2 * Math.PI * INNER_RADIUS;
const BOLT_SIZE = 14;

/** Past the objective, a thin halo outside the day's ring grows with the overage. */
const HALO_STROKE = 4;
const HALO_RADIUS = RADIUS + STROKE / 2 + 3 + HALO_STROKE / 2;
const HALO_CIRCUMFERENCE = 2 * Math.PI * HALO_RADIUS;
const HALO_PAD = HALO_RADIUS + HALO_STROKE / 2 - SIZE / 2;

const BOLT = "M13 3 5 14h6l-1 7 8-11h-6z";

/** The card is warm and dark in either mode, so it carries its own colours; data colours come from the dark palette. */
const CARD_TOP = "#5A3A22";
const CARD_DEEP = "#2B211A";
const INK = "#F6EDE1";
const DIM = "rgba(246, 237, 225, 0.7)";
const LINE = "rgba(246, 237, 225, 0.14)";
const ARC_START = "#FFC266";
const ARC_END = "#EB7F3F";
const RED = "#FF7A6B";
const GREEN = darkTheme.color.positive;

/** The movement ring's second lap, a green apart from the first. */
const LAP = "#A6F0B8";

/** Alcohol has no data colour of its own: it sits outside the four macros. */
const WINE = "#D98BA8";

/** Past this, the movement shown is an old reading and says so. */
const STALE_MS = 60 * 60 * 1000;

/** The day the usual one was passed and celebrated, so it is celebrated once. */
const CELEBRATED_KEY = "gloups.ring.celebrated";

/** One tap each, and the strip is gone until tomorrow evening. */
const HUNGER: { level: HungerLevel; colour: string }[] = [
  { colour: GREEN, level: "ok" },
  { colour: ARC_END, level: "hungry" },
  { colour: RED, level: "veryHungry" },
];

/** The figure and its word live inside a ring that cannot grow with the text. */
const RING_TEXT_SCALE = 1.2;

function Term({
  label,
  value,
  colour,
  aside = "cal",
  asideColour,
  note,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  value: number;
  colour: string;
  aside?: string;
  asideColour?: string;
  /** A small line under the figure. */
  note?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();

  const content = (
    <>
      <Text numberOfLines={1} style={[theme.text.caption, { color: DIM }]}>
        {label}
      </Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        <AnimatedNumber
          value={value}
          format={formatKcal}
          style={[theme.text.figure, { color: colour }]}
        />
        <Text
          style={[theme.text.caption, { color: asideColour ?? DIM }]}
        >{`\u00A0${aside}`}</Text>
      </Text>
      {note !== undefined && (
        <Text numberOfLines={1} style={[theme.text.caption, { color: DIM }]}>
          {note}
        </Text>
      )}
    </>
  );

  return onPress === undefined ? (
    <View
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
    >
      {content}
    </View>
  ) : (
    <Tap
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      hitSlop={{ left: 8, right: 8 }}
    >
      {content}
    </Tap>
  );
}

function ago(at: Date, t: TFunction): string {
  const minutes = Math.round((Date.now() - at.getTime()) / 60_000);

  return minutes < 60
    ? t("home.ring.agoMinutes", { n: minutes })
    : t("home.ring.agoHours", { n: Math.round(minutes / 60) });
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** An arc that grows from nothing, then slides to each new length. */
function Arc({
  length,
  delay,
  circumference = CIRCUMFERENCE,
  ...circle
}: { length: number; delay: number; circumference?: number } & Omit<
  CircleProps,
  "strokeDasharray"
>) {
  const drawn = useSharedValue(0);

  useEffect(() => {
    drawn.value = withDelay(delay, withSpring(length, figure));
  }, [delay, drawn, length]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDasharray: [drawn.value, circumference - drawn.value],
  }));

  return <AnimatedCircle {...circle} animatedProps={animatedProps} />;
}

function Notch({ x, y }: { x: number; y: number }) {
  const opacity = useSharedValue(0);

  useEffect(() => {
    opacity.value = withDelay(
      900,
      withTiming(1, { duration: 200, reduceMotion: ReduceMotion.System })
    );
  }, [opacity]);

  const animatedProps = useAnimatedProps(() => ({ opacity: opacity.value }));

  return (
    <AnimatedCircle
      cx={x}
      cy={y}
      r={2.5}
      fill={CARD_DEEP}
      animatedProps={animatedProps}
    />
  );
}

/**
 * The day as one card, and one question: how much of the objective is left.
 * The tint is what was eaten, green is what the watch added past the usual day, and the arc takes
 * a notch per meal, which is how the ring says when the day was eaten and not
 * only how much.
 *
 * Where the objective comes from is a door at the bottom rather than an
 * equation spread over the thing people look at twenty times a day.
 */
export const CalorieRing = memo(
  ({
    summary,
    readAt = null,
    now,
    onMeals,
    onHunger,
  }: {
    summary: DaySummary;
    /** When Health was last read; an old reading dims the movement ring. */
    readAt?: Date | null;
    /** The screen's clock, which the stale mark is measured against. */
    now: Date;
    /** Brings the day's meals into view. */
    onMeals?: () => void;
    /** Given only where the question can be answered, which is today. */
    onHunger?: (level: HungerLevel) => void;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const [peek, setPeek] = useState(false);
    const [cheer, setCheer] = useState(false);
    const pulse = useSharedValue(0);

    // The usual day is already in the objective: only what the watch adds
    // beyond it is drawn on the day's ring, so green there always means "eat more".
    const bonus =
      summary.objectiveSource === "measured"
        ? Math.max(0, summary.movingKcal - summary.usualMovingKcal)
        : 0;
    const raised = bonus > 0;
    // The inner ring fills towards the usual day, then laps it in another green.
    const moved = summary.usualSource === "watch" || summary.activeDoneKcal > 0;
    const usual = Math.max(1, summary.usualMovingKcal);
    const movedRatio = Math.min(1, summary.activeDoneKcal / usual);
    const lapRatio = Math.min(
      1,
      Math.max(0, summary.activeDoneKcal - usual) / usual
    );
    const stale =
      moved && readAt !== null && now.getTime() - readAt.getTime() > STALE_MS;
    const over = summary.remainingKcal < 0;
    // Ta dépense as the activity page adds it up: the body, the usual movement, and what the watch added.
    const spentKcal = summary.restingKcal + summary.usualMovingKcal + bonus;
    const pastSpent = over && summary.consumedKcal > spentKcal;
    const figures = {
      eaten: formatKcal(summary.consumedKcal),
      budget: formatKcal(summary.budgetKcal),
      moved: formatKcal(summary.activeDoneKcal),
      usual: formatKcal(summary.usualMovingKcal),
      bonus: formatKcal(bonus),
      until: formatKcal(summary.untilRaiseKcal),
      past: formatKcal(summary.consumedKcal - spentKcal),
      before: formatKcal(spentKcal - summary.consumedKcal),
    };
    const door = over
      ? pastSpent
        ? t("home.ring.door.pastSpent", { kcal: figures.past })
        : t("home.ring.door.losing")
      : raised
        ? t("home.ring.door.active")
        : t("home.ring.door.where");
    const doorNote = pastSpent
      ? t("home.ring.door.oneDay")
      : t("home.ring.door.before", { kcal: figures.before });
    const peekText = !moved
      ? t("home.ring.peek.notMoved", figures)
      : raised
        ? t("home.ring.peek.raised", figures)
        : summary.untilRaiseKcal > 0
          ? t("home.ring.peek.untilRaise", figures)
          : t("home.ring.peek.usual", figures);
    const ringLabel = `${
      over
        ? t("home.ring.label.over", {
            eaten: figures.eaten,
            over: formatKcal(-summary.remainingKcal),
            balance: pastSpent
              ? t("home.ring.label.pastSpent", { kcal: figures.past })
              : t("home.ring.label.before", { kcal: figures.before }),
          })
        : t("home.ring.label.left", {
            left: formatKcal(summary.remainingKcal),
            budget: figures.budget,
          })
    }${moved ? `, ${t("home.ring.movedUsualLabel", figures)}` : ""}${
      moved && !raised && summary.untilRaiseKcal > 0
        ? t("home.ring.label.until", figures)
        : ""
    }`;

    // The moment movement starts paying is felt once a day: a tap in the hand,
    // the inner ring breathing twice, and what it earned said for two seconds.
    useEffect(() => {
      if (!raised) return;
      const pending: {
        cancelled: boolean;
        timer?: ReturnType<typeof setTimeout>;
      } = { cancelled: false };
      void (async () => {
        const today = todayKey();
        const seen = await AsyncStorage.getItem(CELEBRATED_KEY).catch(
          () => null
        );
        if (pending.cancelled || seen === today) return;
        await AsyncStorage.setItem(CELEBRATED_KEY, today).catch(
          () => undefined
        );
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => undefined);
        pulse.value = withRepeat(
          withSequence(
            withTiming(1, { duration: 380, reduceMotion: ReduceMotion.System }),
            withTiming(0, { duration: 520, reduceMotion: ReduceMotion.System })
          ),
          2
        );
        setCheer(true);
        pending.timer = setTimeout(() => setCheer(false), 2200);
      })();
      return () => {
        pending.cancelled = true;
        if (pending.timer !== undefined) clearTimeout(pending.timer);
      };
    }, [raised, pulse]);

    const pulseProps = useAnimatedProps(() => ({
      strokeOpacity: pulse.value * 0.4,
    }));
    // Sized to clear the inner ring, which leaves less room once movement is drawn.
    const centreKcal = over ? summary.consumedKcal : summary.remainingKcal;
    const long = formatKcal(centreKcal).length > 3;
    const figureSize = moved ? (long ? 22 : 28) : long ? 28 : 34;
    // The free disc inside the innermost ring, less 10 pt a side so no word touches a stroke.
    const centreWidth =
      2 *
      ((moved ? INNER_RADIUS - INNER_STROKE / 2 : RADIUS - STROKE / 2) - 10);
    const eaten = summary.meals.filter((meal) => meal.status === "analyzed");

    const consumedRatio =
      summary.budgetKcal > 0
        ? Math.min(1, summary.consumedKcal / summary.budgetKcal)
        : 0;
    // The halo closes exactly at l'équilibre; only a day past it can reach here with ta dépense at or under the objective.
    const haloRatio = pastSpent
      ? 1
      : -summary.remainingKcal / (spentKcal - summary.budgetKcal);
    const pastRatio =
      pastSpent && summary.budgetKcal > 0
        ? Math.min(1, (summary.consumedKcal - spentKcal) / summary.budgetKcal)
        : 0;
    const activityRatio =
      summary.budgetKcal > 0 ? Math.min(1, bonus / summary.budgetKcal) : 0;
    const consumedLength = CIRCUMFERENCE * consumedRatio;
    // What is planned rides just after what is eaten, thinner: it says where
    // the day lands if the evening goes as decided, and nothing more.
    const plannedRatio =
      summary.budgetKcal > 0
        ? Math.max(
            0,
            Math.min(
              1 - consumedRatio,
              summary.plannedKcal / summary.budgetKcal
            )
          )
        : 0;
    const plannedLength = CIRCUMFERENCE * plannedRatio;
    const activityLength = CIRCUMFERENCE * activityRatio;
    // The bonus closes the circle: that slice of the budget is the one the watch earned.
    const activityRotation = -90 + 360 * (1 - activityRatio);

    // One notch where each meal ended, the last one excepted: that is the tip of
    // the arc, and a notch there would read as a gap.
    const notches: { id: string; x: number; y: number }[] = [];
    let sofar = 0;
    for (const meal of eaten.slice(0, -1)) {
      sofar += meal.totalKcal;
      const ratio = summary.budgetKcal > 0 ? sofar / summary.budgetKcal : 0;
      if (ratio >= 1) break;
      const angle = ((-90 + 360 * ratio) * Math.PI) / 180;
      notches.push({
        id: meal.id,
        x: SIZE / 2 + RADIUS * Math.cos(angle),
        y: SIZE / 2 + RADIUS * Math.sin(angle),
      });
    }

    const rule = {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: LINE,
    };

    return (
      <LinearGradient
        colors={[CARD_TOP, CARD_DEEP, CARD_DEEP]}
        locations={[0, 0.6, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          marginHorizontal: theme.space.screen,
          // Opaque under the gradient so the shadow follows the card's shape without an offscreen pass.
          backgroundColor: CARD_DEEP,
          borderRadius: theme.radius.card,
          padding: theme.space.lg,
          // The last row is a 44 pt target whose own space below its words stands for the padding.
          paddingBottom: theme.space.xs,
          shadowColor: "#3C1E0A",
          shadowOpacity: 0.25,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 10 },
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
          <Tap
            onPress={() => router.push("/activity")}
            onLongPress={() => {
              void Haptics.selectionAsync().catch(() => undefined);
              setPeek(true);
            }}
            onPressOut={() => setPeek(false)}
            delayLongPress={300}
            accessibilityLabel={ringLabel}
            accessibilityHint={t("home.ring.hint")}
            style={{ width: SIZE, height: SIZE }}
          >
            {/* Wider than the ring by the halo, which spills over the margin without moving the layout. */}
            <Svg
              width={SIZE + 2 * HALO_PAD}
              height={SIZE + 2 * HALO_PAD}
              viewBox={`${-HALO_PAD} ${-HALO_PAD} ${SIZE + 2 * HALO_PAD} ${SIZE + 2 * HALO_PAD}`}
              style={{ margin: -HALO_PAD }}
            >
              <Defs>
                <SvgGradient id="dayArc" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor={ARC_START} />
                  <Stop offset="1" stopColor={ARC_END} />
                </SvgGradient>
              </Defs>
              <Circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke={LINE}
                strokeWidth={STROKE}
              />
              {raised && (
                <Arc
                  length={activityLength}
                  delay={STAGGER_MS}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={GREEN}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  originX={SIZE / 2}
                  originY={SIZE / 2}
                  rotation={activityRotation}
                />
              )}
              {consumedLength > 0 && (
                <Arc
                  length={consumedLength}
                  delay={0}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke="url(#dayArc)"
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  originX={SIZE / 2}
                  originY={SIZE / 2}
                  rotation={-90}
                />
              )}
              {/* Pale orange up to l'équilibre; past it the halo turns red and a lap grows over it. */}
              {over && (
                <Arc
                  length={HALO_CIRCUMFERENCE * haloRatio}
                  circumference={HALO_CIRCUMFERENCE}
                  delay={STAGGER_MS}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={HALO_RADIUS}
                  fill="none"
                  stroke={pastSpent ? RED : ARC_START}
                  strokeOpacity={pastSpent ? 0.4 : 0.6}
                  strokeWidth={HALO_STROKE}
                  strokeLinecap="round"
                  originX={SIZE / 2}
                  originY={SIZE / 2}
                  rotation={-90}
                />
              )}
              {pastRatio > 0 && (
                <Arc
                  length={HALO_CIRCUMFERENCE * pastRatio}
                  circumference={HALO_CIRCUMFERENCE}
                  delay={2 * STAGGER_MS}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={HALO_RADIUS}
                  fill="none"
                  stroke={RED}
                  strokeWidth={HALO_STROKE}
                  strokeLinecap="round"
                  originX={SIZE / 2}
                  originY={SIZE / 2}
                  rotation={-90}
                />
              )}
              {!over && plannedLength > 0 && (
                <Arc
                  length={plannedLength}
                  delay={2 * STAGGER_MS}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={ARC_START}
                  strokeOpacity={0.45}
                  strokeWidth={STROKE - 6}
                  strokeLinecap="round"
                  originX={SIZE / 2}
                  originY={SIZE / 2}
                  rotation={-90 + 360 * consumedRatio}
                />
              )}
              {notches.map((notch) => (
                <Notch key={notch.id} x={notch.x} y={notch.y} />
              ))}
              {moved && (
                <>
                  <AnimatedCircle
                    cx={SIZE / 2}
                    cy={SIZE / 2}
                    r={INNER_RADIUS}
                    fill="none"
                    stroke={GREEN}
                    strokeWidth={INNER_STROKE + 8}
                    strokeOpacity={0}
                    animatedProps={pulseProps}
                  />
                  <Circle
                    cx={SIZE / 2}
                    cy={SIZE / 2}
                    r={INNER_RADIUS}
                    fill="none"
                    stroke={GREEN}
                    strokeOpacity={0.18}
                    strokeWidth={INNER_STROKE}
                  />
                  {movedRatio > 0 && (
                    <Arc
                      length={INNER_CIRCUMFERENCE * movedRatio}
                      circumference={INNER_CIRCUMFERENCE}
                      delay={STAGGER_MS}
                      cx={SIZE / 2}
                      cy={SIZE / 2}
                      r={INNER_RADIUS}
                      fill="none"
                      stroke={GREEN}
                      strokeOpacity={stale ? 0.45 : 1}
                      strokeWidth={INNER_STROKE}
                      strokeLinecap="round"
                      originX={SIZE / 2}
                      originY={SIZE / 2}
                      rotation={-90}
                    />
                  )}
                  {lapRatio > 0 && (
                    <Arc
                      length={INNER_CIRCUMFERENCE * lapRatio}
                      circumference={INNER_CIRCUMFERENCE}
                      delay={2 * STAGGER_MS}
                      cx={SIZE / 2}
                      cy={SIZE / 2}
                      r={INNER_RADIUS}
                      fill="none"
                      stroke={LAP}
                      strokeWidth={INNER_STROKE}
                      strokeLinecap="round"
                      originX={SIZE / 2}
                      originY={SIZE / 2}
                      rotation={-90}
                    />
                  )}
                </>
              )}
            </Svg>

            {/* Drawn over the ring's start, where both arcs begin and the caps would meet. */}
            {moved && (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: SIZE / 2 - BOLT_SIZE / 2,
                  top: SIZE / 2 - INNER_RADIUS - BOLT_SIZE / 2,
                  width: BOLT_SIZE,
                  height: BOLT_SIZE,
                  borderRadius: BOLT_SIZE / 2,
                  backgroundColor: GREEN,
                  opacity: stale && !raised ? 0.45 : 1,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Svg width={9} height={9} viewBox="0 0 24 24" fill={CARD_DEEP}>
                  <Path d={BOLT} />
                </Svg>
              </View>
            )}

            <View
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: SIZE / 2 - centreWidth / 2,
                width: centreWidth,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                maxFontSizeMultiplier={RING_TEXT_SCALE}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={{
                  ...theme.font.displayHeavy,
                  fontSize: figureSize,
                  lineHeight: Math.round(figureSize * 1.2),
                  color: cheer ? darkTheme.color.positiveText : INK,
                }}
              >
                <AnimatedNumber
                  value={centreKcal}
                  format={formatKcal}
                  maxFontSizeMultiplier={RING_TEXT_SCALE}
                />
              </Text>
              {/* The unit leads the word line: the inside of the movement ring is too narrow to hold it beside the figure. */}
              <Text
                maxFontSizeMultiplier={RING_TEXT_SCALE}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.55}
                style={[
                  theme.text.caption,
                  { fontSize: 12, lineHeight: 15, color: DIM },
                ]}
              >
                {over
                  ? t("home.ring.centre.eaten")
                  : summary.consumedKcal === 0
                    ? t("home.ring.centre.toEat")
                    : t("home.ring.centre.left")}
              </Text>
              {cheer ? (
                <Animated.View
                  entering={FadeIn.duration(200)}
                  exiting={FadeOut.duration(300)}
                  style={{
                    marginTop: 3,
                    borderRadius: theme.radius.pill,
                    backgroundColor: GREEN,
                    paddingHorizontal: 7,
                    paddingVertical: 1,
                  }}
                >
                  <Text
                    maxFontSizeMultiplier={RING_TEXT_SCALE}
                    style={[
                      theme.text.meta,
                      { fontSize: 11, lineHeight: 14, color: CARD_DEEP },
                    ]}
                  >
                    {`+${formatKcal(bonus)}\u00a0cal`}
                  </Text>
                </Animated.View>
              ) : (
                !moved &&
                summary.steps > 0 && (
                  <Text
                    maxFontSizeMultiplier={RING_TEXT_SCALE}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    style={[
                      theme.text.caption,
                      { fontSize: 11, lineHeight: 14, color: DIM },
                    ]}
                  >
                    {t("home.ring.steps", { steps: formatKcal(summary.steps) })}
                  </Text>
                )
              )}
            </View>
          </Tap>

          <View style={{ flex: 1, gap: moved ? 4 : 8 }}>
            <Term
              label={t("home.ring.goal")}
              value={summary.budgetKcal}
              colour={INK}
              onPress={() => router.push("/activity")}
              accessibilityLabel={t("home.ring.goalLabel", {
                kcal: figures.budget,
              })}
            />
            <Term
              // A glass of wine noted as a snack is not a meal: what is counted
              // here is how many times something was written down.
              label={
                eaten.length === 0
                  ? t("home.ring.eaten")
                  : t("home.ring.eatenTimes", { count: eaten.length })
              }
              value={summary.consumedKcal}
              colour={INK}
              onPress={onMeals}
              accessibilityLabel={
                onMeals === undefined
                  ? undefined
                  : t("home.ring.eatenLabel", { kcal: figures.eaten })
              }
            />
            {moved && (
              <Term
                label={t("home.ring.moved")}
                value={summary.activeDoneKcal}
                colour={darkTheme.color.positiveText}
                aside={
                  raised
                    ? `+${formatKcal(bonus)}\u00a0cal`
                    : `/ ${formatKcal(summary.usualMovingKcal)}\u00a0cal`
                }
                asideColour={raised ? darkTheme.color.positiveText : undefined}
                note={
                  stale && readAt !== null
                    ? ago(readAt, t)
                    : summary.steps > 0
                      ? t("home.ring.steps", {
                          steps: formatKcal(summary.steps),
                        })
                      : undefined
                }
                onPress={() => router.push("/activity")}
                accessibilityLabel={
                  raised
                    ? t("home.ring.movedRaisedLabel", figures)
                    : t("home.ring.movedUsualLabel", figures)
                }
              />
            )}
          </View>
          {/* Over the ring while the finger holds it, gone when it lifts. */}
          {peek && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                top: -8,
                maxWidth: 240,
                backgroundColor: INK,
                borderRadius: theme.radius.tile,
                paddingHorizontal: 12,
                paddingVertical: 9,
              }}
            >
              <Text style={[theme.text.caption, { color: CARD_DEEP }]}>
                {peekText}
              </Text>
            </View>
          )}
        </View>

        {/* One line, a thin gauge per macro: the figures stay, the rings would take twice the room. */}
        <View
          style={[
            {
              flexDirection: "row",
              gap: theme.space.md,
              marginTop: theme.space.lg,
              paddingTop: theme.space.md,
            },
            rule,
          ]}
        >
          {MACROS.map((macro) => {
            const { consumedG, targetG } = summary[macro.key];
            const ratio = targetG > 0 ? Math.min(1, consumedG / targetG) : 0;
            // A full gauge cannot say how far past it went: the figure turns heavy instead.
            const past =
              targetG > 0 && Math.round(consumedG) > Math.round(targetG);

            return (
              <Tap
                key={macro.key}
                onPress={() =>
                  router.push({
                    pathname: "/macro/[key]",
                    params: { key: macro.key },
                  })
                }
                accessibilityLabel={t(
                  past ? "home.ring.macroLabelOver" : "home.ring.macroLabel",
                  {
                    label: macro.label,
                    consumed: Math.round(consumedG),
                    target: Math.round(targetG),
                  }
                )}
                style={{
                  flex: 1,
                  minHeight: 44,
                  justifyContent: "center",
                  gap: 4,
                }}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.3}
                  style={[
                    theme.text.caption,
                    { fontSize: 12, lineHeight: 16, color: DIM },
                  ]}
                >
                  {macro.key === "fiber" ? macro.label : `${macro.short}.`}
                </Text>
                <View
                  style={{
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: LINE,
                    overflow: "hidden",
                  }}
                >
                  {ratio > 0 && (
                    <View
                      style={{
                        width: `${ratio * 100}%`,
                        height: 5,
                        borderRadius: 3,
                        backgroundColor: darkTheme.color[macro.key],
                      }}
                    />
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  maxFontSizeMultiplier={1.3}
                  style={[
                    theme.text.caption,
                    { fontSize: 12, lineHeight: 16, color: DIM },
                  ]}
                >
                  <AnimatedNumber
                    value={consumedG}
                    format={formatKcal}
                    style={{
                      ...(past
                        ? theme.font.displayHeavy
                        : theme.font.bodyHeavy),
                      color: INK,
                    }}
                  />
                  {`/${formatKcal(targetG)}\u00a0g`}
                </Text>
              </Tap>
            );
          })}
        </View>

        {/* Alcohol carries calories no macro holds: counted in what was eaten,
          shown here so the four rings and the total can be reconciled. */}
        {summary.alcoholG > 0 && (
          <View
            accessible
            accessibilityLabel={t("home.ring.alcohol.label", {
              grams: Math.round(summary.alcoholG),
              kcal: formatKcal(Math.round(summary.alcoholG * 7)),
            })}
            style={[
              {
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginTop: theme.space.md,
                paddingTop: theme.space.md,
              },
              rule,
            ]}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: WINE,
              }}
            />
            <Text style={[theme.text.meta, { color: INK }]}>
              {t("home.ring.alcohol.title")}
            </Text>
            <Text
              numberOfLines={1}
              style={[theme.text.caption, { flex: 1, color: DIM }]}
            >
              {t("home.ring.alcohol.outside")}
            </Text>
            <Text style={[theme.text.meta, { color: INK }]}>
              {formatGrams(summary.alcoholG)}
            </Text>
            <Text style={[theme.text.caption, { color: DIM }]}>
              {`${formatKcal(Math.round(summary.alcoholG * 7))}\u00a0cal`}
            </Text>
          </View>
        )}

        {/*
        The question a scale cannot answer, asked once, in the evening, where
        the day can be judged. Three answers rather than a scale of ten: what
        makes people stop answering is the asking, not the precision.
      */}
        {summary.asksHunger && onHunger !== undefined && (
          <View
            style={[
              {
                marginTop: theme.space.md,
                paddingTop: theme.space.md,
                gap: theme.space.sm,
              },
              rule,
            ]}
          >
            <Text style={[theme.text.label, { color: INK }]}>
              {t("home.ring.hunger.question")}
            </Text>
            <View style={{ flexDirection: "row", gap: theme.space.sm }}>
              {HUNGER.map((answer) => (
                <Tap
                  key={answer.level}
                  onPress={() => onHunger(answer.level)}
                  accessibilityLabel={t(`home.ring.hunger.${answer.level}`)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: theme.radius.pill,
                    backgroundColor: LINE,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: answer.colour,
                    }}
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[theme.text.meta, { color: INK }]}
                  >
                    {t(`home.ring.hunger.${answer.level}`)}
                  </Text>
                </Tap>
              ))}
            </View>
          </View>
        )}

        {/* One door to the whole arithmetic, rather than the arithmetic itself
          scattered over the thing people look at twenty times a day. */}
        <Tap
          onPress={() => router.push("/activity")}
          accessibilityLabel={over ? `${door}. ${doorNote}` : door}
          style={[
            {
              marginTop: theme.space.md,
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
            },
            rule,
          ]}
        >
          <View style={{ flex: 1, paddingVertical: over ? theme.space.xs : 0 }}>
            <Text
              style={[
                theme.text.meta,
                { color: pastSpent ? RED : over ? INK : ARC_START },
              ]}
            >
              {door}
            </Text>
            {over && (
              <Text style={[theme.text.caption, { color: DIM }]}>
                {doorNote}
              </Text>
            )}
          </View>
          <Icon name="chevron" size={13} weight="bold" color={DIM} />
        </Tap>
      </LinearGradient>
    );
  }
);
