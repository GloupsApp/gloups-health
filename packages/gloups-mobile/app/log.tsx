import { Tap } from '@/components/Tap';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import type { FavoriteLine, MealItem, MealType } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatCalories, formatKcal } from '@/lib/format';
import { announceLogged } from '@/lib/logged';
import { useAnalysisStore, type AnalysisPhase } from '@/store/analysis';
import { useDayStore, todayKey } from '@/store/day';
import { useHabitsStore, type Habit } from '@/store/habits';
import { quotaLabel, useMeStore } from '@/store/me';
import { AnalysingSheet } from '@/components/AnalysingSheet';
import { MealResult } from '@/components/MealResult';
import { CorrectionSheet } from '@/components/CorrectionSheet';
import { AddFoodSheet } from '@/components/AddFoodSheet';
import { UndoRemove } from '@/components/UndoRemove';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { Eyebrow } from '@/components/Eyebrow';
import { Glass } from '@/components/Glass';
import { BottomBar } from '@/components/BottomBar';
import { SheetHeader } from '@/components/SheetHeader';

const SUGGESTIONS = [
  'un café au lait',
  'une pomme',
  'un croissant',
  'une assiette de pâtes',
  'un verre de vin',
];

/** Each way an analysis can end without a plate; the title is also what VoiceOver says. */
const TROUBLE: Partial<Record<AnalysisPhase, { icon: IconName; title: string; body: string }>> = {
  quota: {
    icon: 'hourglass',
    title: 'Tes 3 analyses du jour sont utilisées',
    body: 'Elles reviennent demain matin. Note ton repas à la main.',
  },
  unreadable: {
    icon: 'eyeSlash',
    title: "Je n'arrive pas à lire cette assiette",
    body: 'Trop sombre, trop flou ou hors cadre. Analyse non comptée.',
  },
  nofood: {
    icon: 'forkKnife',
    title: 'Je ne vois rien à manger',
    body: "Rien n'a été noté. Analyse non comptée.",
  },
  unavailable: {
    icon: 'clock',
    title: 'Gloups est débordé',
    body: 'Réessaie dans quelques minutes. Analyse non comptée.',
  },
  queued: {
    icon: 'offline',
    title: 'Gardé pour plus tard',
    body: 'Pas de réseau. Ton repas partira tout seul à son retour.',
  },
  error: {
    icon: 'warning',
    title: "Ça n'a pas marché",
    body: 'Réseau capricieux, sans doute. Analyse non comptée.',
  },
};

const QuickMeal = memo(function QuickMeal({
  habit,
  divider,
  busy,
  mine,
  onLog,
}: {
  habit: Habit;
  divider: boolean;
  /** Some habit is on its way: one at a time. */
  busy: boolean;
  mine: boolean;
  onLog: (id: string) => void;
}) {
  const theme = useTheme();
  return (
    <Tap
      disabled={busy}
      dim={!mine}
      onPress={() => onLog(habit.id)}
      accessibilityLabel={`Reprendre ${habit.title}`}
      accessibilityState={{ disabled: busy, busy: mine }}
      style={{
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingRight: theme.space.lg,
        paddingVertical: 10,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        borderTopColor: theme.color.line,
      }}
    >
      <Icon
        name={habit.favorite ? 'star' : 'clock'}
        size={16}
        weight="light"
        color={habit.favorite ? theme.color.accent : theme.color.inkSecondary}
        fill={habit.favorite ? theme.color.accent : 'none'}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[theme.text.body, { color: theme.color.ink }]}>{habit.title}</Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{habit.detail}</Text>
      </View>
      {mine ? (
        <ActivityIndicator color={theme.color.accentText} />
      ) : (
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{formatCalories(habit.totalKcal)}</Text>
      )}
    </Tap>
  );
});

/**
 * The commonest entry, in one gesture. Logging is the first thing people
 * give up on, and a meal already agreed needs no model to be logged again.
 */
const Habits = memo(function Habits() {
  const theme = useTheme();
  const habits = useHabitsStore((state) => state.habits);
  const logging = useHabitsStore((state) => state.logging);
  const [failed, setFailed] = useState(false);

  const again = useCallback(async (id: string) => {
    // Two taps in one frame both arrive before the rows grey out.
    if (useHabitsStore.getState().logging !== null) return;
    setFailed(false);
    const result = await useHabitsStore.getState().log(id);
    if (result.status === 'error') {
      setFailed(true);
      return;
    }
    router.back();
    announceLogged(result);
  }, []);

  if (habits.length === 0) return null;

  return (
    <View style={{ gap: theme.space.sm }}>
      <Eyebrow style={{ marginLeft: theme.space.lg }}>Favoris et habituels</Eyebrow>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', paddingLeft: theme.space.lg, overflow: 'hidden' }}>
        {habits.map((habit, index) => (
          <QuickMeal
            key={habit.id}
            habit={habit}
            divider={index > 0}
            busy={logging !== null}
            mine={logging === habit.id}
            onLog={again}
          />
        ))}
      </View>
      {failed && (
        <Text accessibilityRole="alert" style={[theme.text.caption, { marginLeft: theme.space.lg, color: theme.color.danger }]}>
          Ce repas n&apos;est pas parti. Réessaie dans un instant.
        </Text>
      )}
    </View>
  );
});

/**
 * Keeps its own letters, so typing redraws this and not the sheet. A
 * suggestion fills the field the same way.
 */
const Composer = memo(function Composer({
  initial,
  date,
  onAnalyse,
}: {
  initial: string;
  /** A past day: its habits would log now, so they are left out. */
  date?: string;
  onAnalyse: (text: string) => Promise<void>;
}) {
  const theme = useTheme();
  const quota = quotaLabel(useMeStore((state) => state.analyses));
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const written = text.trim();

  return (
    <>
      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.sm, paddingBottom: 24, gap: theme.space.xl }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: theme.space.md }}>
          <Text accessibilityRole="header" style={[theme.text.heading, { color: theme.color.ink }]}>
            Qu&apos;est-ce que tu as mangé&#8239;?
          </Text>

          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus
            multiline
            placeholder="un bol de pâtes bolo et un yaourt"
            placeholderTextColor={theme.color.inkSecondary}
            accessibilityLabel="Ce que tu as mangé"
            style={{
              minHeight: 88,
              backgroundColor: theme.color.card,
              borderRadius: 18,
              borderCurve: 'continuous',
              paddingHorizontal: theme.space.lg,
              paddingTop: 14,
              paddingBottom: 14,
              ...theme.text.body,
              color: theme.color.ink,
              textAlignVertical: 'top',
            }}
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -theme.space.screen }}
            contentContainerStyle={{ paddingHorizontal: theme.space.screen, gap: theme.space.sm }}
          >
            {SUGGESTIONS.map((suggestion) => (
              <Tap
                key={suggestion}
                onPress={() => setText(suggestion)}
                style={{ minHeight: 36, justifyContent: 'center', backgroundColor: theme.color.card, borderRadius: theme.radius.pill, paddingHorizontal: 14 }}
                hitSlop={4}
              >
                <Text style={[theme.text.label, { fontWeight: '400', color: theme.color.ink }]}>{suggestion}</Text>
              </Tap>
            ))}
          </ScrollView>
        </View>

        {date === undefined && <Habits />}

        <Tap
          onPress={() => router.push({ pathname: '/manual', params: { q: written.length > 0 ? written : undefined, date } })}
          style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', paddingHorizontal: theme.space.lg }}
        >
          <Icon name="pencil" size={17} color={theme.color.accentText} />
          <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Noter à la main, sans analyse</Text>
          <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
        </Tap>
      </ScrollView>

      {/* The accessory that rides on the keyboard: the quota beside the one action it spends. */}
      <BottomBar style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>{quota ?? ''}</Text>
        <Button
          label="Analyser"
          disabled={written.length < 2}
          loading={sending}
          onPress={() => {
            // The phase turns to "analysing" a frame later, so two taps in
            // one frame both sent the sentence, and two meals came back.
            setSending(true);
            void onAnalyse(written).finally(() => setSending(false));
          }}
          style={{ paddingHorizontal: 24 }}
        />
      </BottomBar>
    </>
  );
});

export default function LogScreen() {
  const theme = useTheme();
  // A sentence written on the camera screen arrives with the route: the sheet
  // is where an analysis is watched, wherever it was asked for.
  const { q, date } = useLocalSearchParams<{ q?: string; date?: string }>();
  const eatenAt = useMemo(() => (date === undefined ? undefined : new Date(`${date}T12:00:00`)), [date]);
  const [asked, setAsked] = useState(q ?? '');
  const started = useRef(false);
  const {
    phase,
    meal,
    quota,
    streamedItems,
    photo,
    tips,
    analyseText,
    retry,
    startCorrection,
    correct,
    swapItem,
    confirmItem,
    setMoment,
    resizeItem,
    addItems,
    removeItem,
    setTime,
    answerCooking,
    applyTip,
    reset,
  } = useAnalysisStore(
    useShallow((state) => ({
      phase: state.phase,
      meal: state.meal,
      quota: state.quota,
      streamedItems: state.streamedItems,
      photo: state.photo,
      tips: state.tips,
      analyseText: state.analyseText,
      retry: state.retry,
      startCorrection: state.startCorrection,
      correct: state.correct,
      swapItem: state.swapItem,
      confirmItem: state.confirmItem,
      setMoment: state.setMoment,
      resizeItem: state.resizeItem,
      addItems: state.addItems,
      removeItem: state.removeItem,
      setTime: state.setTime,
      answerCooking: state.answerCooking,
      applyTip: state.applyTip,
      reset: state.reset,
    })),
  );
  const loadDay = useDayStore((state) => state.load);
  const summary = useDayStore((state) => state.summary);
  const loadHabits = useHabitsStore((state) => state.load);
  const [adding, setAdding] = useState(false);
  const [addingFood, setAddingFood] = useState(false);
  const [removed, setRemoved] = useState<MealItem | null>(null);
  // A tip about a food taken off the plate, or answered away like the oil, has
  // nothing left to act on.
  const liveTips = useMemo(
    () => tips.filter((tip) => meal?.items.some((item) => item.id === tip.action.itemId && !item.hidden)),
    [tips, meal],
  );

  // The sheet closes on the tap, so the wait has to show on the plate itself.
  const add = async (input: { text: string } | { items: FavoriteLine[] }) => {
    setAddingFood(true);
    await addItems(input);
    setAddingFood(false);
  };

  const analyse = useCallback(
    (text: string) => {
      setAsked(text);
      return analyseText(text, 'text', eatenAt);
    },
    [analyseText, eatenAt],
  );

  useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  // The meal is in the journal before this screen draws, so the day it
  // changed is the one thing the screen can still tell.
  useEffect(() => {
    if (phase === 'done') void loadDay(todayKey());
  }, [phase, loadDay]);

  // The outcome replaces the wait without a sound: VoiceOver has to be told.
  useEffect(() => {
    if (phase === 'done') {
      const landed = useAnalysisStore.getState().meal;
      if (landed !== null) {
        AccessibilityInfo.announceForAccessibility(`Analyse terminée\u00a0: ${formatCalories(landed.totalKcal)}`);
      }
      return;
    }
    const trouble = TROUBLE[phase];
    if (trouble !== undefined) AccessibilityInfo.announceForAccessibility(trouble.title);
  }, [phase]);

  useEffect(() => {
    if (started.current || q === undefined || q.trim().length < 2) return;
    started.current = true;
    void analyseText(q.trim(), 'text', eatenAt);
  }, [q, analyseText, eatenAt]);

  const close = () => {
    reset();
    router.back();
  };

  /** The meal is already in the journal: this button only dismisses and refreshes. */
  const confirm = () => {
    reset();
    router.back();
    void loadDay(todayKey());
  };

  // Stable, so a row that did not change is not redrawn when another one does.
  const onSwap = useCallback((itemId: string, name: string) => void swapItem(itemId, name), [swapItem]);
  const onConfirm = useCallback((itemId: string) => void confirmItem(itemId), [confirmItem]);
  const onResize = useCallback((itemId: string, quantity: number, unit?: string) => void resizeItem(itemId, quantity, unit), [resizeItem]);
  const onRemove = useCallback(
    (itemId: string) => {
      setRemoved(useAnalysisStore.getState().meal?.items.find((item) => item.id === itemId) ?? null);
      void removeItem(itemId);
    },
    [removeItem],
  );
  const onTime = useCallback((at: Date) => void setTime(at), [setTime]);
  const onMealType = useCallback((type: MealType) => void setMoment(type), [setMoment]);
  const onCooking = useCallback((fat: boolean) => void answerCooking(fat), [answerCooking]);

  const trouble = TROUBLE[phase];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: theme.color.background }}
    >
      <SheetHeader
        onClose={close}
        title={phase === 'idle' ? 'Décrire un repas' : undefined}
        right={
          phase === 'done' && (
            // The sentence correction is the last resort, since a line is now corrected on the line.
            <Tap onPress={startCorrection} accessibilityLabel="Corriger ce repas">
              <Glass interactive fallback={theme.color.surface} style={{ minHeight: 44, borderRadius: 22, paddingHorizontal: theme.space.lg, justifyContent: 'center' }}>
                <Text style={[theme.text.label, { color: theme.color.ink }]}>Corriger</Text>
              </Glass>
            </Tap>
          )
        }
      />

      {phase === 'idle' ? (
        <Composer initial={asked} date={date} onAnalyse={analyse} />
      ) : (
        <>
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 24, justifyContent: trouble === undefined ? 'flex-start' : 'center' }}
            keyboardShouldPersistTaps="handled"
          >
            {phase === 'analysing' && (
              <AnalysingSheet what={asked.length > 0 ? asked : undefined} photo={photo} items={streamedItems} />
            )}

            {phase === 'done' && meal && (
              <MealResult
                meal={meal}
                onTime={onTime}
                onMealType={onMealType}
                onCooking={onCooking}
                onSwap={onSwap}
                onConfirm={onConfirm}
                onResize={onResize}
                onRemove={onRemove}
                onAdd={() => setAdding(true)}
                adding={addingFood}
                tips={liveTips}
                onTip={(tip) => void applyTip(tip)}
              />
            )}

            {phase === 'correcting' && (
              <CorrectionSheet
                onSubmit={(value) => void correct(value)}
                onCancel={() => useAnalysisStore.setState({ phase: 'done' })}
              />
            )}

            {trouble !== undefined && (
              <View style={{ paddingHorizontal: 32, alignItems: 'center' }}>
                <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={trouble.icon} size={24} color={theme.color.accentText} />
                </View>
                <Text accessibilityRole="header" style={[theme.text.heading, { marginTop: theme.space.md, textAlign: 'center', color: theme.color.ink }]}>
                  {trouble.title}
                </Text>
                <Text style={[theme.text.body, { marginTop: theme.space.sm, textAlign: 'center', color: theme.color.inkSecondary }]}>
                  {trouble.body}
                </Text>
                <View style={{ alignSelf: 'stretch', marginTop: theme.space.xl, gap: theme.space.sm }}>
                  {phase === 'quota' && (
                    <>
                      <Button label="Noter à la main" icon="pencil" onPress={() => router.replace({ pathname: '/manual', params: { date } })} />
                      <Button label="Voir les options" variant="secondary" onPress={() => router.replace('/paywall')} />
                    </>
                  )}
                  {phase === 'unreadable' && (
                    <>
                      <Button label="Reprendre la photo" icon="camera" onPress={() => router.replace({ pathname: '/camera', params: { date } })} />
                      <Button label="Le décrire" icon="keyboard" variant="secondary" onPress={() => reset()} />
                    </>
                  )}
                  {phase === 'nofood' && <Button label="Recommencer" onPress={reset} />}
                  {/* The same sentence or the same photo, under the same name: nothing to redo. */}
                  {(phase === 'error' || phase === 'unavailable') && <Button label="Réessayer" onPress={() => void retry()} />}
                  {phase === 'queued' && <Button label="Fermer" onPress={close} />}
                </View>
              </View>
            )}
          </ScrollView>

          {phase === 'analysing' && (
            <BottomBar>
              {/* Leaving does not stop the analysis, and nothing else said so. */}
              <Button label="Tu peux fermer, je continue" variant="secondary" accessibilityLabel="Continuer en fond" onPress={close} />
            </BottomBar>
          )}

          {phase === 'done' && (
            <BottomBar>
              {removed !== null && meal !== null && (
                <UndoRemove
                  key={removed.id}
                  line={removed}
                  onExpire={() => setRemoved(null)}
                  onUndo={(line) => {
                    setRemoved(null);
                    // A removal that failed left the line where it was.
                    if (!meal.items.some((item) => item.id === removed.id)) void add({ items: [line] });
                  }}
                />
              )}
              {quota !== null && quota.remaining !== null && quota.remaining <= 1 && (
                <Text style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkSecondary }]}>{quotaLabel(quota)}</Text>
              )}
              {/* The meal is in the journal before this screen draws, so there is nothing to confirm: one button to leave. */}
              {summary !== null && date === undefined && (
                <Text style={[theme.text.label, { textAlign: 'center', color: theme.color.inkOnSurface }]}>
                  {summary.remainingKcal < 0
                    ? `Tu es à ${formatKcal(-summary.remainingKcal)} calories au-dessus aujourd'hui`
                    : `Il te reste ${formatKcal(summary.remainingKcal)} calories aujourd'hui`}
                </Text>
              )}
              <Button label="Terminé" icon="check" haptic onPress={confirm} />
            </BottomBar>
          )}
        </>
      )}

      <AddFoodSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onPick={(line) => void add({ items: [line] })}
        onDescribe={(described) => void add({ text: described })}
      />
    </KeyboardAvoidingView>
  );
}
