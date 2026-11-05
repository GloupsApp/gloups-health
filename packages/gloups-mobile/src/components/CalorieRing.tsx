import { Tap } from '@/components/Tap';
import { StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Path } from 'react-native-svg';
import { router } from 'expo-router';
import type { DaySummary, HungerLevel } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import type { Theme } from '@/theme/tokens';
import { memo, useEffect, useState } from 'react';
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
} from 'react-native-reanimated';
import type { CircleProps } from 'react-native-svg';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { Icon } from '@/components/Icon';
import { figure, STAGGER_MS } from '@/theme/motion';
import { formatGrams, formatKcal } from '@/lib/format';
import { todayKey } from '@/store/day';
import { MACROS } from '@/lib/macros';

const SIZE = 132;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The movement ring sits inside the day's, as Activity nests its rings, its bolt on the top. */
const INNER_STROKE = 10;
const INNER_RADIUS = RADIUS - STROKE / 2 - 3 - INNER_STROKE / 2;
const INNER_CIRCUMFERENCE = 2 * Math.PI * INNER_RADIUS;
const BOLT_SIZE = 14;
/** One small ring per macro, under the day's. */
const MINI = 36;
const MINI_STROKE = 5;
const MINI_RADIUS = (MINI - MINI_STROKE) / 2;
const MINI_CIRCUMFERENCE = 2 * Math.PI * MINI_RADIUS;

const BOLT = 'M13 3 5 14h6l-1 7 8-11h-6z';
/** Alcohol has no data colour of its own: it sits outside the four macros. */
const WINE = '#D98BA8';
/** The movement ring's second lap, a green apart from the first in either mode. */
const LAP = { light: '#1F9E45', dark: '#A6F0B8' };

/** Past this, the movement shown is an old reading and says so. */
const STALE_MS = 60 * 60 * 1000;
/** The day the usual one was passed and celebrated, so it is celebrated once. */
const CELEBRATED_KEY = 'gloups.ring.celebrated';

/** One tap each, and the strip is gone until tomorrow evening. */
const HUNGER: { level: HungerLevel; label: string; colour: keyof Theme['color'] }[] = [
  { level: 'ok', label: 'Ça allait', colour: 'positive' },
  { level: 'hungry', label: "J'ai eu faim", colour: 'accent' },
  { level: 'veryHungry', label: 'Très faim', colour: 'danger' },
];

/** The figure and its word live inside a ring that cannot grow with the text. */
const RING_TEXT_SCALE = 1.2;

function Term({
  label,
  value,
  colour,
  aside = 'cal',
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
      <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <AnimatedNumber value={value} format={formatKcal} style={[theme.text.figure, { color: colour }]} />
        <Text numberOfLines={1} style={[theme.text.caption, { flexShrink: 1, color: asideColour ?? theme.color.inkSecondary }]}>
          {aside}
        </Text>
      </View>
      {note !== undefined && (
        <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {note}
        </Text>
      )}
    </>
  );

  return onPress === undefined ? (
    <View accessible={accessibilityLabel !== undefined} accessibilityLabel={accessibilityLabel}>
      {content}
    </View>
  ) : (
    <Tap onPress={onPress} accessibilityLabel={accessibilityLabel} hitSlop={{ left: 8, right: 8 }}>
      {content}
    </Tap>
  );
}

function ago(at: Date): string {
  const minutes = Math.round((Date.now() - at.getTime()) / 60000);
  return minutes < 60 ? `lu il y a ${minutes}\u00a0min` : `lu il y a ${Math.round(minutes / 60)}\u00a0h`;
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** An arc that grows from nothing, then slides to each new length. */
function Arc({
  length,
  delay,
  circumference = CIRCUMFERENCE,
  ...circle
}: { length: number; delay: number; circumference?: number } & Omit<CircleProps, 'strokeDasharray'>) {
  const drawn = useSharedValue(0);

  useEffect(() => {
    drawn.value = withDelay(delay, withSpring(length, figure));
  }, [delay, drawn, length]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDasharray: [drawn.value, circumference - drawn.value],
  }));

  return <AnimatedCircle {...circle} animatedProps={animatedProps} />;
}

function Notch({ x, y, colour }: { x: number; y: number; colour: string }) {
  const opacity = useSharedValue(0);

  useEffect(() => {
    opacity.value = withDelay(900, withTiming(1, { duration: 200, reduceMotion: ReduceMotion.System }));
  }, [opacity]);

  const animatedProps = useAnimatedProps(() => ({ opacity: opacity.value }));

  return <AnimatedCircle cx={x} cy={y} r={2.5} fill={colour} animatedProps={animatedProps} />;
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
export const CalorieRing = memo(function CalorieRing({
  summary,
  readAt = null,
  onMeals,
  onHunger,
}: {
  summary: DaySummary;
  /** When Health was last read; an old reading dims the movement ring. */
  readAt?: Date | null;
  /** Brings the day's meals into view. */
  onMeals?: () => void;
  /** Given only where the question can be answered, which is today. */
  onHunger?: (level: HungerLevel) => void;
}) {
  const theme = useTheme();
  const [peek, setPeek] = useState(false);
  const [cheer, setCheer] = useState(false);
  const pulse = useSharedValue(0);

  // The usual day is already in the objective: only what the watch adds
  // beyond it is drawn on the day's ring, so green there always means "eat more".
  const bonus =
    summary.objectiveSource === 'measured' ? Math.max(0, summary.movingKcal - summary.usualMovingKcal) : 0;
  const raised = bonus > 0;
  // The inner ring fills towards the usual day, then laps it in another green.
  const moved = summary.usualSource === 'watch' || summary.activeDoneKcal > 0;
  const usual = Math.max(1, summary.usualMovingKcal);
  const movedRatio = Math.min(1, summary.activeDoneKcal / usual);
  const lapRatio = Math.min(1, Math.max(0, summary.activeDoneKcal - usual) / usual);
  const stale = moved && readAt !== null && Date.now() - readAt.getTime() > STALE_MS;
  const green = theme.color.positive;
  const door = raised ? "Plus actif que d'habitude" : "D'où vient ce chiffre\u202f?";
  const peekText = !moved
    ? `${formatKcal(summary.consumedKcal)} mangées sur un objectif du jour de ${formatKcal(summary.budgetKcal)}.`
    : raised
      ? `${formatKcal(summary.activeDoneKcal)} bougées, soit ${formatKcal(bonus)} de plus à manger.`
      : summary.untilRaiseKcal > 0
        ? `${formatKcal(summary.activeDoneKcal)} bougées sur ${formatKcal(summary.usualMovingKcal)} d'habitude. Encore ${formatKcal(summary.untilRaiseKcal)} et ton objectif du jour monte.`
        : `${formatKcal(summary.activeDoneKcal)} bougées sur ${formatKcal(summary.usualMovingKcal)} d'habitude.`;
  const ringLabel = `${formatKcal(Math.abs(summary.remainingKcal))} ${summary.remainingKcal < 0 ? 'de trop' : 'restantes'} sur ton objectif du jour de ${formatKcal(summary.budgetKcal)}${
    moved ? `, ${formatKcal(summary.activeDoneKcal)} calories bougées sur ${formatKcal(summary.usualMovingKcal)} habituelles` : ''
  }${moved && !raised && summary.untilRaiseKcal > 0 ? `. Encore ${formatKcal(summary.untilRaiseKcal)} et ton objectif du jour monte` : ''}`;

  // The moment movement starts paying is felt once a day: a tap in the hand,
  // the inner ring breathing twice, and what it earned said for two seconds.
  useEffect(() => {
    if (!raised) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const today = todayKey();
      const seen = await AsyncStorage.getItem(CELEBRATED_KEY).catch(() => null);
      if (cancelled || seen === today) return;
      await AsyncStorage.setItem(CELEBRATED_KEY, today).catch(() => undefined);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      pulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 380, reduceMotion: ReduceMotion.System }),
          withTiming(0, { duration: 520, reduceMotion: ReduceMotion.System }),
        ),
        2,
      );
      setCheer(true);
      timer = setTimeout(() => setCheer(false), 2200);
    })();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [raised, pulse]);

  const pulseProps = useAnimatedProps(() => ({ strokeOpacity: pulse.value * 0.4 }));
  // Sized to clear the inner ring, which leaves less room once movement is drawn.
  const long = formatKcal(Math.abs(summary.remainingKcal)).length > 3;
  const figureSize = moved ? (long ? 22 : 28) : long ? 28 : 34;
  const eaten = summary.meals.filter((meal) => meal.status === 'analyzed');

  const over = summary.remainingKcal < 0;
  const consumedRatio =
    summary.budgetKcal > 0 ? Math.min(1, summary.consumedKcal / summary.budgetKcal) : 0;
  // The overshoot rides on top of a full ring, as a second lap: a ring that
  // simply stops full says nothing about how far past the day went.
  const overRatio =
    summary.budgetKcal > 0 ? Math.min(1, -summary.remainingKcal / summary.budgetKcal) : 0;
  const activityRatio = summary.budgetKcal > 0 ? Math.min(1, bonus / summary.budgetKcal) : 0;
  const consumedLength = CIRCUMFERENCE * consumedRatio;
  // What is planned rides just after what is eaten, thinner: it says where
  // the day lands if the evening goes as decided, and nothing more.
  const plannedRatio =
    summary.budgetKcal > 0
      ? Math.max(0, Math.min(1 - consumedRatio, summary.plannedKcal / summary.budgetKcal))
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

  const rule = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line };

  return (
    <View
      style={{
        marginHorizontal: theme.space.screen,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        padding: theme.space.lg,
        // The last row is a 44 pt target whose own space below its words stands for the padding.
        paddingBottom: theme.space.xs,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        <Tap
          onPress={() => router.push('/activity')}
          onLongPress={() => {
            void Haptics.selectionAsync();
            setPeek(true);
          }}
          onPressOut={() => setPeek(false)}
          delayLongPress={300}
          accessibilityLabel={ringLabel}
          accessibilityHint="Ouvre le détail de ton objectif du jour"
          style={{ width: SIZE, height: SIZE }}
        >
          <Svg width={SIZE} height={SIZE}>
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke={theme.color.accent}
              strokeOpacity={0.18}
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
                stroke={green}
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
                stroke={theme.color.accent}
                strokeWidth={STROKE}
                strokeLinecap="round"
                originX={SIZE / 2}
                originY={SIZE / 2}
                rotation={-90}
              />
            )}
            {over && (
              <Arc
                length={CIRCUMFERENCE * overRatio}
                delay={STAGGER_MS}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke={theme.color.primaryFill}
                strokeWidth={STROKE}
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
                stroke={theme.color.accent}
                strokeOpacity={0.4}
                strokeWidth={STROKE - 6}
                strokeLinecap="round"
                originX={SIZE / 2}
                originY={SIZE / 2}
                rotation={-90 + 360 * consumedRatio}
              />
            )}
            {notches.map((notch) => (
              <Notch key={notch.id} x={notch.x} y={notch.y} colour={theme.color.card} />
            ))}
            {moved && (
              <>
                <AnimatedCircle
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={INNER_RADIUS}
                  fill="none"
                  stroke={green}
                  strokeWidth={INNER_STROKE + 8}
                  strokeOpacity={0}
                  animatedProps={pulseProps}
                />
                <Circle
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={INNER_RADIUS}
                  fill="none"
                  stroke={green}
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
                    stroke={green}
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
                    stroke={LAP[theme.mode]}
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
                position: 'absolute',
                left: SIZE / 2 - BOLT_SIZE / 2,
                top: SIZE / 2 - INNER_RADIUS - BOLT_SIZE / 2,
                width: BOLT_SIZE,
                height: BOLT_SIZE,
                borderRadius: BOLT_SIZE / 2,
                backgroundColor: green,
                opacity: stale && !raised ? 0.45 : 1,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Svg width={9} height={9} viewBox="0 0 24 24" fill={theme.color.onBand}>
                <Path d={BOLT} />
              </Svg>
            </View>
          )}

          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <AnimatedNumber
              value={Math.abs(summary.remainingKcal)}
              format={formatKcal}
              maxFontSizeMultiplier={RING_TEXT_SCALE}
              style={{
                ...theme.font.rounded,
                fontSize: figureSize,
                lineHeight: Math.round(figureSize * 1.2),
                color: cheer ? theme.color.positiveText : theme.color.ink,
              }}
            />
            {/* One word, which is all the inside of the movement ring can hold
                beside the figure. The unit is written twice beside it. */}
            <Text
              maxFontSizeMultiplier={RING_TEXT_SCALE}
              numberOfLines={1}
              style={[
                theme.text.caption,
                {
                  fontSize: 12,
                  lineHeight: 15,
                  maxWidth: 2 * (INNER_RADIUS - INNER_STROKE / 2) - 8,
                  textAlign: 'center',
                  color: theme.color.inkSecondary,
                },
              ]}
            >
              {over ? 'de trop' : summary.consumedKcal === 0 ? 'à manger' : 'restantes'}
            </Text>
            {cheer ? (
              <Animated.View
                entering={FadeIn.duration(200)}
                exiting={FadeOut.duration(300)}
                style={{ marginTop: 3, borderRadius: theme.radius.pill, backgroundColor: green, paddingHorizontal: 7, paddingVertical: 1 }}
              >
                <Text maxFontSizeMultiplier={RING_TEXT_SCALE} style={[theme.text.meta, { fontSize: 11, lineHeight: 14, color: theme.color.onBand }]}>
                  {`+${formatKcal(bonus)}\u00a0cal`}
                </Text>
              </Animated.View>
            ) : (
              !moved &&
              summary.steps > 0 && (
                <Text maxFontSizeMultiplier={RING_TEXT_SCALE} style={[theme.text.caption, { fontSize: 11, lineHeight: 14, color: theme.color.inkSecondary }]}>
                  {`${formatKcal(summary.steps)} pas`}
                </Text>
              )
            )}
          </View>
        </Tap>

        <View style={{ flex: 1, gap: moved ? 4 : 8 }}>
          <Term
            label="Objectif du jour"
            value={summary.budgetKcal}
            colour={theme.color.ink}
            onPress={() => router.push('/activity')}
            accessibilityLabel={`Objectif du jour, ${formatKcal(summary.budgetKcal)} calories. Ouvre le détail`}
          />
          <Term
            // A glass of wine noted as a snack is not a meal: what is counted
            // here is how many times something was written down.
            label={eaten.length === 0 ? 'Mangé' : `Mangé · ${eaten.length} fois`}
            value={summary.consumedKcal}
            colour={theme.color.ink}
            onPress={onMeals}
            accessibilityLabel={onMeals === undefined ? undefined : `Mangé, ${formatKcal(summary.consumedKcal)} calories. Montre les repas`}
          />
          {moved && (
            <Term
              label="Bougé"
              value={summary.activeDoneKcal}
              colour={theme.color.positiveText}
              aside={raised ? `+${formatKcal(bonus)}` : `/ ${formatKcal(summary.usualMovingKcal)}`}
              asideColour={raised ? theme.color.positiveText : undefined}
              note={
                stale && readAt !== null
                  ? ago(readAt)
                  : summary.steps > 0
                    ? `${formatKcal(summary.steps)} pas`
                    : undefined
              }
              onPress={() => router.push('/activity')}
              accessibilityLabel={
                raised
                  ? `${formatKcal(summary.activeDoneKcal)}\u00a0cal bougées, ${formatKcal(bonus)} de plus à manger`
                  : `${formatKcal(summary.activeDoneKcal)}\u00a0cal bougées sur ${formatKcal(summary.usualMovingKcal)} habituelles`
              }
            />
          )}
        </View>
        {/* Over the ring while the finger holds it, gone when it lifts. */}
        {peek && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              top: -8,
              maxWidth: 240,
              backgroundColor: theme.color.ink,
              borderRadius: theme.radius.tile,
              paddingHorizontal: 12,
              paddingVertical: 9,
            }}
          >
            <Text style={[theme.text.caption, { color: theme.color.card }]}>{peekText}</Text>
          </View>
        )}
      </View>

      {/* Four small rings, one per macro, each with its own figure beneath. */}
      <View style={[{ flexDirection: 'row', marginTop: theme.space.lg, paddingTop: theme.space.md }, rule]}>
        {MACROS.map((macro, index) => {
          const { consumedG, targetG } = summary[macro.key];
          // Under half a gram the figure reads 0, and the arc would be a lone round cap.
          const ratio = targetG > 0 && consumedG >= 0.5 ? Math.min(1, consumedG / targetG) : 0;
          // A full ring cannot say how far past it went: the figure turns heavy instead.
          const past = targetG > 0 && Math.round(consumedG) > Math.round(targetG);

          return (
            <Tap
              key={macro.key}
              onPress={() => router.push({ pathname: '/macro/[key]', params: { key: macro.key } })}
              accessibilityLabel={`${macro.label}, ${Math.round(consumedG)} grammes sur ${Math.round(targetG)}${past ? ', au-dessus' : ''}`}
              style={{ flex: 1, alignItems: 'center', gap: 4, minHeight: 44 }}
            >
              <Svg width={MINI} height={MINI}>
                <Circle
                  cx={MINI / 2}
                  cy={MINI / 2}
                  r={MINI_RADIUS}
                  fill="none"
                  stroke={theme.color[macro.key]}
                  strokeOpacity={0.2}
                  strokeWidth={MINI_STROKE}
                />
                {ratio > 0 && (
                  <Arc
                    length={MINI_CIRCUMFERENCE * ratio}
                    circumference={MINI_CIRCUMFERENCE}
                    delay={index * STAGGER_MS}
                    cx={MINI / 2}
                    cy={MINI / 2}
                    r={MINI_RADIUS}
                    fill="none"
                    stroke={theme.color[macro.key]}
                    strokeWidth={MINI_STROKE}
                    strokeLinecap="round"
                    originX={MINI / 2}
                    originY={MINI / 2}
                    rotation={-90}
                  />
                )}
              </Svg>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[theme.text.caption, { fontSize: 12, lineHeight: 16, color: theme.color.inkSecondary }]}>
                {macro.label}
              </Text>
              <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3} style={[theme.text.caption, { fontSize: 12, lineHeight: 16, color: theme.color.inkSecondary }]}>
                <AnimatedNumber
                  value={consumedG}
                  format={formatKcal}
                  style={{ ...(past ? theme.font.displayHeavy : theme.font.bodyHeavy), color: theme.color.ink }}
                />
                {` / ${formatKcal(targetG)}\u00a0g`}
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
          accessibilityLabel={`Alcool, ${formatGrams(summary.alcoholG)}, ${formatKcal(Math.round(summary.alcoholG * 7))} calories comptées dans le mangé, hors macros`}
          style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: theme.space.md, paddingTop: theme.space.md }, rule]}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: WINE }} />
          <Text style={[theme.text.meta, { color: theme.color.ink }]}>Alcool</Text>
          <Text numberOfLines={1} style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>
            hors macros
          </Text>
          <Text style={[theme.text.meta, { color: theme.color.ink }]}>{formatGrams(summary.alcoholG)}</Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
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
        <View style={[{ marginTop: theme.space.md, paddingTop: theme.space.md, gap: theme.space.sm }, rule]}>
          <Text style={[theme.text.label, { color: theme.color.ink }]}>Ta faim aujourd&apos;hui&#8239;?</Text>
          <View style={{ flexDirection: 'row', gap: theme.space.sm }}>
            {HUNGER.map((answer) => (
              <Tap
                key={answer.level}
                onPress={() => onHunger(answer.level)}
                accessibilityLabel={answer.label}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: theme.radius.pill,
                  backgroundColor: theme.color.surface,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.color[answer.colour] }} />
                <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.meta, { color: theme.color.ink }]}>
                  {answer.label}
                </Text>
              </Tap>
            ))}
          </View>
        </View>
      )}

      {/* One door to the whole arithmetic, rather than the arithmetic itself
          scattered over the thing people look at twenty times a day. */}
      <Tap
        onPress={() => router.push('/activity')}
        accessibilityLabel={door}
        style={[{ marginTop: theme.space.md, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }, rule]}
      >
        <Text style={[theme.text.meta, { flex: 1, color: theme.color.accentText }]}>{door}</Text>
        <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
      </Tap>
    </View>
  );
});
