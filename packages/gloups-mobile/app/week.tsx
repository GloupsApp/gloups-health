import { Tap } from '@/components/Tap';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { mealTypeForHour, type BatchSlot, type MealType } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { useMeStore } from '@/store/me';
import { usePlannedStore } from '@/store/planned';
import { useShoppingStore } from '@/store/shopping';
import { useWeekStore } from '@/store/week';
import { useBatchStore } from '@/store/batch';
import { DAY_MOMENTS, weekDays } from '@/lib/planned';
import { formatKcal, formatMealType } from '@/lib/format';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { BottomBar } from '@/components/BottomBar';
import { Icon, type IconName } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { CookingLoader, CookingSkeleton } from '@/components/CookingLoader';
import { DishArt } from '@/components/DishArt';
import Animated from 'react-native-reanimated';
import { arrive } from '@/theme/motion';
import { COOKING_LEVELS, DIETS } from '@/lib/kitchen';

const COLUMN: Record<MealType, string> = { breakfast: 'Matin', lunch: 'Midi', dinner: 'Soir', snack: 'Dessert' };
/** As many meals as a batch session: past that, the answer takes too long to write. */
const MAX_SLOTS = 21;
/** About how long one meal of the week takes to write, for the bar to keep pace. */
const MEAL_MS = 8_000;
/** What a session can fill: a breakfast is never boxed. */
const BOX_MOMENTS: MealType[] = ['lunch', 'dinner', 'snack'];
/** The way the week was last cooked, kept on the phone so it opens the same next time. */
const CHOICES_KEY = 'gloups.weekChoices';

const MODES: { key: 'daily' | 'batch' | 'mixed'; label: string; detail: string; icon: IconName }[] = [
  { key: 'daily', label: 'Au jour le jour', detail: 'Un plat par repas', icon: 'forkKnife' },
  { key: 'batch', label: 'En une session', detail: 'Des boîtes', icon: 'box' },
  { key: 'mixed', label: 'Mélange', detail: 'Boîtes et frais', icon: 'split' },
];
const SHORT_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });
const INITIAL = new Intl.DateTimeFormat('fr-FR', { weekday: 'narrow' });

/** closed: behind the clock today, before the cooking day, or a breakfast in a box. */
type Cell = 'on' | 'off' | 'planned' | 'closed';

const SlotCell = memo(function SlotCell({
  slot,
  cell,
  boxed,
  label,
  onToggle,
}: {
  slot: string;
  cell: Cell;
  /** Filled by the session rather than cooked on the day. */
  boxed: boolean;
  label: string;
  onToggle: (slot: string) => void;
}) {
  const theme = useTheme();
  const on = cell === 'on';
  return (
    <Tap
      disabled={cell === 'planned' || cell === 'closed'}
      // A planned meal shows its word at full strength; a closed cell has its own fade.
      dim={false}
      onPress={() => onToggle(slot)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled: cell === 'planned' || cell === 'closed' }}
      accessibilityLabel={label}
      style={{ flex: 1, height: 44, alignItems: 'center', justifyContent: 'center', opacity: cell === 'closed' ? 0.3 : 1 }}
    >
      {cell === 'planned' ? (
        <View style={{ backgroundColor: theme.color.surface, borderRadius: theme.radius.pill, paddingHorizontal: 7, paddingVertical: 1 }}>
          <Text maxFontSizeMultiplier={1.2} style={[theme.text.caption, { fontSize: 12, lineHeight: 16, color: theme.color.inkSecondary }]}>
            prévu
          </Text>
        </View>
      ) : (
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: on ? theme.color.primaryFill : 'transparent',
            borderWidth: on ? 0 : 1.5,
            borderColor: theme.color.line,
          }}
        >
          {on && <Icon name={boxed ? 'box' : 'check'} size={boxed ? 12 : 13} weight="bold" color={theme.color.onPrimary} />}
        </View>
      )}
    </Tap>
  );
});

/** One row of a grouped choice: its symbol, its words, the tick when it is chosen. */
const ChoiceRow = memo(function ChoiceRow({
  label,
  detail,
  icon,
  on,
  multiple = false,
  first,
  onPress,
}: {
  label: string;
  detail?: string;
  icon?: IconName;
  on: boolean;
  multiple?: boolean;
  first: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={{ selected: on, checked: on }}
      accessibilityLabel={detail === undefined ? label : `${label}, ${detail}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
    >
      {icon !== undefined && (
        <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={17} color={theme.color.accentText} />
        </View>
      )}
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.md,
          minHeight: detail === undefined ? 44 : 60,
          paddingVertical: theme.space.sm,
          paddingRight: theme.space.lg,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>{label}</Text>
          {detail !== undefined && <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{detail}</Text>}
        </View>
        {on && <Icon name="check" size={17} weight="bold" color={theme.color.accentText} />}
      </View>
    </Tap>
  );
});

/**
 * The week in one question: tick the meals to plan, then cook them day by day
 * or in one batch session. Either way each meal or box is sized for its part
 * of its day. Day by day, the meals are planned as they are written; a
 * session is read over first, on the batch screen.
 */
export default function WeekScreen() {
  const theme = useTheme();
  const planned = usePlannedStore((state) => state.planned);
  const profile = useMeStore((state) => state.profile);
  const kitchen = useMeStore((state) => state.kitchen);
  const loadMe = useMeStore((state) => state.load);
  const loadShopping = useShoppingStore((state) => state.load);
  const { status, meals, asked } = useWeekStore(
    useShallow((state) => ({ status: state.status, meals: state.meals, asked: state.asked })),
  );
  const compose = useBatchStore((state) => state.compose);

  const days = useMemo(() => weekDays(), []);
  const [mode, setMode] = useState<(typeof MODES)[number]['key']>('daily');
  // Mixed: the lunches in boxes and the dinners fresh, the usual split.
  const [mixed, setMixed] = useState<MealType[]>(['lunch']);
  const [inBox, setInBox] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(CHOICES_KEY)
      .then((raw) => {
        if (raw === null) return;
        const saved = JSON.parse(raw) as { mode?: typeof mode; mixed?: MealType[]; inBox?: boolean };
        if (saved.mode !== undefined) setMode(saved.mode);
        if (saved.mixed !== undefined) setMixed(saved.mixed);
        if (saved.inBox !== undefined) setInBox(saved.inBox);
      })
      .catch(() => {
        // Nothing kept: the defaults stand.
      });
  }, []);

  const remember = (change: { mode?: typeof mode; mixed?: MealType[]; inBox?: boolean }) =>
    void AsyncStorage.setItem(CHOICES_KEY, JSON.stringify({ mode, mixed, inBox, ...change })).catch(() => {
      // Only a convenience: the next visit opens on the defaults.
    });
  const boxed = useMemo(() => (mode === 'daily' ? [] : mode === 'batch' ? BOX_MOMENTS : mixed), [mode, mixed]);
  // Sunday by default, the day most people have the two hours.
  const [cookDate, setCookDate] = useState(() => days[(7 - new Date().getDay()) % 7].date);
  const cells = useMemo(() => {
    // Today, the moments the clock has left behind cannot be planned any more.
    const now = mealTypeForHour(new Date().getHours());
    const past: MealType[] = now === 'lunch' ? ['breakfast'] : now === 'breakfast' ? [] : ['breakfast', 'lunch'];
    const map = new Map<string, Cell>();
    for (const [index, day] of days.entries()) {
      for (const mealType of DAY_MOMENTS) {
        const key = `${day.date}:${mealType}`;
        const closed =
          (index === 0 && past.includes(mealType)) ||
          (boxed.includes(mealType) && day.date < cookDate) ||
          (mode === 'batch' && mealType === 'breakfast');
        if (planned.some((meal) => meal.date === day.date && meal.mealType === mealType)) map.set(key, 'planned');
        else map.set(key, closed ? 'closed' : 'off');
      }
    }
    return map;
  }, [days, planned, mode, boxed, cookDate]);

  // Lunches and dinners by default, minus the meals usually gone without.
  const [picked, setPicked] = useState<Set<string>>(() => {
    const start = new Set<string>();
    for (const [key, cell] of cells) {
      const mealType = key.split(':')[1] as MealType;
      if (cell === 'off' && (mealType === 'lunch' || mealType === 'dinner') && !(profile?.skippedMoments ?? []).includes(mealType)) {
        start.add(key);
      }
    }
    return start;
  });

  useEffect(() => {
    useWeekStore.getState().reset();
    void loadMe();
  }, [loadMe]);

  useEffect(() => {
    if (status === 'done') void loadShopping();
  }, [status, loadShopping]);

  const toggle = useCallback(
    (key: string) =>
      setPicked((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );

  const slots = useMemo<BatchSlot[]>(
    () =>
      [...picked]
        .filter((key) => cells.get(key) === 'off')
        .map((key) => {
          const [date, mealType] = key.split(':');
          return { date, mealType: mealType as MealType };
        }),
    [picked, cells],
  );

  // Every slot asked for, its meal once written: the ones still cooking show as such.
  const byDay = useMemo(
    () =>
      days
        .map((day) => ({
          ...day,
          entries: DAY_MOMENTS.flatMap((mealType) => {
            const meal = meals.find((one) => one.date === day.date && one.mealType === mealType) ?? null;
            const waiting = status === 'writing' && asked.some((slot) => slot.date === day.date && slot.mealType === mealType);
            return meal !== null || waiting ? [{ mealType, meal }] : [];
          }),
        }))
        .filter((day) => day.entries.length > 0),
    [days, meals, asked, status],
  );

  const setup = status === 'idle' || status === 'error' || status === 'quota' || status === 'full';
  const boxSlots = slots.filter((slot) => boxed.includes(slot.mealType));
  const daySlots = slots.filter((slot) => !boxed.includes(slot.mealType));
  const noKitchen = kitchen.equipment.length === 0;
  const blocked =
    boxSlots.length > MAX_SLOTS ||
    daySlots.length > MAX_SLOTS ||
    (mode === 'daily'
      ? daySlots.length === 0
      : mode === 'batch'
        ? boxSlots.length < 2 || noKitchen
        : boxSlots.length < 2 || daySlots.length === 0 || noKitchen);

  const toBuy = useShoppingStore((state) => state.items.filter((item) => !item.checked).length);
  const short = useMemo(
    () => days.map((day) => ({ date: day.date, day: SHORT_DAY.format(new Date(`${day.date}T12:00:00`)), initial: INITIAL.format(new Date(`${day.date}T12:00:00`)) })),
    [days],
  );
  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous' } as const;
  const footer = [theme.text.caption, { color: theme.color.inkSecondary, paddingHorizontal: theme.space.lg }];
  const header = { paddingHorizontal: theme.space.lg };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{ paddingTop: theme.space.xs, paddingHorizontal: theme.space.screen, paddingBottom: 24, gap: theme.space.xl }}
      >
        <View style={{ gap: theme.space.xxs }}>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            {setup ? 'Préparer ma semaine' : 'Ta semaine'}
          </Text>
          {setup && (
            <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
              Chaque repas est calculé pour ta journée.
            </Text>
          )}
        </View>

        {setup && (
          <>
            {status !== 'idle' && (
              <Text accessibilityLiveRegion="polite" style={[theme.text.body, { color: theme.color.inkSecondary }]}>
                {status === 'quota'
                  ? 'Tes demandes de la semaine sont passées. Elles reviennent lundi.'
                  : status === 'full'
                    ? 'Ces journées sont déjà pleines\u00a0: il ne reste pas de quoi faire un repas.'
                    : "Ta semaine n'a pas pu se préparer. Réessaie, rien n'a été décompté."}
              </Text>
            )}

            <View accessibilityRole="radiogroup" style={[card, { overflow: 'hidden' }]}>
              {MODES.map((one, index) => (
                <ChoiceRow
                  key={one.key}
                  label={one.label}
                  detail={one.detail}
                  icon={one.icon}
                  on={mode === one.key}
                  first={index === 0}
                  onPress={() => {
                    setMode(one.key);
                    remember({ mode: one.key });
                  }}
                />
              ))}
            </View>

            {mode !== 'daily' && (
              <View style={{ gap: 6 }}>
                <Eyebrow style={header}>Je cuisine</Eyebrow>
                <View accessibilityRole="radiogroup" style={[card, { flexDirection: 'row', paddingHorizontal: theme.space.sm, paddingVertical: theme.space.xs }]}>
                  {days.map((day, index) => {
                    const on = day.date === cookDate;
                    return (
                      <Tap
                        key={day.date}
                        onPress={() => setCookDate(day.date)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, checked: on }}
                        accessibilityLabel={day.label}
                        style={{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? theme.color.primaryFill : theme.color.surface }}>
                          <Text maxFontSizeMultiplier={1.2} style={[theme.text.meta, { color: on ? theme.color.onPrimary : theme.color.ink }]}>
                            {short[index].initial.toUpperCase()}
                          </Text>
                        </View>
                      </Tap>
                    );
                  })}
                </View>
                <View style={[card, { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, minHeight: 50, paddingHorizontal: theme.space.lg, marginTop: theme.space.sm }]}>
                  <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Cuire dans les boîtes</Text>
                  <Switch
                    value={inBox}
                    onValueChange={(next) => {
                      setInBox(next);
                      remember({ inBox: next });
                    }}
                    trackColor={{ true: theme.color.primaryFill }}
                    accessibilityLabel="Cuire dans les boîtes"
                  />
                </View>
                <Text style={footer}>Tout se prépare cru, chaque boîte cuit le jour même. Session deux fois plus courte.</Text>
              </View>
            )}

            {mode === 'mixed' && (
              <View style={{ gap: 6 }}>
                <Eyebrow style={header}>En boîtes</Eyebrow>
                <View style={[card, { overflow: 'hidden' }]}>
                  {BOX_MOMENTS.map((mealType, index) => (
                    <ChoiceRow
                      key={mealType}
                      multiple
                      label={COLUMN[mealType]}
                      on={mixed.includes(mealType)}
                      first={index === 0}
                      onPress={() => {
                        const next = mixed.includes(mealType) ? mixed.filter((one) => one !== mealType) : [...mixed, mealType];
                        setMixed(next);
                        remember({ mixed: next });
                      }}
                    />
                  ))}
                </View>
                <Text style={footer}>Le reste se cuisine au jour le jour.</Text>
              </View>
            )}

            <View style={{ gap: 6 }}>
              <Eyebrow style={header}>Les repas à prévoir</Eyebrow>
              {/* The day names make a column as wide as the longest of them, so none is cut. */}
              <View style={[card, { flexDirection: 'row', gap: theme.space.xs, paddingHorizontal: theme.space.lg, paddingVertical: theme.space.sm }]}>
                <View style={{ minWidth: 64 }}>
                  <View style={{ height: 22 }} />
                  {days.map((day, index) => (
                    <View key={day.date} style={{ height: 44, justifyContent: 'center' }}>
                      <Text maxFontSizeMultiplier={1.3} style={[theme.text.meta, { color: theme.color.ink }]}>
                        {short[index].day}
                      </Text>
                    </View>
                  ))}
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ height: 22, flexDirection: 'row', alignItems: 'center' }}>
                    {DAY_MOMENTS.map((mealType) => (
                      <Text
                        key={mealType}
                        maxFontSizeMultiplier={1.2}
                        style={[theme.text.caption, { flex: 1, fontSize: 12, textAlign: 'center', color: theme.color.inkSecondary }]}
                      >
                        {COLUMN[mealType]}
                      </Text>
                    ))}
                  </View>
                  {days.map((day) => (
                    <View key={day.date} style={{ flexDirection: 'row' }}>
                      {DAY_MOMENTS.map((mealType) => {
                        const key = `${day.date}:${mealType}`;
                        const cell = cells.get(key) ?? 'off';
                        return (
                          <SlotCell
                            key={key}
                            slot={key}
                            cell={cell === 'off' && picked.has(key) ? 'on' : cell}
                            boxed={boxed.includes(mealType)}
                            label={`${formatMealType(mealType)}, ${day.label}`}
                            onToggle={toggle}
                          />
                        );
                      })}
                    </View>
                  ))}
                </View>
              </View>
            </View>

            <Tap
              onPress={() => router.push('/settings/kitchen')}
              accessibilityLabel="Modifier ta cuisine"
              style={[card, { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, minHeight: 58, paddingHorizontal: theme.space.lg, paddingVertical: 10 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[theme.text.body, { color: theme.color.ink }]}>Ta cuisine</Text>
                <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                  {[
                    kitchen.household === 1 ? 'Pour toi' : `${kitchen.household} à table`,
                    COOKING_LEVELS.find((one) => one.key === kitchen.cookingLevel)?.label,
                    kitchen.novelty ? 'Un peu de nouveauté' : 'Les classiques',
                    kitchen.equipment.length === 0 ? 'Dis quels appareils tu as' : null,
                    kitchen.diet === 'omnivore' ? null : DIETS.find((one) => one.key === kitchen.diet)?.label,
                    kitchen.dislikes.trim() === '' ? null : `Pas de ${kitchen.dislikes.trim()}`,
                  ]
                    .filter((part) => part !== null && part !== undefined)
                    .join(' · ')}
                </Text>
              </View>
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>Modifier</Text>
            </Tap>
          </>
        )}

        {!setup && (
          <>
            {status === 'writing' && (
              <CookingLoader done={meals.length} total={Math.max(1, asked.length)} stepMs={MEAL_MS} caption={`${meals.length} sur ${asked.length}`} />
            )}
            {status === 'done' && (
              <View style={{ gap: 6 }}>
                <View style={[card, { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg, paddingVertical: theme.space.md }]}>
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.color.positive, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="check" size={16} weight="bold" color={theme.color.onPrimary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[theme.text.label, { color: theme.color.ink }]}>Les courses sont sur ta liste.</Text>
                    <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                      {`${meals.length} repas prévus · ${toBuy} ${toBuy === 1 ? 'article' : 'articles'}`}
                    </Text>
                  </View>
                  <Tap
                    onPress={() => router.push('/courses')}
                    accessibilityLabel="Voir la liste de courses"
                    style={{ minHeight: 44, paddingHorizontal: theme.space.lg, justifyContent: 'center' }}
                  >
                    <Text style={[theme.text.body, { color: theme.color.accentText }]}>Voir</Text>
                  </Tap>
                </View>
                <Text style={footer}>Touche un repas de la semaine pour le changer.</Text>
              </View>
            )}
            {byDay.map((day) => (
              <View key={day.date} style={{ gap: 6 }}>
                <Eyebrow style={header}>{day.label}</Eyebrow>
                <View style={[card, { overflow: 'hidden' }]}>
                  {day.entries.map(({ mealType, meal }, index) => (
                    <View key={mealType}>
                      {index > 0 && <View style={{ height: StyleSheet.hairlineWidth, marginLeft: 72, backgroundColor: theme.color.line }} />}
                      {meal === null ? (
                        <CookingSkeleton label={COLUMN[mealType]} delay={index * 250} />
                      ) : (
                        <Animated.View
                          entering={arrive()}
                          accessible
                          accessibilityLabel={`${formatMealType(mealType)}, ${meal.title}, ${formatKcal(meal.totalKcal)} calories`}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: 10 }}
                        >
                          <DishArt title={meal.title} mealType={mealType} size={44} radius={10} />
                          <View style={{ flex: 1 }}>
                            <Text style={[theme.text.label, { color: theme.color.ink }]}>{meal.title}</Text>
                            <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                              {[formatMealType(mealType), `${formatKcal(meal.totalKcal)}\u00a0cal`, meal.description].filter((part) => part !== null).join(' · ')}
                            </Text>
                          </View>
                        </Animated.View>
                      )}
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      {setup && (
        <BottomBar>
          <Button
            disabled={blocked}
            onPress={() => {
              if (daySlots.length > 0) void useWeekStore.getState().prepare(daySlots);
              if (mode === 'daily') return;
              // The fresh meals keep writing themselves into the week meanwhile.
              void compose({ cookDate, slots: boxSlots, people: kitchen.household, inBox });
              router.replace('/batch');
            }}
            label={
              boxSlots.length > MAX_SLOTS || daySlots.length > MAX_SLOTS
                ? `${MAX_SLOTS} repas au plus`
                : mode === 'daily'
                  ? `Proposer ${daySlots.length} repas`
                  : mode === 'batch'
                    ? `Composer ${boxSlots.length * kitchen.household} boîtes`
                    : `${boxSlots.length * kitchen.household} boîtes et ${daySlots.length} repas`
            }
          />
          {mode === 'mixed' && (
            <Text style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkSecondary, paddingBottom: theme.space.xxs }]}>
              Compte pour 2 demandes cette semaine
            </Text>
          )}
        </BottomBar>
      )}
      {status === 'done' && (
        <BottomBar>
          <Button label="Voir ma semaine" onPress={() => router.back()} />
        </BottomBar>
      )}
    </View>
  );
}
