import { Tap } from '@/components/Tap';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { memo, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import type { Progress } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatArrival, formatDay, formatKg, formatShortDay, formatTargetKg } from '@/lib/progress-format';
import { Icon } from '@/components/Icon';
import { Segmented } from './Segmented';
import { WeighIns } from './WeighIns';

const CHART_HEIGHT = 128;
const DAY_MS = 86_400_000;
/** The short views on offer; only those shorter than the road so far are shown, and only the longest few. */
const PERIODS = [
  { label: '2 sem.', days: 14, spoken: 'deux semaines' },
  { label: '1 mois', days: 30, spoken: 'un mois' },
  { label: '3 mois', days: 91, spoken: 'trois mois' },
  { label: '6 mois', days: 182, spoken: 'six mois' },
  { label: '1 an', days: 365, spoken: 'un an' },
];
/** Three short views and the whole road keep the row on one line on the narrowest phone. */
const MAX_SHORT_PERIODS = 3;
const WHOLE = { label: 'Tout', days: null, spoken: 'depuis le début' };
/** A road younger than this is shown whole by default; an older one, its last three months. */
const DEFAULT_DAYS = 91;
/** A step passed this recently is still worth a line. */
const FRESH_MILESTONE_DAYS = 7;
const SCRUBBED_KEY = 'gloups.progress.scrubbed';

const time = (iso: string) => Date.parse(`${iso}T12:00:00.000Z`);

/** The top of the screen: where the weight goes, when it gets there, and the road so far. */
export const Trajectory = memo(function Trajectory({
  progress,
  onWeighed,
}: {
  progress: Progress;
  onWeighed: () => void;
}) {
  const theme = useTheme();
  const { trend, target, projection } = progress;
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  // A day on the dashed road ahead, when the finger runs past the last reading.
  const [ahead, setAhead] = useState<number | null>(null);

  // What the scale said last, as the person read it; the trend only stands in before the first reading.
  const current = progress.latestKg ?? trend?.kg ?? null;
  // The path to the target reads the smoothed weight, the same the arrival date is computed on.
  const smoothed = trend?.kg ?? current;
  // Hidden until storage says the finger has never run along the curve.
  const [scrubbed, setScrubbed] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(SCRUBBED_KEY)
      .then((value) => setScrubbed(value !== null))
      .catch(() => undefined);
  }, []);
  const lastWeighIn = progress.weights.at(-1)?.date ?? null;
  const headline = describe(progress);

  // The road starts at the install: what Health knew before is not drawn.
  const road = useMemo(
    () => progress.weights.filter((point) => point.date >= progress.startedOn),
    [progress.weights, progress.startedOn],
  );
  const periods = useMemo(() => {
    const span = road.length === 0 ? 0 : (time(road[road.length - 1].date) - time(progress.startedOn)) / DAY_MS;
    return [...PERIODS.filter((option) => option.days < span).slice(-MAX_SHORT_PERIODS), WHOLE];
  }, [road, progress.startedOn]);
  const [period, setPeriod] = useState<number | null>(() =>
    periods.some((option) => option.days === DEFAULT_DAYS) ? DEFAULT_DAYS : null,
  );
  const picked = periods.find((option) => option.days === period) ?? WHOLE;

  const chart = useMemo(() => {
    if (width === 0 || road.length === 0) return null;
    const last = road[road.length - 1];
    const cutoff = picked.days === null ? -Infinity : time(last.date) - picked.days * DAY_MS;
    const shown = road.filter((point) => time(point.date) >= cutoff);
    const from = time(shown[0].date);
    const lastAt = time(last.date);
    // The future gets at most as much room as the past, so the history never shrinks to a stub.
    const history = Math.max(lastAt - from, 14 * DAY_MS);
    const arrival = projection === null ? null : time(projection.latest ?? projection.onDate);
    const to = arrival === null ? lastAt : Math.min(arrival, lastAt + history);

    const values = shown.flatMap((point) => [point.kg, point.smoothedKg]);
    if (projection !== null && target !== null) values.push(target.kg);
    const low = Math.min(...values) - 0.3;
    const high = Math.max(...values) + 0.3;

    const x = (at: number) => (to === from ? width / 2 : ((at - from) / (to - from)) * width);
    const y = (kg: number) => 8 + (1 - (kg - low) / (high - low)) * (CHART_HEIGHT - 16);
    // The dashed road runs from the last trend point to the target on the projected day.
    const onAt = projection === null ? 0 : time(projection.onDate);
    const roadAhead =
      projection === null || target === null || Math.min(onAt, to) <= lastAt ? null : { until: Math.min(onAt, to), onAt };
    return { shown, x, y, lastAt, last, from, to, roadAhead };
  }, [width, road, picked, projection, target]);

  const predicted = (at: number) =>
    chart === null || chart.roadAhead === null || target === null
      ? 0
      : chart.last.smoothedKg + ((target.kg - chart.last.smoothedKg) * (at - chart.lastAt)) / (chart.roadAhead.onAt - chart.lastAt);

  const scrub = (event: GestureResponderEvent) => {
    if (chart === null) return;
    if (!scrubbed) {
      setScrubbed(true);
      AsyncStorage.setItem(SCRUBBED_KEY, '1').catch(() => undefined);
    }
    const touched = event.nativeEvent.locationX;
    if (chart.roadAhead !== null && touched > chart.x(chart.lastAt) + 4) {
      const at = chart.from + (touched / width) * (chart.to - chart.from);
      const day = chart.lastAt + Math.max(1, Math.round((at - chart.lastAt) / DAY_MS)) * DAY_MS;
      setAhead(Math.min(day, chart.roadAhead.until));
      setActive(null);
      return;
    }
    setAhead(null);
    let nearest = 0;
    for (const [index, point] of chart.shown.entries()) {
      if (Math.abs(chart.x(time(point.date)) - touched) < Math.abs(chart.x(time(chart.shown[nearest].date)) - touched)) {
        nearest = index;
      }
    }
    setActive(nearest);
  };

  const touched = chart !== null && active !== null ? (chart.shown[active] ?? null) : null;
  const aheadDate = ahead === null ? null : new Date(ahead).toISOString().slice(0, 10);
  // VoiceOver steps through the readings the finger would scrub, from the latest, then a week at a time down the road ahead.
  const step = (by: number) => {
    if (chart === null) return;
    const lastIndex = chart.shown.length - 1;
    if (ahead !== null) {
      const next = ahead + by * 7 * DAY_MS;
      if (next <= chart.lastAt) {
        setAhead(null);
        setActive(lastIndex);
      } else if (chart.roadAhead !== null) setAhead(Math.min(next, chart.roadAhead.until));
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
      ? 'Courbe de poids'
      : `Courbe de poids, ${picked.spoken}. Poids moyen ${formatKg(chart.last.smoothedKg)} kilos, ${formatKg(chart.last.smoothedKg - chart.shown[0].smoothedKg, true)} kilos depuis le ${formatDay(chart.shown[0].date)}.`;
  const reached = progress.milestones.filter((step) => step.reachedOn !== null);
  const fresh = reached.at(-1);
  const next = progress.milestones.find((step) => step.reachedOn === null);
  const share =
    target === null || smoothed === null
      ? 0
      : Math.min(1, Math.max(0, (target.startKg - smoothed) / (target.startKg - target.kg)));

  const tint = theme.color.accent;
  // Rounded as it is shown: a delta that reads 0,0 kg is no progress at all.
  const moved = target === null || smoothed === null ? 0 : Math.round((smoothed - target.startKg) * 10) / 10;
  const today = progress.month[progress.month.length - 1].date;
  // A day-old account has no fortnight to count yet.
  const counting = time(today) - time(progress.startedOn) >= 2 * DAY_MS;
  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous' } as const;
  const lastX = chart === null ? 0 : chart.x(chart.lastAt);
  const freshLine =
    fresh !== undefined && fresh.reachedOn !== null && time(today) - time(fresh.reachedOn) <= FRESH_MILESTONE_DAYS * DAY_MS
      ? `${fresh.kg}\u00a0kg passé le ${formatDay(fresh.reachedOn)}. `
      : '';

  return (
    <View>
      <View style={[card, { paddingTop: 14, paddingHorizontal: 16, overflow: 'hidden' }]}>
        {road.length > 0 && periods.length > 1 && (
          <View style={{ marginBottom: 12 }}>
            <Segmented
              options={periods.map((option) => ({
                key: option.days,
                label: option.label,
                accessibilityLabel: option.days === null ? 'Courbe depuis le début' : `Courbe sur ${option.spoken}`,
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

        {current !== null && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
            <View
              accessible
              accessibilityLabel={`${trend === null ? 'Ta pesée' : "Poids moyen, sans les variations d'eau,"} ${formatKg(trend?.kg ?? current)} kilos`}
            >
              <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>{trend === null ? 'Ta pesée' : 'Poids moyen'}</Text>
              <Text style={[theme.text.figureLarge, { color: theme.color.ink }]}>
                {formatKg(trend?.kg ?? current)}
                <Text style={[theme.text.label, { color: theme.color.inkSecondary }]}> kg</Text>
              </Text>
            </View>
            {lastWeighIn !== null && (
              <Text style={[theme.text.caption, { paddingBottom: 6, textAlign: 'right', color: theme.color.inkSecondary }]}>
                {trend === null || progress.latestKg === null
                  ? `Pesée du ${formatShortDay(lastWeighIn)}`
                  : `Pesée du ${formatShortDay(lastWeighIn)}\n${formatKg(progress.latestKg)}\u00a0kg`}
              </Text>
            )}
          </View>
        )}

        {/* One reading draws no curve: the headline below says how many are still missing. */}
        {road.length > 1 && (
          <View style={{ marginTop: 8 }}>
            <Text style={[theme.text.meta, { minHeight: 18, color: theme.color.inkSecondary }]}>
              {aheadDate !== null && ahead !== null
                ? `${formatShortDay(aheadDate)} · prévu ${formatKg(predicted(ahead))}`
                : touched === null
                  ? ''
                  : `${formatShortDay(touched.date)} · pesée ${formatKg(touched.kg)} · moyenne ${formatKg(touched.smoothedKg)}`}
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
                    ? `${formatDay(aheadDate)}, prévu ${formatKg(predicted(ahead))} kilos`
                    : touched === null
                      ? undefined
                      : `${formatDay(touched.date)}, pesée ${formatKg(touched.kg)} kilos, poids moyen ${formatKg(touched.smoothedKg)} kilos`,
              }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
              style={{ height: CHART_HEIGHT }}
            >
              {chart !== null && (
                <Svg width={width} height={CHART_HEIGHT}>
                  <Defs>
                    <ClipPath id="plot">
                      <Rect x={0} y={0} width={width} height={CHART_HEIGHT} />
                    </ClipPath>
                  </Defs>
                  <G clipPath="url(#plot)">
                    {target !== null && projection !== null && (
                      <>
                        <Line x1={0} x2={width} y1={chart.y(target.kg)} y2={chart.y(target.kg)} stroke={theme.color.inkSecondary} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="2 4" />
                        <SvgText x={0} y={Math.max(11, chart.y(target.kg) - 5)} fill={theme.color.inkSecondary} fontSize={11} fontWeight="600">
                          {`${formatTargetKg(target.kg)}\u00a0kg`}
                        </SvgText>
                        {/* How uncertain the arrival is: the fan between the earliest and the latest day. */}
                        <Polygon
                          points={[
                            `${lastX},${chart.y(chart.last.smoothedKg)}`,
                            `${chart.x(time(projection.earliest))},${chart.y(target.kg)}`,
                            `${projection.latest === null ? width * 2 : chart.x(time(projection.latest))},${chart.y(target.kg)}`,
                          ].join(' ')}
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
                        <Circle cx={chart.x(time(projection.onDate))} cy={chart.y(target.kg)} r={3.5} fill={theme.color.card} stroke={tint} strokeWidth={2} />
                      </>
                    )}
                    {chart.shown.map((point) => (
                      <Circle key={point.date} cx={chart.x(time(point.date))} cy={chart.y(point.kg)} r={2.2} fill={tint} fillOpacity={0.4} />
                    ))}
                    <Polyline
                      points={chart.shown.map((point) => `${chart.x(time(point.date))},${chart.y(point.smoothedKg)}`).join(' ')}
                      fill="none"
                      stroke={tint}
                      strokeWidth={2.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {touched === null && ahead === null && (
                      <Circle cx={lastX} cy={chart.y(chart.last.smoothedKg)} r={5} fill={tint} stroke={theme.color.card} strokeWidth={2.5} />
                    )}
                    {ahead !== null && (
                      <>
                        <Line x1={chart.x(ahead)} x2={chart.x(ahead)} y1={0} y2={CHART_HEIGHT} stroke={theme.color.inkTertiary} strokeWidth={1} />
                        <Circle cx={chart.x(ahead)} cy={chart.y(predicted(ahead))} r={4} fill={theme.color.card} stroke={tint} strokeWidth={2} />
                      </>
                    )}
                    {touched !== null && (
                      <>
                        <Line x1={chart.x(time(touched.date))} x2={chart.x(time(touched.date))} y1={0} y2={CHART_HEIGHT} stroke={theme.color.inkTertiary} strokeWidth={1} />
                        <Circle cx={chart.x(time(touched.date))} cy={chart.y(touched.smoothedKg)} r={4} fill={tint} />
                      </>
                    )}
                  </G>
                </Svg>
              )}
            </View>
            {chart !== null && (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 16, marginTop: 4 }}>
                <Text style={[theme.text.caption, { position: 'absolute', left: 0, fontSize: 11, lineHeight: 16, color: theme.color.inkSecondary }]}>
                  {formatShortDay(chart.shown[0].date)}
                </Text>
                {chart.roadAhead !== null && lastX > 60 && lastX < width - 60 && (
                  <Text style={[theme.text.caption, { position: 'absolute', left: lastX - 40, width: 80, textAlign: 'center', fontSize: 11, lineHeight: 16, color: theme.color.inkSecondary }]}>
                    {formatShortDay(chart.last.date)}
                  </Text>
                )}
                {chart.to > chart.from && (
                  <Text style={[theme.text.caption, { position: 'absolute', right: 0, fontSize: 11, lineHeight: 16, color: theme.color.inkSecondary }]}>
                    {formatShortDay(new Date(chart.to).toISOString().slice(0, 10))}
                  </Text>
                )}
              </View>
            )}
            {!scrubbed && (
              <Text style={[theme.text.caption, { marginTop: 6, color: theme.color.inkSecondary }]}>
                Glisse le doigt sur la courbe pour voir chaque pesée.
              </Text>
            )}
          </View>
        )}

        <View
          style={{
            marginTop: 12,
            marginHorizontal: -16,
            paddingHorizontal: 16,
            paddingTop: 11,
            paddingBottom: 13,
            borderTopWidth: current === null && road.length === 0 ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          }}
        >
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>{headline.title}</Text>
          {headline.line !== null &&
            (progress.projection === null && progress.noProjection === 'reached' ? (
              <Tap onPress={() => router.push('/settings/profile')} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={[theme.text.meta, { color: theme.color.accentText }]}>{headline.line}</Text>
              </Tap>
            ) : (
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{headline.line}</Text>
            ))}
        </View>
      </View>

      {target !== null && (
        <View style={[card, { marginTop: 12, overflow: 'hidden' }]}>
          <Pressable
            onPress={() => router.push('/settings/profile')}
            accessibilityRole="button"
            accessibilityLabel={`Poids visé ${formatTargetKg(target.kg)} kilos`}
            accessibilityHint="Ouvre ton profil pour le changer"
            style={({ pressed }) => [
              { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 },
              pressed && { backgroundColor: theme.color.surface },
            ]}
          >
            <View style={{ width: 30, height: 30, borderRadius: 7, borderCurve: 'continuous', backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="scale" size={17} weight="semibold" color={theme.color.onPrimary} fill={theme.color.onPrimary} />
            </View>
            <View
              style={{
                flex: 1,
                minHeight: 48,
                paddingRight: 16,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderBottomWidth: current !== null && smoothed !== null ? StyleSheet.hairlineWidth : 0,
                borderBottomColor: theme.color.line,
              }}
            >
              <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Poids visé</Text>
              <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{`${formatTargetKg(target.kg)}\u00a0kg`}</Text>
              <Icon name="chevron" size={14} weight="bold" color={theme.color.inkTertiary} />
            </View>
          </Pressable>

          {current !== null && smoothed !== null && (
            <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 6 }}>
              <View
                accessible
                accessibilityLabel={
                  moved === 0
                    ? `Le chemin\u00a0: ${formatTargetKg(target.startKg)} kilos au départ, ${formatTargetKg(target.kg)} kilos visés.`
                    : `Le chemin\u00a0: ${formatKg(moved, true)} kilos depuis ${formatTargetKg(target.startKg)} kilos au départ, ${formatTargetKg(target.kg)} kilos visés.`
                }
                style={{ gap: 6 }}
              >
                <Text style={[theme.text.meta, { color: theme.color.ink }]}>Le chemin</Text>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.color.surface, overflow: 'hidden' }}>
                  {share > 0 && <View style={{ width: `${share * 100}%`, height: '100%', borderRadius: 4, backgroundColor: tint }} />}
                  {progress.milestones.map((step) => (
                    <View
                      key={step.kg}
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        width: 2,
                        left: `${((target.startKg - step.kg) / (target.startKg - target.kg)) * 100}%`,
                        backgroundColor: theme.color.card,
                      }}
                    />
                  ))}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{`${formatTargetKg(target.startKg)}\u00a0kg au départ`}</Text>
                  {moved !== 0 && <Text style={[theme.text.meta, { color: theme.color.ink }]}>{`${formatKg(moved, true)}\u00a0kg`}</Text>}
                  <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{`${formatTargetKg(target.kg)}\u00a0kg visés`}</Text>
                </View>
              </View>
              {next !== undefined && moved !== 0 && (
                <Text style={[theme.text.caption, { color: theme.color.inkOnSurface }]}>
                  {(target.kg < target.startKg ? current <= next.kg : current >= next.kg)
                    ? `Ta pesée a passé ${next.kg}\u00a0kg, ta moyenne va suivre.`
                    : `Prochain palier\u00a0: ${next.kg}\u00a0kg, encore ${formatKg(Math.abs(smoothed - next.kg))}\u00a0kg.`}
                </Text>
              )}
            </View>
          )}
        </View>
      )}

      {(freshLine.length > 0 || counting) && (
        <Text style={[theme.text.caption, { marginTop: 6, paddingHorizontal: 16, color: theme.color.inkSecondary }]}>
          {freshLine.length > 0 && <Text style={{ ...theme.font.bodyHeavy, color: theme.color.positiveText }}>{freshLine}</Text>}
          {!counting
            ? ''
            : progress.consistency.logged === 0
              ? `Aucun jour noté sur ${progress.consistency.of}`
              : `${progress.consistency.logged} ${progress.consistency.logged > 1 ? 'jours notés' : 'jour noté'} sur ${progress.consistency.of}`}
        </Text>
      )}

      <WeighIns onWeighed={onWeighed} />
    </View>
  );
});

/** What the top of the screen says under the weight, for each way the road can stand. */
function describe(progress: Progress): { title: string; line: string | null } {
  const { trend, target, projection } = progress;
  const pace = trend === null ? null : `${formatKg(trend.ratePerWeekKg, true)}\u00a0kg par semaine`;

  if (projection !== null && target !== null) {
    return {
      title: `${formatTargetKg(target.kg)}\u00a0kg ${formatArrival(projection)}`,
      line: pace === null ? null : `à ton rythme actuel (${pace})`,
    };
  }

  switch (progress.noProjection) {
    case 'few_weights': {
      const missing = progress.weighInsMissing;
      return {
        title: `Encore ${missing} pesée${missing > 1 ? 's' : ''} pour tracer ta route`,
        line: 'Une date arrive avec quelques matins de plus.',
      };
    }
    case 'reached':
      return { title: 'Poids visé atteint', line: 'Passer en maintien' };
    case 'plateau':
      return {
        title: "Un plateau, pour l'instant",
        line: "C'est normal, l'eau masque souvent la perte.",
      };
    case 'wrong_way':
      return {
        title: `Ton poids ${trend!.ratePerWeekKg > 0 ? 'remonte' : 'descend'} de ${formatKg(Math.abs(trend!.ratePerWeekKg))}\u00a0kg par semaine`,
        line: 'Ça se corrige, regarde «\u00a0Pourquoi\u00a0» plus bas.',
      };
    case 'too_far':
      return { title: 'Pas avant deux ans à ce rythme', line: pace };
    default:
      if (progress.latestKg === null) {
        return { title: 'Pas encore de pesée', line: 'Note-la ci-dessous pour dessiner ta courbe.' };
      }
      return {
        title: 'Stable',
        line: trend !== null && Math.abs(trend.ratePerWeekKg) >= 0.1 ? `Ton poids dérive de ${pace}.` : 'Ton poids tient, comme prévu.',
      };
  }
}
