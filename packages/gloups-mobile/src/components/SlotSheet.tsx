import { Tap } from '@/components/Tap';
import { memo, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Choice';
import { useShallow } from 'zustand/react/shallow';
import type { MealIdea, MealType } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { useIdeasStore } from '@/store/ideas';
import { apiFetch } from '@/api/client';
import { useMeStore } from '@/store/me';
import { formatKcal } from '@/lib/format';
import { APPLIANCE_LABEL } from '@/lib/kitchen';
import { CookingLoader, CookingSkeleton } from '@/components/CookingLoader';
import { DishArt } from '@/components/DishArt';
import { Icon } from '@/components/Icon';

type FrequentMeal = { id: string; title: string; totalKcal: number; times: number };

const IDEAS = 3;
/** About how long one idea takes to write, for the bar to keep pace. */
const IDEA_MS = 12_000;

const MOMENTS: { type: MealType; label: string }[] = [
  { type: 'breakfast', label: 'Petit-déj' },
  { type: 'lunch', label: 'Déjeuner' },
  { type: 'dinner', label: 'Dîner' },
  { type: 'snack', label: 'Collation' },
];

/**
 * One slot of the week, filled one of two ways: three ideas sized for that
 * meal's part of the day, or a meal already eaten often, whose figures are
 * known. Asking for ideas costs a question of the week, so it waits for the
 * button.
 */
export function SlotSheet({
  slot,
  onClose,
  onDismiss,
  onPickIdea,
  onPickMeal,
}: {
  slot: { date: string; label: string; mealType: MealType } | null;
  onClose: () => void;
  onDismiss?: () => void;
  onPickIdea: (idea: MealIdea, mealType: MealType) => void;
  onPickMeal: (mealId: string, mealType: MealType) => void;
}) {
  const theme = useTheme();
  const { ideas, status, writing, asked, ask } = useIdeasStore(
    useShallow((state) => ({ ideas: state.ideas, status: state.status, writing: state.writing, asked: state.asked, ask: state.ask })),
  );
  const [habits, setHabits] = useState<FrequentMeal[]>([]);
  const free = useMeStore((state) => state.tier === 'free');
  const [mealType, setMealType] = useState<MealType>('dinner');
  const [tab, setTab] = useState<'ideas' | 'mine'>('ideas');
  // The slot touched says the moment; changing it is the exception, folded away.
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (slot === null) return;
    setMealType(slot.mealType);
    setChoosing(false);
  }, [slot]);

  // Planning a dinner, the breakfasts eaten most often are no help.
  useEffect(() => {
    if (slot === null) return;
    let current = true;
    apiFetch<FrequentMeal[]>(`/meals/frequent?mealType=${mealType}`)
      .then((meals) => current && setHabits(meals))
      .catch(() => current && setHabits([]));
    return () => {
      current = false;
    };
  }, [slot, mealType]);

  const answered = slot !== null && asked === `${slot.date}:${mealType}`;

  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' } as const;

  return (
    <BottomSheet
      visible={slot !== null}
      onClose={onClose}
      onDismiss={onDismiss}
      background={theme.color.background}
      maxHeight="84%"
      title={
        slot !== null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md }}>
            <Text accessibilityRole="header" style={[theme.text.bodyStrong, { flexShrink: 1, color: theme.color.ink }]}>
              {`${MOMENTS.find((moment) => moment.type === mealType)?.label ?? ''}, ${slot.label}`}
            </Text>
            <Tap
              onPress={() => setChoosing((open) => !open)}
              accessibilityLabel="Changer de moment"
              accessibilityState={{ expanded: choosing }}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>Changer</Text>
            </Tap>
          </View>
        )
      }
    >
      {slot !== null && (
        <>

          {choosing && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {MOMENTS.map((moment) => (
                <Chip
                  key={moment.type}
                  label={moment.label}
                  on={moment.type === mealType}
                  onPress={() => {
                    setMealType(moment.type);
                    setChoosing(false);
                  }}
                />
              ))}
            </View>
          )}

          <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: theme.color.track, borderRadius: 9, padding: 2 }}>
            {(['ideas', 'mine'] as const).map((one) => (
              <Tap
                key={one}
                onPress={() => setTab(one)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === one }}
                hitSlop={{ top: 6, bottom: 6 }}
                style={[
                  { flex: 1, minHeight: 32, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
                  tab === one && {
                    backgroundColor: theme.color.card,
                    shadowColor: '#000000',
                    shadowOpacity: 0.12,
                    shadowRadius: 4,
                    shadowOffset: { width: 0, height: 1 },
                  },
                ]}
              >
                <Text maxFontSizeMultiplier={1.4} style={[theme.text.meta, { color: theme.color.ink }]}>
                  {one === 'ideas' ? 'Des idées' : 'Mes repas'}
                </Text>
              </Tap>
            ))}
          </View>

          {tab === 'ideas' && !answered && (
            <>
              <Button label="Voir trois idées" onPress={() => void ask(slot.date, mealType)} style={{ marginTop: theme.space.xs }} />
              {free && (
                <Text style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkSecondary }]}>
                  Utilise 1 demande de ta semaine, comme le coach.
                </Text>
              )}
            </>
          )}

          {tab === 'ideas' && answered && status === 'loading' && (
            <View style={{ gap: theme.space.md }}>
              <CookingLoader done={0} total={IDEAS} stepMs={IDEA_MS} caption={`0 sur ${IDEAS}`} />
              <View style={card}>
                {Array.from({ length: IDEAS }, (unused, index) => (
                  <CookingSkeleton key={index} size={56} delay={index * 250} />
                ))}
              </View>
            </View>
          )}

          {tab === 'ideas' && answered && (status === 'error' || status === 'quota' || status === 'full') && (
            <Text accessibilityLiveRegion="polite" style={[theme.text.body, { color: theme.color.inkSecondary, paddingVertical: theme.space.md }]}>
              {status === 'full'
                ? 'Cette journée est déjà pleine, il ne reste pas de quoi faire un vrai repas.'
                : status === 'quota'
                  ? 'Tes demandes de la semaine sont utilisées. Elles reviennent lundi.'
                  : "Je n'ai pas réussi à te proposer quelque chose. Réessaie dans un instant."}
            </Text>
          )}

          {tab === 'ideas' && answered && status === 'ready' && (
            <ScrollView contentContainerStyle={{ gap: theme.space.md, paddingBottom: 6 }}>
              <View style={card}>
                {ideas.map((idea, index) => (
                  <IdeaRow key={idea.title} idea={idea} mealType={mealType} first={index === 0} onPick={onPickIdea} />
                ))}
                {writing &&
                  Array.from({ length: Math.max(0, IDEAS - ideas.length) }, (unused, index) => (
                    <CookingSkeleton key={index} size={56} delay={index * 250} />
                  ))}
              </View>

              {!writing && (
                <>
                  <Tap
                    onPress={() => void ask(slot.date, mealType, true)}
                    accessibilityLabel="Autres idées, 1 demande"
                    style={[card, { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: theme.space.lg }]}
                  >
                    <Text style={[theme.text.body, { flex: 1, color: theme.color.accentText }]}>Autres idées</Text>
                    <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>1 demande</Text>
                  </Tap>
                  <Text style={[theme.text.caption, { color: theme.color.inkSecondary, paddingHorizontal: theme.space.lg }]}>
                    Touche une idée pour la prévoir et ajouter ses courses.
                  </Text>
                </>
              )}
            </ScrollView>
          )}
          {tab === 'mine' &&
            (habits.length === 0 ? (
              <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary, paddingVertical: 20 }]}>
                Note quelques repas, ils apparaîtront ici.
              </Text>
            ) : (
              <ScrollView contentContainerStyle={{ paddingBottom: 6 }}>
                <View style={card}>
                  {habits.map((habit, index) => (
                    <Tap
                      key={habit.id}
                      onPress={() => onPickMeal(habit.id, mealType)}
                      accessibilityLabel={`Prévoir ${habit.title}`}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
                    >
                      <DishArt title={habit.title} mealType={mealType} size={44} radius={10} />
                      <View
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: theme.space.md,
                          minHeight: 64,
                          paddingVertical: 10,
                          paddingRight: theme.space.lg,
                          borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                          borderTopColor: theme.color.line,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[theme.text.label, { color: theme.color.ink }]}>{habit.title}</Text>
                          <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                            {`${habit.times} fois`}
                          </Text>
                        </View>
                        <Text style={[theme.text.label, { color: theme.color.inkSecondary }]}>{`${formatKcal(habit.totalKcal)}\u00a0cal`}</Text>
                      </View>
                    </Tap>
                  ))}
                </View>
              </ScrollView>
            ))}
        </>
      )}
    </BottomSheet>
  );
}

/** One idea, the whole row a single tap: it is planned as it stands. */
const IdeaRow = memo(function IdeaRow({
  idea,
  mealType,
  first,
  onPick,
}: {
  idea: MealIdea;
  mealType: MealType;
  first: boolean;
  onPick: (idea: MealIdea, mealType: MealType) => void;
}) {
  const theme = useTheme();

  return (
    <Tap
      onPress={() => onPick(idea, mealType)}
      accessibilityLabel={`Prévoir ${idea.title}`}
      accessibilityHint="Prévoit ce plat et ajoute ses courses"
      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md }}
    >
      <DishArt title={idea.title} mealType={mealType} size={56} radius={12} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>{idea.title}</Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {[`${idea.minutes}\u00a0min`, ...idea.appliances.slice(0, 1).map((one) => APPLIANCE_LABEL[one]), `${formatKcal(idea.totalKcal)}\u00a0cal`].join(' · ')}
        </Text>
        <View style={{ flexDirection: 'row', gap: 5, marginTop: 2 }}>
          <View style={{ marginTop: 1 }}>
            <Icon name="sparkles" size={13} fill={theme.color.accent} />
          </View>
          <Text numberOfLines={3} style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>
            {idea.why}
          </Text>
        </View>
      </View>
      {!first && (
        <View style={{ position: 'absolute', top: 0, left: theme.space.lg + 56 + theme.space.md, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: theme.color.line }} />
      )}
    </Tap>
  );
});
