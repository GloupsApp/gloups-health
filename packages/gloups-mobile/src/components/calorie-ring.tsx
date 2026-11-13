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
  createAnimatedComponent,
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
import type { Macro } from "@/lib/macros";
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

const RULE = {
  borderTopColor: LINE,
  borderTopWidth: StyleSheet.hairlineWidth,
};

const Term = ({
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
}) => {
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
        >{` ${aside}`}</Text>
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
};

const ago = (at: Date, t: TFunction): string => {
  const minutes = Math.round((Date.now() - at.getTime()) / 60_000);

  return minutes < 60
    ? t("home.ring.agoMinutes", { n: minutes })
    : t("home.ring.agoHours", { n: Math.round(minutes / 60) });
};

const AnimatedCircle = createAnimatedComponent(Circle);

/** An arc that grows from nothing, then slides to each new length. */
const Arc = ({
  length,
  delay,
  circumference = CIRCUMFERENCE,
  ...circle
}: { length: number; delay: number; circumference?: number } & Omit<
  CircleProps,
  "strokeDasharray"
>) => {
  const drawn = useSharedValue(0);

  useEffect(() => {
    drawn.value = withDelay(delay, withSpring(length, figure));
  }, [delay, drawn, length]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDasharray: [drawn.value, circumference - drawn.value],
  }));

  return <AnimatedCircle {...circle} animatedProps={animatedProps} />;
};

const Notch = ({ x, y }: { x: number; y: number }) => {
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
};

/** A part of a whole, capped at the whole, and nothing when there is no whole. */
const ratioOf = (part: number, whole: number): number =>
  whole > 0 ? Math.min(1, part / whole) : 0;

// The usual day is already in the objective: only what the watch adds
// beyond it is drawn on the day's ring, so green there always means "eat more".
const bonusOf = (summary: DaySummary): number =>
  summary.objectiveSource === "measured"
    ? Math.max(0, summary.movingKcal - summary.usualMovingKcal)
    : 0;

// What is planned rides just after what is eaten, thinner: it says where
// the day lands if the evening goes as decided, and nothing more.
const plannedRatioOf = (summary: DaySummary, consumedRatio: number): number =>
  summary.budgetKcal > 0
    ? Math.max(
        0,
        Math.min(1 - consumedRatio, summary.plannedKcal / summary.budgetKcal)
      )
    : 0;

const ringModel = (summary: DaySummary, readAt: Date | null, now: Date) => {
  const bonus = bonusOf(summary);
  // The inner ring fills towards the usual day, then laps it in another green.
  const moved = summary.usualSource === "watch" || summary.activeDoneKcal > 0;
  const usual = Math.max(1, summary.usualMovingKcal);
  const over = summary.remainingKcal < 0;
  // Ta dépense as the activity page adds it up: the body, the usual movement, and what the watch added.
  const spentKcal = summary.restingKcal + summary.usualMovingKcal + bonus;
  const pastSpent = over && summary.consumedKcal > spentKcal;
  const consumedRatio = ratioOf(summary.consumedKcal, summary.budgetKcal);

  return {
    activityRatio: ratioOf(bonus, summary.budgetKcal),
    bonus,
    consumedRatio,
    // The halo closes exactly at l'équilibre; only a day past it can reach here with ta dépense at or under the objective.
    haloRatio: pastSpent
      ? 1
      : -summary.remainingKcal / (spentKcal - summary.budgetKcal),
    lapRatio: Math.min(1, Math.max(0, summary.activeDoneKcal - usual) / usual),
    moved,
    movedRatio: Math.min(1, summary.activeDoneKcal / usual),
    over,
    pastRatio: pastSpent
      ? ratioOf(summary.consumedKcal - spentKcal, summary.budgetKcal)
      : 0,
    pastSpent,
    plannedRatio: plannedRatioOf(summary, consumedRatio),
    raised: bonus > 0,
    spentKcal,
    stale:
      moved && readAt !== null && now.getTime() - readAt.getTime() > STALE_MS,
  };
};

type Ring = ReturnType<typeof ringModel>;

const figuresOf = (summary: DaySummary, ring: Ring) => ({
  before: formatKcal(ring.spentKcal - summary.consumedKcal),
  bonus: formatKcal(ring.bonus),
  budget: formatKcal(summary.budgetKcal),
  eaten: formatKcal(summary.consumedKcal),
  moved: formatKcal(summary.activeDoneKcal),
  past: formatKcal(summary.consumedKcal - ring.spentKcal),
  until: formatKcal(summary.untilRaiseKcal),
  usual: formatKcal(summary.usualMovingKcal),
});

type Figures = ReturnType<typeof figuresOf>;

const doorText = (ring: Ring, figures: Figures, t: TFunction): string => {
  if (ring.over) {
    return ring.pastSpent
      ? t("home.ring.door.pastSpent", { kcal: figures.past })
      : t("home.ring.door.losing");
  }

  return ring.raised ? t("home.ring.door.active") : t("home.ring.door.where");
};

const peekTextOf = (
  summary: DaySummary,
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  if (!ring.moved) {
    return t("home.ring.peek.notMoved", figures);
  }

  if (ring.raised) {
    return t("home.ring.peek.raised", figures);
  }

  return summary.untilRaiseKcal > 0
    ? t("home.ring.peek.untilRaise", figures)
    : t("home.ring.peek.usual", figures);
};

const ringHeadLabel = (
  summary: DaySummary,
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  if (!ring.over) {
    return t("home.ring.label.left", {
      budget: figures.budget,
      left: formatKcal(summary.remainingKcal),
    });
  }

  return t("home.ring.label.over", {
    balance: ring.pastSpent
      ? t("home.ring.label.pastSpent", { kcal: figures.past })
      : t("home.ring.label.before", { kcal: figures.before }),
    eaten: figures.eaten,
    over: formatKcal(-summary.remainingKcal),
  });
};

const ringLabelOf = (
  summary: DaySummary,
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  const head = ringHeadLabel(summary, ring, figures, t);

  const movedPart = ring.moved
    ? `, ${t("home.ring.movedUsualLabel", figures)}`
    : "";

  const untilPart =
    ring.moved && !ring.raised && summary.untilRaiseKcal > 0
      ? t("home.ring.label.until", figures)
      : "";

  return `${head}${movedPart}${untilPart}`;
};

// One notch where each meal ended, the last one excepted: that is the tip of
// the arc, and a notch there would read as a gap.
const notchesOf = (
  eaten: DaySummary["meals"],
  budgetKcal: number
): { id: string; x: number; y: number }[] => {
  const notches: { id: string; x: number; y: number }[] = [];
  let sofar = 0;

  for (const meal of eaten.slice(0, -1)) {
    sofar += meal.totalKcal;
    const ratio = budgetKcal > 0 ? sofar / budgetKcal : 0;

    if (ratio >= 1) {
      break;
    }

    const angle = ((-90 + 360 * ratio) * Math.PI) / 180;

    notches.push({
      id: meal.id,
      x: SIZE / 2 + RADIUS * Math.cos(angle),
      y: SIZE / 2 + RADIUS * Math.sin(angle),
    });
  }

  return notches;
};

// Sized to clear the inner ring, which leaves less room once movement is drawn.
const figureSizeOf = (moved: boolean, long: boolean): number => {
  if (moved) {
    return long ? 22 : 28;
  }

  return long ? 28 : 34;
};

const centreWord = (summary: DaySummary, ring: Ring, t: TFunction): string => {
  if (ring.over) {
    return t("home.ring.centre.eaten");
  }

  return summary.consumedKcal === 0
    ? t("home.ring.centre.toEat")
    : t("home.ring.centre.left");
};

const movedNote = (
  summary: DaySummary,
  ring: Ring,
  readAt: Date | null,
  t: TFunction
): string | undefined => {
  if (ring.stale && readAt !== null) {
    return ago(readAt, t);
  }

  return summary.steps > 0
    ? t("home.ring.steps", { steps: formatKcal(summary.steps) })
    : undefined;
};

const doorColour = (ring: Ring): string => {
  if (ring.pastSpent) {
    return RED;
  }

  return ring.over ? INK : ARC_START;
};

const ignore = () => null;

// The moment movement starts paying is felt once a day: a tap in the hand,
// the inner ring breathing twice, and what it earned said for two seconds.
const useCelebration = (raised: boolean) => {
  const [cheer, setCheer] = useState(false);
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!raised) {
      return;
    }

    const pending = { cancelled: false };
    const timers: ReturnType<typeof setTimeout>[] = [];

    const celebrate = async () => {
      const today = todayKey();
      const seen = await AsyncStorage.getItem(CELEBRATED_KEY).catch(ignore);

      if (pending.cancelled || seen === today) {
        return;
      }

      await AsyncStorage.setItem(CELEBRATED_KEY, today).catch(ignore);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(ignore);
      pulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 380, reduceMotion: ReduceMotion.System }),
          withTiming(0, { duration: 520, reduceMotion: ReduceMotion.System })
        ),
        2
      );
      setCheer(true);
      timers.push(setTimeout(() => setCheer(false), 2200));
    };

    void celebrate();

    return () => {
      pending.cancelled = true;

      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  }, [raised, pulse]);

  const pulseProps = useAnimatedProps(() => ({
    strokeOpacity: pulse.value * 0.4,
  }));

  return { cheer, pulseProps };
};

type PulseProps = ReturnType<typeof useCelebration>["pulseProps"];

const DayArcs = ({ ring }: { ring: Ring }) => (
  <>
    {ring.raised && (
      <Arc
        length={CIRCUMFERENCE * ring.activityRatio}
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
        // The bonus closes the circle: that slice of the budget is the one the watch earned.
        rotation={-90 + 360 * (1 - ring.activityRatio)}
      />
    )}
    {ring.consumedRatio > 0 && (
      <Arc
        length={CIRCUMFERENCE * ring.consumedRatio}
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
    {ring.over && (
      <Arc
        length={HALO_CIRCUMFERENCE * ring.haloRatio}
        circumference={HALO_CIRCUMFERENCE}
        delay={STAGGER_MS}
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={HALO_RADIUS}
        fill="none"
        stroke={ring.pastSpent ? RED : ARC_START}
        strokeOpacity={ring.pastSpent ? 0.4 : 0.6}
        strokeWidth={HALO_STROKE}
        strokeLinecap="round"
        originX={SIZE / 2}
        originY={SIZE / 2}
        rotation={-90}
      />
    )}
    {ring.pastRatio > 0 && (
      <Arc
        length={HALO_CIRCUMFERENCE * ring.pastRatio}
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
    {!ring.over && ring.plannedRatio > 0 && (
      <Arc
        length={CIRCUMFERENCE * ring.plannedRatio}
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
        rotation={-90 + 360 * ring.consumedRatio}
      />
    )}
  </>
);

const MovementRings = ({
  ring,
  pulseProps,
}: {
  ring: Ring;
  pulseProps: PulseProps;
}) => (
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
    {ring.movedRatio > 0 && (
      <Arc
        length={INNER_CIRCUMFERENCE * ring.movedRatio}
        circumference={INNER_CIRCUMFERENCE}
        delay={STAGGER_MS}
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={INNER_RADIUS}
        fill="none"
        stroke={GREEN}
        strokeOpacity={ring.stale ? 0.45 : 1}
        strokeWidth={INNER_STROKE}
        strokeLinecap="round"
        originX={SIZE / 2}
        originY={SIZE / 2}
        rotation={-90}
      />
    )}
    {ring.lapRatio > 0 && (
      <Arc
        length={INNER_CIRCUMFERENCE * ring.lapRatio}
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
);

const RingSvg = ({
  ring,
  notches,
  pulseProps,
}: {
  ring: Ring;
  notches: { id: string; x: number; y: number }[];
  pulseProps: PulseProps;
}) => (
  // Wider than the ring by the halo, which spills over the margin without moving the layout.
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
    <DayArcs ring={ring} />
    {notches.map((notch) => (
      <Notch key={notch.id} x={notch.x} y={notch.y} />
    ))}
    {ring.moved && <MovementRings ring={ring} pulseProps={pulseProps} />}
  </Svg>
);

/** Drawn over the ring's start, where both arcs begin and the caps would meet. */
const Bolt = ({ dim }: { dim: boolean }) => (
  <View
    pointerEvents="none"
    style={{
      alignItems: "center",
      backgroundColor: GREEN,
      borderRadius: BOLT_SIZE / 2,
      height: BOLT_SIZE,
      justifyContent: "center",
      left: SIZE / 2 - BOLT_SIZE / 2,
      opacity: dim ? 0.45 : 1,
      position: "absolute",
      top: SIZE / 2 - INNER_RADIUS - BOLT_SIZE / 2,
      width: BOLT_SIZE,
    }}
  >
    <Svg width={9} height={9} viewBox="0 0 24 24" fill={CARD_DEEP}>
      <Path d={BOLT} />
    </Svg>
  </View>
);

const CheerBadge = ({ bonus }: { bonus: number }) => {
  const theme = useTheme();

  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(300)}
      style={{
        backgroundColor: GREEN,
        borderRadius: theme.radius.pill,
        marginTop: 3,
        paddingHorizontal: 7,
        paddingVertical: 1,
      }}
    >
      <Text
        maxFontSizeMultiplier={RING_TEXT_SCALE}
        style={[
          theme.text.meta,
          { color: CARD_DEEP, fontSize: 11, lineHeight: 14 },
        ]}
      >
        {`+${formatKcal(bonus)} cal`}
      </Text>
    </Animated.View>
  );
};

const CentreSteps = ({ steps }: { steps: number }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Text
      maxFontSizeMultiplier={RING_TEXT_SCALE}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      style={[theme.text.caption, { color: DIM, fontSize: 11, lineHeight: 14 }]}
    >
      {t("home.ring.steps", { steps: formatKcal(steps) })}
    </Text>
  );
};

const RingCentre = ({
  summary,
  ring,
  cheer,
}: {
  summary: DaySummary;
  ring: Ring;
  cheer: boolean;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const centreKcal = ring.over ? summary.consumedKcal : summary.remainingKcal;

  const figureSize = figureSizeOf(
    ring.moved,
    formatKcal(centreKcal).length > 3
  );

  // The free disc inside the innermost ring, less 10 pt a side so no word touches a stroke.
  const centreWidth =
    2 *
    ((ring.moved ? INNER_RADIUS - INNER_STROKE / 2 : RADIUS - STROKE / 2) - 10);

  return (
    <View
      style={{
        alignItems: "center",
        bottom: 0,
        justifyContent: "center",
        left: SIZE / 2 - centreWidth / 2,
        position: "absolute",
        top: 0,
        width: centreWidth,
      }}
    >
      <Text
        maxFontSizeMultiplier={RING_TEXT_SCALE}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={{
          ...theme.font.displayHeavy,
          color: cheer ? darkTheme.color.positiveText : INK,
          fontSize: figureSize,
          lineHeight: Math.round(figureSize * 1.2),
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
          { color: DIM, fontSize: 12, lineHeight: 15 },
        ]}
      >
        {centreWord(summary, ring, t)}
      </Text>
      {cheer ? (
        <CheerBadge bonus={ring.bonus} />
      ) : (
        !ring.moved &&
        summary.steps > 0 && <CentreSteps steps={summary.steps} />
      )}
    </View>
  );
};

const RingDial = ({
  summary,
  ring,
  label,
  cheer,
  pulseProps,
  onPeek,
}: {
  summary: DaySummary;
  ring: Ring;
  label: string;
  cheer: boolean;
  pulseProps: PulseProps;
  onPeek: (peek: boolean) => void;
}) => {
  const { t } = useTranslation();
  const eaten = summary.meals.filter((meal) => meal.status === "analyzed");

  return (
    <Tap
      onPress={() => router.push("/activity")}
      onLongPress={() => {
        void Haptics.selectionAsync().catch(ignore);
        onPeek(true);
      }}
      onPressOut={() => onPeek(false)}
      delayLongPress={300}
      accessibilityLabel={label}
      accessibilityHint={t("home.ring.hint")}
      style={{ height: SIZE, width: SIZE }}
    >
      <RingSvg
        ring={ring}
        notches={notchesOf(eaten, summary.budgetKcal)}
        pulseProps={pulseProps}
      />

      {ring.moved && <Bolt dim={ring.stale && !ring.raised} />}

      <RingCentre summary={summary} ring={ring} cheer={cheer} />
    </Tap>
  );
};

const MovedTerm = ({
  summary,
  ring,
  figures,
  readAt,
}: {
  summary: DaySummary;
  ring: Ring;
  figures: Figures;
  readAt: Date | null;
}) => {
  const { t } = useTranslation();

  return (
    <Term
      label={t("home.ring.moved")}
      value={summary.activeDoneKcal}
      colour={darkTheme.color.positiveText}
      aside={
        ring.raised
          ? `+${formatKcal(ring.bonus)} cal`
          : `/ ${formatKcal(summary.usualMovingKcal)} cal`
      }
      asideColour={ring.raised ? darkTheme.color.positiveText : undefined}
      note={movedNote(summary, ring, readAt, t)}
      onPress={() => router.push("/activity")}
      accessibilityLabel={
        ring.raised
          ? t("home.ring.movedRaisedLabel", figures)
          : t("home.ring.movedUsualLabel", figures)
      }
    />
  );
};

const RingTerms = ({
  summary,
  ring,
  figures,
  readAt,
  onMeals,
}: {
  summary: DaySummary;
  ring: Ring;
  figures: Figures;
  readAt: Date | null;
  onMeals?: () => void;
}) => {
  const { t } = useTranslation();
  const eaten = summary.meals.filter((meal) => meal.status === "analyzed");

  return (
    <View style={{ flex: 1, gap: ring.moved ? 4 : 8 }}>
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
      {ring.moved && (
        <MovedTerm
          summary={summary}
          ring={ring}
          figures={figures}
          readAt={readAt}
        />
      )}
    </View>
  );
};

/** Over the ring while the finger holds it, gone when it lifts. */
const Peek = ({ text }: { text: string }) => {
  const theme = useTheme();

  return (
    <View
      pointerEvents="none"
      style={{
        backgroundColor: INK,
        borderRadius: theme.radius.tile,
        left: 0,
        maxWidth: 240,
        paddingHorizontal: 12,
        paddingVertical: 9,
        position: "absolute",
        top: -8,
      }}
    >
      <Text style={[theme.text.caption, { color: CARD_DEEP }]}>{text}</Text>
    </View>
  );
};

const MacroGauge = ({
  macro,
  summary,
}: {
  macro: Macro;
  summary: DaySummary;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { consumedG, targetG } = summary[macro.key];
  const ratio = ratioOf(consumedG, targetG);
  // A full gauge cannot say how far past it went: the figure turns heavy instead.
  const past = targetG > 0 && Math.round(consumedG) > Math.round(targetG);

  return (
    <Tap
      onPress={() =>
        router.push({
          params: { key: macro.key },
          pathname: "/macro/[key]",
        })
      }
      accessibilityLabel={t(
        past ? "home.ring.macroLabelOver" : "home.ring.macroLabel",
        {
          consumed: Math.round(consumedG),
          label: macro.label,
          target: Math.round(targetG),
        }
      )}
      style={{
        flex: 1,
        gap: 4,
        justifyContent: "center",
        minHeight: 44,
      }}
    >
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={[
          theme.text.caption,
          { color: DIM, fontSize: 12, lineHeight: 16 },
        ]}
      >
        {macro.key === "fiber" ? macro.label : `${macro.short}.`}
      </Text>
      <View
        style={{
          backgroundColor: LINE,
          borderRadius: 3,
          height: 5,
          overflow: "hidden",
        }}
      >
        {ratio > 0 && (
          <View
            style={{
              backgroundColor: darkTheme.color[macro.key],
              borderRadius: 3,
              height: 5,
              width: `${ratio * 100}%`,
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
          { color: DIM, fontSize: 12, lineHeight: 16 },
        ]}
      >
        <AnimatedNumber
          value={consumedG}
          format={formatKcal}
          style={{
            ...(past ? theme.font.displayHeavy : theme.font.bodyHeavy),
            color: INK,
          }}
        />
        {`/${formatKcal(targetG)} g`}
      </Text>
    </Tap>
  );
};

/** One line, a thin gauge per macro: the figures stay, the rings would take twice the room. */
const MacroGauges = ({ summary }: { summary: DaySummary }) => {
  const theme = useTheme();

  return (
    <View
      style={[
        {
          flexDirection: "row",
          gap: theme.space.md,
          marginTop: theme.space.lg,
          paddingTop: theme.space.md,
        },
        RULE,
      ]}
    >
      {MACROS.map((macro) => (
        <MacroGauge key={macro.key} macro={macro} summary={summary} />
      ))}
    </View>
  );
};

/**
 * Alcohol carries calories no macro holds: counted in what was eaten,
 * shown here so the four rings and the total can be reconciled.
 */
const AlcoholRow = ({ alcoholG }: { alcoholG: number }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      accessible
      accessibilityLabel={t("home.ring.alcohol.label", {
        grams: Math.round(alcoholG),
        kcal: formatKcal(Math.round(alcoholG * 7)),
      })}
      style={[
        {
          alignItems: "center",
          flexDirection: "row",
          gap: 8,
          marginTop: theme.space.md,
          paddingTop: theme.space.md,
        },
        RULE,
      ]}
    >
      <View
        style={{
          backgroundColor: WINE,
          borderRadius: 4,
          height: 8,
          width: 8,
        }}
      />
      <Text style={[theme.text.meta, { color: INK }]}>
        {t("home.ring.alcohol.title")}
      </Text>
      <Text
        numberOfLines={1}
        style={[theme.text.caption, { color: DIM, flex: 1 }]}
      >
        {t("home.ring.alcohol.outside")}
      </Text>
      <Text style={[theme.text.meta, { color: INK }]}>
        {formatGrams(alcoholG)}
      </Text>
      <Text style={[theme.text.caption, { color: DIM }]}>
        {`${formatKcal(Math.round(alcoholG * 7))} cal`}
      </Text>
    </View>
  );
};

/**
 * The question a scale cannot answer, asked once, in the evening, where
 * the day can be judged. Three answers rather than a scale of ten: what
 * makes people stop answering is the asking, not the precision.
 */
const HungerStrip = ({
  onHunger,
}: {
  onHunger: (level: HungerLevel) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[
        {
          gap: theme.space.sm,
          marginTop: theme.space.md,
          paddingTop: theme.space.md,
        },
        RULE,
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
              alignItems: "center",
              backgroundColor: LINE,
              borderRadius: theme.radius.pill,
              flex: 1,
              flexDirection: "row",
              gap: 6,
              justifyContent: "center",
              minHeight: 44,
            }}
          >
            <View
              style={{
                backgroundColor: answer.colour,
                borderRadius: 4,
                height: 8,
                width: 8,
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
  );
};

/**
 * One door to the whole arithmetic, rather than the arithmetic itself
 * scattered over the thing people look at twenty times a day.
 */
const Door = ({ ring, figures }: { ring: Ring; figures: Figures }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const door = doorText(ring, figures, t);

  const doorNote = ring.pastSpent
    ? t("home.ring.door.oneDay")
    : t("home.ring.door.before", { kcal: figures.before });

  return (
    <Tap
      onPress={() => router.push("/activity")}
      accessibilityLabel={ring.over ? `${door}. ${doorNote}` : door}
      style={[
        {
          alignItems: "center",
          flexDirection: "row",
          gap: 6,
          marginTop: theme.space.md,
          minHeight: 44,
        },
        RULE,
      ]}
    >
      <View
        style={{ flex: 1, paddingVertical: ring.over ? theme.space.xs : 0 }}
      >
        <Text style={[theme.text.meta, { color: doorColour(ring) }]}>
          {door}
        </Text>
        {ring.over && (
          <Text style={[theme.text.caption, { color: DIM }]}>{doorNote}</Text>
        )}
      </View>
      <Icon name="chevron" size={13} weight="bold" color={DIM} />
    </Tap>
  );
};

const CalorieRingCard = ({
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
  const ring = ringModel(summary, readAt, now);
  const { cheer, pulseProps } = useCelebration(ring.raised);
  const figures = figuresOf(summary, ring);

  return (
    <LinearGradient
      colors={[CARD_TOP, CARD_DEEP, CARD_DEEP]}
      locations={[0, 0.6, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        // Opaque under the gradient so the shadow follows the card's shape without an offscreen pass.
        backgroundColor: CARD_DEEP,
        borderRadius: theme.radius.card,
        marginHorizontal: theme.space.screen,
        padding: theme.space.lg,
        // The last row is a 44 pt target whose own space below its words stands for the padding.
        paddingBottom: theme.space.xs,
        shadowColor: "#3C1E0A",
        shadowOffset: { height: 10, width: 0 },
        shadowOpacity: 0.25,
        shadowRadius: 14,
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 18 }}>
        <RingDial
          summary={summary}
          ring={ring}
          label={ringLabelOf(summary, ring, figures, t)}
          cheer={cheer}
          pulseProps={pulseProps}
          onPeek={setPeek}
        />

        <RingTerms
          summary={summary}
          ring={ring}
          figures={figures}
          readAt={readAt}
          onMeals={onMeals}
        />
        {peek && <Peek text={peekTextOf(summary, ring, figures, t)} />}
      </View>

      <MacroGauges summary={summary} />

      {summary.alcoholG > 0 && <AlcoholRow alcoholG={summary.alcoholG} />}

      {summary.asksHunger && onHunger !== undefined && (
        <HungerStrip onHunger={onHunger} />
      )}

      <Door ring={ring} figures={figures} />
    </LinearGradient>
  );
};

/**
 * The day as one card, and one question: how much of the objective is left.
 * The tint is what was eaten, green is what the watch added past the usual day, and the arc takes
 * a notch per meal, which is how the ring says when the day was eaten and not
 * only how much.
 *
 * Where the objective comes from is a door at the bottom rather than an
 * equation spread over the thing people look at twenty times a day.
 */
export const CalorieRing = memo(CalorieRingCard);
