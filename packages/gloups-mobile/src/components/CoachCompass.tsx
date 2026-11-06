import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { leverWeek, mondayOf, type Lever, type LeverDay, type Progress } from '@gloups/contracts';
import { BottomSheet } from '@/components/BottomSheet';
import { Eyebrow } from '@/components/Eyebrow';
import { Tap } from '@/components/Tap';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme/useTheme';
import { formatKg } from '@/lib/progress-format';

/** Below this, the weekend and the week are the same week. */
const WEEKEND_GAP_SHOWN = 100;
const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const WEEKDAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const DAY_STATE: Record<LeverDay, string> = { kept: 'tenu', missed: 'pas tenu', ahead: 'à venir' };

function isWeekend(date: string): boolean {
  const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** Kept is filled with the tint, missed filled grey, a day still to come only outlined. */
function Dot({ day, size, today }: { day: LeverDay; size: number; today: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: day === 'kept' ? theme.color.accent : day === 'missed' ? theme.color.line : 'transparent',
        borderWidth: day === 'ahead' ? 1.5 : 0,
        borderColor: theme.color.line,
        outlineWidth: today ? 1.5 : 0,
        outlineOffset: 2,
        outlineColor: theme.color.accent,
      }}
    />
  );
}

/**
 * The one thing pinned above the coach's thread: this week's challenge and the
 * days it was kept. A tap opens the week day by day, the figures behind it
 * and two questions ready to send.
 */
export const CoachCompass = memo(function CoachCompass({
  progress,
  lever,
  today,
  onAsk,
}: {
  progress: Progress | null;
  lever: Lever | null;
  today: string;
  onAsk: (text: string) => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  const facts = useMemo(() => {
    if (progress === null) return null;
    const tiles: { value: string; label: string }[] = [];
    if (progress.trend !== null) tiles.push({ value: `${formatKg(progress.trend.ratePerWeekKg, true)} kg`, label: 'par semaine' });
    // A day-old account has no fortnight to count yet.
    if (Date.parse(today) - Date.parse(progress.startedOn) >= 2 * 86_400_000) {
      tiles.push({
        value: `${progress.consistency.logged} sur ${progress.consistency.of}`,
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
      if (Math.abs(gap) >= WEEKEND_GAP_SHOWN) weekendGap = `${gap > 0 ? '+' : '−'}${Math.abs(gap)} cal par jour`;
    }
    return { tiles, weekendGap };
  }, [progress, today]);

  const week = useMemo(() => {
    if (lever === null || lever.weekOf !== mondayOf(today)) return null;
    return leverWeek(lever, progress?.month ?? [], today);
  }, [lever, progress, today]);

  if (facts === null && lever === null) return null;

  let kept = 0;
  let passed = 0;
  for (const day of week ?? []) {
    if (day === 'kept') kept += 1;
    if (day !== 'ahead') passed += 1;
  }
  const todayIndex = Math.round((Date.parse(today) - Date.parse(mondayOf(today))) / 86_400_000);
  const title = week !== null ? lever!.title : 'Pas encore de défi cette semaine';
  const ask =
    week !== null
      ? { label: 'Faire le point sur mon défi', text: 'Comment je tiens mon défi de la semaine ? On ajuste ?' }
      : lever !== null
        ? { label: 'Choisir le défi de la semaine', text: `On garde "${lever.title}" comme défi cette semaine, ou on change ?` }
        : { label: 'Choisir un défi avec le coach', text: 'Propose-moi un défi à tenir cette semaine.' };
  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.tile } as const;

  return (
    <>
      <Tap
        onPress={() => setOpen(true)}
        dim={false}
        accessibilityLabel={`Défi de la semaine : ${title}${week !== null ? `, tenu ${kept} ${kept > 1 ? 'jours' : 'jour'} sur 7` : ''}`}
        accessibilityHint="Ouvre le détail du défi"
        style={{
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          paddingLeft: theme.space.lg,
          paddingRight: 12,
          paddingVertical: 10,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={[theme.text.caption, { fontSize: 12, textTransform: 'uppercase', color: theme.color.inkSecondary }]}>Défi de la semaine</Text>
          <Text numberOfLines={1} style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>
            {title}
          </Text>
          {week !== null && (
            <View style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
              {week.map((day, index) => (
                <Dot key={index} day={day} size={9} today={false} />
              ))}
            </View>
          )}
        </View>
        <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
      </Tap>

      <BottomSheet visible={open} onClose={() => setOpen(false)} background={theme.color.background} title="Défi de la semaine">
        <View style={{ gap: 2 }}>
          <Text style={[theme.text.bodyStrong, { fontSize: 20, color: theme.color.ink }]}>{title}</Text>
          {week !== null && passed > 0 && (
            <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
              {`Tenu ${kept} ${kept > 1 ? 'jours' : 'jour'} sur ${passed} jusqu'ici.`}
            </Text>
          )}
        </View>

        {week !== null && (
          <View style={{ flexDirection: 'row', backgroundColor: theme.color.card, borderRadius: theme.radius.card, paddingVertical: 12, paddingHorizontal: 6 }}>
            {week.map((day, index) => (
              <View
                key={index}
                accessible
                accessibilityLabel={`${WEEKDAY_NAMES[index]}, ${DAY_STATE[day]}${index === todayIndex ? ", aujourd'hui" : ''}`}
                style={{ flex: 1, alignItems: 'center', gap: 4 }}
              >
                <Dot day={day} size={22} today={index === todayIndex} />
                <Text style={[theme.text.caption, { fontSize: 11, ...theme.font.bodyHeavy, color: theme.color.inkSecondary }]}>{WEEKDAYS[index]}</Text>
              </View>
            ))}
          </View>
        )}

        {facts !== null && (facts.tiles.length > 0 || facts.weekendGap !== null) && (
          <View style={{ gap: 6 }}>
            <Eyebrow style={{ marginHorizontal: theme.space.lg }}>Ces dernières semaines</Eyebrow>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {facts.tiles.map((tile) => (
                <View key={tile.label} accessible accessibilityLabel={`${tile.value} ${tile.label}`} style={[card, { flex: 1, paddingHorizontal: 12, paddingVertical: 9 }]}>
                  <Text style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>{tile.value}</Text>
                  <Text style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>{tile.label}</Text>
                </View>
              ))}
            </View>
            {facts.weekendGap !== null && (
              <View
                accessible
                accessibilityLabel={`Le week-end, ${facts.weekendGap}`}
                style={[card, { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 9 }]}
              >
                <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>Le week-end</Text>
                <Text style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>{facts.weekendGap}</Text>
              </View>
            )}
          </View>
        )}

        <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' }}>
          {[ask, { label: 'Je suis sur la bonne voie ?', text: 'Je suis sur la bonne voie pour mon objectif ?' }].map((action, index) => (
            <Tap
              key={action.label}
              dim={false}
              onPress={() => {
                setOpen(false);
                onAsk(action.text);
              }}
              style={{
                minHeight: 46,
                justifyContent: 'center',
                marginLeft: theme.space.lg,
                paddingRight: theme.space.lg,
                borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: theme.color.line,
              }}
            >
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>{action.label}</Text>
            </Tap>
          ))}
        </View>
      </BottomSheet>
    </>
  );
});
