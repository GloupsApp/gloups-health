import { Tap } from '@/components/Tap';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { BottomSheet } from '@/components/BottomSheet';
import { Eyebrow } from '@/components/Eyebrow';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import type { Meal, MealType } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatMealType, formatTime } from '@/lib/format';

/** What VoiceOver says for each moment. */
const SLOTS: { type: MealType; spoken: string }[] = [
  { type: 'breakfast', spoken: 'Petit-déj' },
  { type: 'lunch', spoken: 'Déjeuner' },
  { type: 'dinner', spoken: 'Dîner' },
  { type: 'snack', spoken: 'Collation' },
];

/** A meal forgotten is noted the next day, rarely later. */
const DAYS: { label: string; ago: number }[] = [
  { label: "Aujourd'hui", ago: 0 },
  { label: 'Hier', ago: 1 },
  { label: 'Avant-hier', ago: 2 },
];

/** The hours a meal is usually noted at: now, and the two it takes to get to a phone. */
const SHORTCUTS: { label: string; ago: number }[] = [
  { label: 'Maintenant', ago: 0 },
  { label: 'Il y a 1\u00a0h', ago: 60 },
  { label: 'Il y a 2\u00a0h', ago: 120 },
];

/** An iOS segmented control; `chosen` is -1 when the segments are actions rather than a choice. */
function Segments({
  items,
  chosen,
  onPick,
}: {
  items: { label: string; accessibilityLabel: string }[];
  chosen: number;
  onPick: (index: number) => void;
}) {
  const theme = useTheme();

  return (
    <View style={{ flexDirection: 'row', backgroundColor: theme.color.track, borderRadius: 12, padding: 2 }}>
      {items.map((item, index) => {
        const active = index === chosen;
        return (
          <Tap
            key={item.label}
            disabled={active}
            dim={false}
            onPress={() => onPick(index)}
            accessibilityLabel={item.accessibilityLabel}
            accessibilityState={chosen === -1 ? undefined : { selected: active }}
            style={[
              { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
              active && {
                backgroundColor: theme.color.card,
                shadowColor: '#000000',
                shadowOpacity: 0.12,
                shadowRadius: 3,
                shadowOffset: { width: 0, height: 1 },
              },
            ]}
          >
            <Text style={[theme.text.meta, { ...(active ? theme.font.bodyHeavy : theme.font.bodyBold), color: theme.color.ink }]}>
              {item.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

/**
 * Where the meal sits in the day: which moment, and at what hour. One chip on
 * the meal itself, since the moment is read from the food and is usually
 * right; everything that changes it lives in the sheet behind it.
 */
export function MealMoment({
  meal,
  onMealType,
  onTime,
  floating = false,
}: {
  meal: Meal;
  onMealType?: (type: MealType) => void;
  onTime?: (eatenAt: Date) => void;
  /** Laid over a photo: the chip is glass instead of a fill. */
  floating?: boolean;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  const eatenAt = new Date(meal.eatenAt);
  const editable = onMealType !== undefined || onTime !== undefined;

  const at = (hours: number, minutes: number) => {
    const moved = new Date(meal.eatenAt);
    moved.setHours(hours, minutes, 0, 0);
    return moved;
  };

  // The hour is kept: a lunch forgotten yesterday was still eaten at lunchtime.
  const onDay = (ago: number) => {
    const moved = new Date(Date.now());
    moved.setDate(moved.getDate() - ago);
    moved.setHours(eatenAt.getHours(), eatenAt.getMinutes(), 0, 0);
    return moved;
  };

  const pastDay = DAYS.find((day) => day.ago > 0 && onDay(day.ago).toDateString() === eatenAt.toDateString());
  const label = `${formatMealType(meal.mealType)} · ${pastDay === undefined ? '' : `${pastDay.label.toLowerCase()} `}${formatTime(eatenAt)}`;
  const ink = floating ? theme.color.ink : theme.color.inkOnSurface;
  const chip = (
    <>
      <Icon name="clock" size={14} weight="light" color={ink} />
      <Text style={[theme.text.meta, { color: ink }]}>{label}</Text>
      {editable && <Icon name="chevronDown" size={11} weight="bold" color={ink} />}
    </>
  );
  const chipStyle = { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 13, borderRadius: theme.radius.pill } as const;

  return (
    <View>
      <Tap
        disabled={!editable}
        dim={false}
        onPress={() => setOpen(true)}
        accessibilityLabel={editable ? `${label}, changer le moment` : label}
        hitSlop={4}
        style={{ alignSelf: 'flex-start' }}
      >
        {floating ? (
          <Glass interactive style={chipStyle}>{chip}</Glass>
        ) : (
          <View style={[chipStyle, { backgroundColor: theme.color.surface }]}>{chip}</View>
        )}
      </Tap>

      <BottomSheet visible={open} onClose={() => setOpen(false)} background={theme.color.background} gap={8} title="Moment du repas">
        <Eyebrow style={{ marginHorizontal: theme.space.lg }}>Quel moment</Eyebrow>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SLOTS.map(({ type, spoken }) => {
            const active = type === meal.mealType;

            return (
              <Tap
                key={type}
                disabled={onMealType === undefined || active}
                dim={!active}
                onPress={() => {
                  onMealType?.(type);
                  setOpen(false);
                }}
                accessibilityLabel={active ? `${spoken}, c'est le moment retenu` : `Ranger en ${spoken}`}
                accessibilityState={{ selected: active }}
                style={{
                  width: '48%',
                  flexGrow: 1,
                  minHeight: 48,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 14,
                  borderRadius: 16,
                  backgroundColor: theme.color.card,
                  borderWidth: 2,
                  borderColor: active ? theme.color.accent : theme.color.card,
                }}
              >
                <Text style={[theme.text.label, { ...(active ? theme.font.bodyHeavy : theme.font.bodyBold), color: theme.color.ink }]}>
                  {formatMealType(type)}
                </Text>
                {active && <Icon name="check" size={15} weight="bold" color={theme.color.accentText} />}
              </Tap>
            );
          })}
        </View>

        {onTime !== undefined && (
          <>
            <Eyebrow style={{ marginTop: theme.space.md, marginHorizontal: theme.space.lg }}>Quel jour</Eyebrow>
            <Segments
              items={DAYS.map((day) => ({
                label: day.label,
                accessibilityLabel:
                  onDay(day.ago).toDateString() === eatenAt.toDateString()
                    ? `${day.label}, c'est le jour retenu`
                    : `Noter ce repas ${day.label.toLowerCase()}`,
              }))}
              chosen={DAYS.findIndex((day) => onDay(day.ago).toDateString() === eatenAt.toDateString())}
              onPick={(index) => onTime(onDay(DAYS[index].ago))}
            />

            <Eyebrow style={{ marginTop: theme.space.md, marginHorizontal: theme.space.lg }}>À quelle heure</Eyebrow>
            <View style={{ backgroundColor: theme.color.card, borderRadius: 20, padding: 8, gap: 4 }}>
              <Segments
                items={SHORTCUTS.map((shortcut) => ({
                  label: shortcut.label,
                  accessibilityLabel: `Noter ce repas ${shortcut.label.toLowerCase()}`,
                }))}
                chosen={-1}
                onPick={(index) => onTime(new Date(Date.now() - SHORTCUTS[index].ago * 60_000))}
              />
              <View style={{ alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line, marginTop: 4 }}>
                <DateTimePicker
                  value={eatenAt}
                  mode="time"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  locale="fr-FR"
                  themeVariant={theme.mode}
                  onChange={(_, picked) => {
                    if (picked !== undefined) onTime(at(picked.getHours(), picked.getMinutes()));
                  }}
                  // The wheel sizes itself around its two columns; stretched, it
                  // parks them off to one side of the sheet.
                  style={{ height: 168, width: 240 }}
                />
              </View>
            </View>
          </>
        )}
      </BottomSheet>
    </View>
  );
}
