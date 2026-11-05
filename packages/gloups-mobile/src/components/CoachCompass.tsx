import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { leverWeek, mondayOf, type Lever, type Progress } from '@gloups/contracts';
import { Tap } from '@/components/Tap';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme/useTheme';
import { formatArrival, formatKg, formatTargetKg } from '@/lib/progress-format';

/** Below this, the weekend and the week are the same week. */
const WEEKEND_GAP_SHOWN = 100;
const RING = 34;
const RING_R = 14;
const RING_C = 2 * Math.PI * RING_R;

function isWeekend(date: string): boolean {
  const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** Where the road leads, in one line. */
function capLine(progress: Progress): string {
  const target = progress.target;
  if (target === null) {
    const kg = progress.trend?.kg ?? progress.latestKg;
    return kg === null ? 'Maintenir ton poids' : `Maintien autour de ${formatKg(kg)}\u00a0kg`;
  }
  const goal = `${formatTargetKg(target.kg)}\u00a0kg`;
  if (progress.projection !== null) return `${goal} ${formatArrival(progress.projection)}`;
  switch (progress.noProjection) {
    case 'reached':
      return `${goal} atteints`;
    case 'few_weights':
      return `${goal} visés, ${progress.weighInsMissing} ${progress.weighInsMissing > 1 ? 'pesées' : 'pesée'} de plus pour une date`;
    case 'plateau':
      return `${goal} visés, plateau en ce moment`;
    case 'wrong_way':
      return `${goal} visés, ton poids repart`;
    case 'too_far':
      return `${goal} visés, plus de deux ans à ce rythme`;
    default:
      return `${goal} visés`;
  }
}

/**
 * The long view at the top of the coach: where the road leads, and the one
 * habit worked on this week, kept or not day by day. Folded, it is one compact
 * card; open, the figures behind it and a way to talk about them.
 */
export const CoachCompass = memo(function CoachCompass({
  progress,
  lever,
  today,
  onAsk,
  foldable = true,
}: {
  progress: Progress | null;
  lever: Lever | null;
  today: string;
  onAsk: (text: string) => void;
  /** False shows it open for good, as on an empty thread. */
  foldable?: boolean;
}) {
  const theme = useTheme();
  const [unfolded, setUnfolded] = useState(false);
  const open = !foldable || unfolded;

  const facts = useMemo(() => {
    if (progress === null) return null;
    const tiles: { value: string; label: string }[] = [];
    if (progress.trend !== null) tiles.push({ value: `${formatKg(progress.trend.ratePerWeekKg, true)}\u00a0kg`, label: 'par semaine' });
    // A day-old account has no fortnight to count yet.
    if (Date.parse(today) - Date.parse(progress.startedOn) >= 2 * 86_400_000) {
      tiles.push({
        value: `${progress.consistency.logged}\u00a0sur\u00a0${progress.consistency.of}`,
        label: progress.consistency.logged > 1 ? 'jours notés' : 'jour noté',
      });
    }

    // Four finished weeks: the weekend's gap to the daily objective against the week's.
    let weekendGap: string | null = null;
    const counted = progress.month.slice(-29, -1).filter((day) => day.logged && day.complete);
    const weekend = counted.filter((day) => isWeekend(day.date));
    const weekdays = counted.filter((day) => !isWeekend(day.date));
    if (weekend.length >= 2 && weekdays.length >= 4) {
      let over = 0;
      for (const day of weekend) over += day.consumedKcal - day.budgetKcal;
      let under = 0;
      for (const day of weekdays) under += day.consumedKcal - day.budgetKcal;
      const gap = Math.round(over / weekend.length - under / weekdays.length);
      if (Math.abs(gap) >= WEEKEND_GAP_SHOWN) weekendGap = `${gap > 0 ? '+' : '−'}${Math.abs(gap)}\u00a0cal par jour`;
    }

    // The share of the road already walked, from the start weight to the target.
    const target = progress.target;
    const now = progress.trend?.kg ?? progress.latestKg;
    const done =
      target === null || now === null || target.startKg === target.kg
        ? null
        : Math.max(0, Math.min(1, (target.startKg - now) / (target.startKg - target.kg)));
    return { cap: capLine(progress), tiles, weekendGap, done };
  }, [progress, today]);

  const week = useMemo(() => {
    if (lever === null || lever.weekOf !== mondayOf(today)) return null;
    return leverWeek(lever, progress?.month ?? [], today);
  }, [lever, progress, today]);

  if (facts === null && lever === null) return null;

  const kept = week === null ? 0 : week.filter((day) => day === 'kept').length;
  const leverText =
    week !== null
      ? `Ton défi de la semaine\u00a0: ${lever!.title} (${kept} ${kept === 1 ? 'jour' : 'jours'} sur 7)`
      : 'Pas encore de défi cette semaine';
  const ask =
    week !== null
      ? { label: 'Faire le point sur mon défi', text: 'Comment je tiens mon défi de la semaine\u202f? On ajuste\u202f?' }
      : lever !== null
        ? { label: 'Choisir le défi de la semaine', text: `On garde "${lever.title}" comme défi cette semaine, ou on change\u202f?` }
        : { label: 'Choisir un défi avec le coach', text: 'Propose-moi un défi à tenir cette semaine.' };

  const summary = (
    <>
      {facts !== null && facts.done !== null && (
        <Svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`}>
          <Circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" stroke={theme.color.track} strokeWidth={5} />
          {/* A zero-length arc still draws its round cap as a lone dot. */}
          {facts.done >= 0.01 && (
            <Circle
              cx={RING / 2}
              cy={RING / 2}
              r={RING_R}
              fill="none"
              stroke={theme.color.accent}
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={`${facts.done * RING_C} ${RING_C}`}
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            />
          )}
        </Svg>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={open ? undefined : 1} style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>
          {facts?.cap ?? lever?.title ?? ''}
        </Text>
        <Text numberOfLines={open ? undefined : 2} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {leverText}
        </Text>
        {week !== null && (
          <View style={{ flexDirection: 'row', gap: 3, marginTop: 4 }}>
            {week.map((day, index) => (
              <View
                key={index}
                style={{
                  width: 16,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: day === 'kept' ? theme.color.accent : day === 'missed' ? theme.color.line : theme.color.track,
                }}
              />
            ))}
          </View>
        )}
      </View>
    </>
  );

  return (
    <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' }}>
      {foldable ? (
        <Tap
          onPress={() => setUnfolded((was) => !was)}
          dim={false}
          accessibilityLabel={`${facts === null ? '' : `Ton chemin\u00a0: ${facts.cap}. `}${leverText}`}
          accessibilityHint={open ? 'Replie le détail' : 'Déplie le détail'}
          accessibilityState={{ expanded: open }}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: theme.space.lg, paddingVertical: 10 }}
        >
          {summary}
          <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
            <Icon name="chevronDown" size={14} weight="bold" color={theme.color.inkTertiary} />
          </View>
        </Tap>
      ) : (
        <View
          accessible
          accessibilityLabel={`${facts === null ? '' : `Ton chemin\u00a0: ${facts.cap}. `}${leverText}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: theme.space.lg, paddingTop: 14, paddingBottom: 10 }}
        >
          {summary}
        </View>
      )}

      {open && (
        <View style={{ paddingHorizontal: theme.space.lg, gap: 10 }}>
          {facts !== null && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {facts.tiles.map((tile) => (
                <View
                  key={tile.label}
                  accessible
                  accessibilityLabel={`${tile.value} ${tile.label}`}
                  style={{ flexGrow: 1, width: '45%', backgroundColor: theme.color.surface, borderRadius: theme.radius.tile, paddingHorizontal: 10, paddingVertical: 7 }}
                >
                  <Text style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>{tile.value}</Text>
                  <Text style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>{tile.label}</Text>
                </View>
              ))}
              {facts.weekendGap !== null && (
                <View
                  accessible
                  accessibilityLabel={`Le week-end, ${facts.weekendGap}`}
                  style={{ width: '100%', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', backgroundColor: theme.color.surface, borderRadius: theme.radius.tile, paddingHorizontal: 10, paddingVertical: 8 }}
                >
                  <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>Le week-end</Text>
                  <Text style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>{facts.weekendGap}</Text>
                </View>
              )}
            </View>
          )}
          <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line }}>
            {[{ label: 'Je suis sur la bonne voie\u202f?', text: 'Je suis sur la bonne voie pour mon objectif\u202f?' }, ask].map((action, index) => (
              <Tap
                key={action.label}
                dim={false}
                onPress={() => {
                  setUnfolded(false);
                  onAsk(action.text);
                }}
                style={{
                  minHeight: 44,
                  justifyContent: 'center',
                  borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.color.line,
                }}
              >
                <Text style={[theme.text.body, { color: theme.color.accentText }]}>{action.label}</Text>
              </Tap>
            ))}
          </View>
        </View>
      )}
    </View>
  );
});
