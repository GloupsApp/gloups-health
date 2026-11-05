import { Tap } from '@/components/Tap';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ScrollViewInstance, TextInputInstance } from 'react-native';
import Animated, {
  FadeIn,
  ReduceMotion,
  cancelAnimation,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkle } from '@/components/Sparkle';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSheetTop } from '@/lib/sheet';
import { router, useLocalSearchParams } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { useShallow } from 'zustand/react/shallow';
import { useTheme } from '@/theme/useTheme';
import { Button } from '@/components/Button';
import { DishArt } from '@/components/DishArt';
import { Eyebrow } from '@/components/Eyebrow';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { useMeStore } from '@/store/me';
import type { CoachPlate } from '@gloups/contracts';
import { useCoachStore, suggestionsFor, type CoachMeal, type CoachMessage, type Suggestion } from '@/store/coach';
import { useDayStore, todayKey } from '@/store/day';
import { useProgressStore } from '@/store/progress';
import { CoachCompass } from '@/components/CoachCompass';
import { formatTime } from '@/lib/format';

const DAY_MONTH = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
/** A pause this long in the thread gets its time written above the next message. */
const STAMP_GAP_MS = 60 * 60_000;
const BUBBLE_RADIUS = 20;

/** The coach's face: an M on the tint, the way a contact without a photo shows. */
function Monogram({ size }: { size: number }) {
  const theme = useTheme();
  return (
    <LinearGradient
      colors={[theme.color.accent, theme.color.primaryFill]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ ...theme.font.rounded, fontSize: size * 0.46, color: theme.color.onPrimary }}>M</Text>
    </LinearGradient>
  );
}

/** A meal the coach touched, opened from the thread, and an addition taken back where it was made. */
function MealCard({ meal, onUndo }: { meal: CoachMeal; onUndo: (mealId: string) => void }) {
  const theme = useTheme();
  const gone = meal.undone === true || meal.action === 'removed';

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: theme.color.card,
        borderRadius: BUBBLE_RADIUS,
        paddingLeft: 12,
        paddingRight: 4,
        paddingVertical: 4,
      }}
    >
      <Tap
        disabled={gone}
        dim={false}
        onPress={() => router.push({ pathname: '/meal/[id]', params: { id: meal.id } })}
        accessibilityLabel={`Voir ${meal.title}`}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}
      >
        <View style={{ width: 24, height: 24, borderRadius: 999, backgroundColor: gone ? theme.color.track : theme.color.positive, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={gone ? 'close' : 'check'} color={gone ? theme.color.inkSecondary : theme.color.onPrimary} size={13} weight="bold" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.label, { ...theme.font.bodyHeavy, color: gone ? theme.color.inkSecondary : theme.color.ink }]}>
            {gone ? `${meal.title} retiré` : `${meal.title} ${meal.action === 'fixed' ? 'corrigé' : 'ajouté'}`}
          </Text>
          {!gone && <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{`${meal.totalKcal}\u00a0cal`}</Text>}
        </View>
      </Tap>
      {meal.action === 'logged' && !gone && (
        <Tap
          onPress={() => onUndo(meal.id)}
          accessibilityLabel={`Retirer ${meal.title} du journal`}
          style={{ minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>Annuler</Text>
        </Tap>
      )}
    </View>
  );
}

/** The portions an answer gives, read as a list rather than a sentence, and noted in one tap. */
function PlateCard({ plate, noted, onNote }: { plate: CoachPlate; noted: boolean; onNote: () => void }) {
  const theme = useTheme();
  const [pending, setPending] = useState(false);
  const separator = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line } as const;

  return (
    <View style={{ backgroundColor: theme.color.card, borderRadius: BUBBLE_RADIUS, overflow: 'hidden' }}>
      <View
        accessible
        accessibilityLabel={`${plate.title}, ${plate.totalKcal}\u00a0cal, ${plate.proteinG}\u00a0g de protéines`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}
      >
        <DishArt title={plate.title} size={48} radius={12} />
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>{plate.title}</Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{`${plate.totalKcal}\u00a0cal · ${plate.proteinG}\u00a0g prot.`}</Text>
        </View>
      </View>
      {plate.items.map((item, index) => (
        <View
          key={`${index}-${item.name}`}
          accessible
          accessibilityLabel={`${item.name}, ${item.quantity}`}
          style={[separator, { marginLeft: 12, paddingRight: 12, flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9 }]}
        >
          <Text style={[theme.text.label, { flex: 1, ...theme.font.body, color: theme.color.ink }]}>{item.name}</Text>
          <Text style={[theme.text.label, { ...theme.font.body, color: theme.color.inkSecondary }]}>{item.quantity}</Text>
        </View>
      ))}
      {!noted && (
        <Tap
          haptic
          dim={false}
          disabled={pending}
          accessibilityState={{ busy: pending }}
          onPress={() => {
            setPending(true);
            onNote();
          }}
          style={[separator, { minHeight: 46, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }]}
        >
          <Text style={[theme.text.label, { flex: 1, ...theme.font.bodyHeavy, color: theme.color.accentText }]}>
            Noter dans le journal
          </Text>
          {pending ? (
            <ActivityIndicator color={theme.color.accentText} />
          ) : (
            <Icon name="plus" color={theme.color.accentText} size={15} weight="bold" />
          )}
        </Tap>
      )}
    </View>
  );
}

/** What the coach is doing, named after the tool it reached for. */
const STEP_LABEL: Record<string, string> = {
  log_meal: 'Je note ton repas...',
  fix_meal: 'Je corrige ton repas...',
  remove_meal: 'Je retire ce repas...',
  read_days: 'Je relis tes journées...',
  read_weights: 'Je relis tes pesées...',
  set_lever: 'Je fixe ton défi de la semaine...',
  show_plate: 'Je prépare ton assiette...',
};
const THINKING = 'Je regarde ta journée et tes semaines...';

/** The wait, said truthfully: the sparkle at work and the step it is on. */
function Thinking({ step }: { step: string | null }) {
  const theme = useTheme();
  const label = (step !== null ? STEP_LABEL[step] : undefined) ?? THINKING;

  // VoiceOver has no live regions: the wait is said once, as it starts.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(THINKING);
  }, []);

  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: theme.color.card,
        borderRadius: BUBBLE_RADIUS,
        paddingLeft: 8,
        paddingRight: 14,
        paddingVertical: 8,
      }}
    >
      <View style={{ width: 26, height: 26, borderRadius: 999, backgroundColor: theme.color.primaryFill, alignItems: 'center', justifyContent: 'center' }}>
        <Sparkle size={16} color={theme.color.onPrimary} rest={900} />
      </View>
      {/* Keyed on the words, so each new step fades in rather than snapping. */}
      <Animated.Text
        key={label}
        entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)}
        style={[theme.text.label, { ...theme.font.body, color: theme.color.inkSecondary }]}
      >
        {label}
      </Animated.Text>
    </View>
  );
}

/** The plate card while the coach is still filling it in. */
function PlateSkeleton() {
  const theme = useTheme();
  const pulse = useSharedValue(0.45);

  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 700 }), -1, true, undefined, ReduceMotion.System);
    return () => cancelAnimation(pulse);
  }, [pulse]);

  const breathe = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <View
      accessible
      accessibilityLabel="Assiette en préparation"
      style={{ alignSelf: 'flex-start', width: '84%', backgroundColor: theme.color.card, borderRadius: BUBBLE_RADIUS, padding: 12, gap: 12 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Animated.View style={[{ width: 48, height: 48, borderRadius: 12, backgroundColor: theme.color.track }, breathe]} />
        <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>Ton assiette</Text>
      </View>
      {['100%', '78%', '90%'].map((width) => (
        <Animated.View key={width} style={[{ width: width as `${number}%`, height: 10, borderRadius: 5, backgroundColor: theme.color.track }, breathe]} />
      ))}
    </View>
  );
}

/**
 * The answer while it is written: the only part of the screen that follows
 * the stream, so a chunk redraws this bubble and not the thread.
 */
function Answer() {
  const theme = useTheme();
  const { writing, step } = useCoachStore(useShallow((state) => ({ writing: state.writing, step: state.step })));

  return (
    <>
      {writing.length === 0 ? (
        <Thinking step={step} />
      ) : (
        <View style={{ alignSelf: 'flex-start', maxWidth: '84%', backgroundColor: theme.color.card, borderRadius: BUBBLE_RADIUS, paddingHorizontal: 14, paddingVertical: 9 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>{writing}</Text>
        </View>
      )}
      {step === 'show_plate' && <PlateSkeleton />}
    </>
  );
}

/** "Aujourd'hui 18 h 52", "Hier 9 h 05", "12 octobre 18 h 52". */
function stampOf(createdAt: string, now: Date): string {
  const at = new Date(createdAt);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const day =
    at >= midnight ? "Aujourd'hui" : at.getTime() >= midnight.getTime() - 86_400_000 ? 'Hier' : DAY_MONTH.format(at);
  return `${day} ${formatTime(at)}`;
}

const Bubble = memo(function Bubble({
  message,
  stamp,
  onUndo,
  onNotePlate,
}: {
  message: CoachMessage;
  stamp: string | null;
  onUndo: (mealId: string) => void;
  onNotePlate: (messageId: string) => void;
}) {
  const theme = useTheme();
  const mine = message.role === 'user';
  const plate = message.plate;
  const noted =
    plate?.mealId !== undefined && message.meals.some((meal) => meal.id === plate.mealId && meal.undone !== true);

  return (
    <>
      {stamp !== null && (
        <Text style={[theme.text.caption, { fontSize: 12, textAlign: 'center', color: theme.color.inkSecondary, marginTop: 4 }]}>{stamp}</Text>
      )}
      <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: mine ? '78%' : '84%', gap: 6 }}>
        <View
          accessible
          accessibilityLabel={`${mine ? 'Toi' : 'Ton coach'}\u00a0: ${message.content}`}
          style={{
            alignSelf: mine ? 'flex-end' : 'flex-start',
            backgroundColor: mine ? theme.color.primaryFill : theme.color.card,
            borderRadius: BUBBLE_RADIUS,
            paddingHorizontal: 14,
            paddingVertical: 9,
          }}
        >
          <Text style={[theme.text.body, { color: mine ? theme.color.onPrimary : theme.color.ink }]}>{message.content}</Text>
        </View>

        {plate !== undefined && plate !== null && message.id !== undefined && (
          <PlateCard key={noted ? 'noted' : 'open'} plate={plate} noted={noted} onNote={() => onNotePlate(message.id!)} />
        )}

        {message.meals.map((meal) => (
          <MealCard key={`${meal.id}-${meal.action}`} meal={meal} onUndo={onUndo} />
        ))}
      </View>
    </>
  );
});

/**
 * Keeps its own letters, so typing redraws this bar and not the thread. A
 * chip that starts a sentence hands its words in through seed.
 */
const Composer = memo(function Composer({
  busy,
  seed,
  onSend,
}: {
  busy: boolean;
  seed: { text: string; at: number } | null;
  onSend: (text: string) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const input = useRef<TextInputInstance>(null);
  const [draft, setDraft] = useState('');
  const remaining = useCoachStore((state) => state.remaining);
  // A sheet starts below the top of the screen, which throws KeyboardAvoidingView's
  // arithmetic off; the bar rides the keyboard's own height instead, frame by frame.
  const keyboard = useAnimatedKeyboard();
  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(keyboard.height.value + 8, insets.bottom, 8),
  }));

  useEffect(() => {
    if (seed === null) return;
    setDraft(seed.text);
    input.current?.focus();
  }, [seed]);

  // A question that went unanswered comes back here, ready to send again.
  const failed = useCoachStore((state) => state.failed);
  useEffect(() => {
    if (failed !== null) setDraft(failed);
  }, [failed]);

  const blocked = draft.trim().length < 2 || busy;

  return (
    <Animated.View
      style={[
        {
          paddingHorizontal: 12,
          paddingTop: theme.space.sm,
          gap: 4,
          backgroundColor: theme.color.background,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
        },
        lift,
      ]}
    >
      <View
        style={{
          backgroundColor: theme.color.card,
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: 8,
          borderRadius: 24,
          paddingLeft: 16,
          paddingRight: 5,
          paddingVertical: 5,
        }}
      >
        <TextInput
          ref={input}
          value={draft}
          onChangeText={setDraft}
          placeholder="Écris à ton coach"
          accessibilityLabel="Ton message au coach"
          placeholderTextColor={theme.color.inkSecondary}
          multiline
          style={{
            flex: 1,
            minHeight: 38,
            maxHeight: 120,
            paddingTop: 9,
            paddingBottom: 9,
            ...theme.text.body,
            color: theme.color.ink,
          }}
        />
        <Tap
          disabled={blocked}
          dim={false}
          onPress={() => {
            const text = draft.trim();
            setDraft('');
            onSend(text);
          }}
          accessibilityLabel="Envoyer"
          hitSlop={4}
          style={{
            width: 38,
            height: 38,
            borderRadius: 999,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: blocked ? theme.color.track : theme.color.primaryFill,
          }}
        >
          <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={blocked ? theme.color.inkSecondary : theme.color.onPrimary} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M12 19V5M6 11l6-6 6 6" />
          </Svg>
        </Tap>
      </View>
      {remaining !== null && Number.isFinite(remaining) && (
        <Text style={[theme.text.caption, { fontSize: 12, textAlign: 'center', color: theme.color.inkSecondary }]}>
          {`${remaining} ${remaining === 1 ? 'demande restante' : 'demandes restantes'} cette semaine`}
        </Text>
      )}
    </Animated.View>
  );
});

/** Next questions under the last answer, one tap each. */
const Chips = memo(function Chips({
  chips,
  onPick,
}: {
  chips: Suggestion[];
  onPick: (chip: Suggestion) => void;
}) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {chips.map((chip) => (
        <Tap
          key={chip.label}
          onPress={() => onPick(chip)}
          accessibilityHint={chip.draft !== undefined ? 'Commence la phrase dans le champ' : 'Envoie la question au coach'}
          style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 13, borderRadius: theme.radius.pill, backgroundColor: theme.color.card }}
          hitSlop={4}
        >
          <Text style={[theme.text.meta, { color: theme.color.accentText }]}>{chip.label}</Text>
        </Tap>
      ))}
    </View>
  );
});

export default function CoachScreen() {
  const theme = useTheme();
  const sheetTop = useSheetTop();
  const scroll = useRef<ScrollViewInstance>(null);
  const [seed, setSeed] = useState<{ text: string; at: number } | null>(null);
  // A question handed over from another screen lands in the field, unsent.
  const { ask: handed } = useLocalSearchParams<{ ask?: string }>();
  useEffect(() => {
    if (handed === undefined || handed === '') return;
    setSeed({ text: handed, at: Date.now() });
    router.setParams({ ask: '' });
  }, [handed]);
  const { status, messages, lever } = useCoachStore(
    useShallow((state) => ({ status: state.status, messages: state.messages, lever: state.lever })),
  );
  const { load, ask, clear, undo } = useCoachStore.getState();
  const progress = useProgressStore((state) => state.progress);
  const loadProgress = useProgressStore((state) => state.load);
  const summary = useDayStore((state) => state.summary);

  // The count left and a fresh start, asked for rarely.
  const openMenu = () => {
    const remaining = useCoachStore.getState().remaining;
    Alert.alert(
      'Ton coach',
      remaining !== null && Number.isFinite(remaining) ? `${remaining} ${remaining === 1 ? 'demande restante' : 'demandes restantes'} cette semaine.` : undefined,
      [
        { text: 'Fermer', style: 'cancel' },
        ...(useCoachStore.getState().messages.length > 0
          ? [
              {
                text: 'Nouvelle conversation',
                style: 'destructive' as const,
                onPress: () =>
                  Alert.alert(
                    'Nouvelle conversation\u202f?',
                    'Ce que vous vous êtes dit sera effacé. Ton coach garde tes repas et ton objectif.',
                    [
                      { text: 'Annuler', style: 'cancel' },
                      { text: 'Effacer', style: 'destructive', onPress: () => void clear() },
                    ],
                  ),
              },
            ]
          : []),
      ],
    );
  };
  const loadDay = useDayStore((state) => state.load);

  useEffect(() => {
    void load();
    void loadDay(todayKey());
    void loadProgress();
  }, [load, loadDay, loadProgress]);

  const send = useCallback(
    async (text: string) => {
      // The compass asks too, and must not cut in on an answer being written.
      if (useCoachStore.getState().status === 'sending') return;
      const lastLever = useCoachStore.getState().lever;
      await ask(text);
      const after = useCoachStore.getState();
      const answer = after.messages.at(-1);
      if (answer?.role === 'assistant') AccessibilityInfo.announceForAccessibility(answer.content);
      if ((after.messages.at(-1)?.meals.length ?? 0) > 0) {
        await Promise.all([loadDay(todayKey()), loadProgress()]);
      } else if (after.lever !== lastLever) {
        await loadProgress();
      }
    },
    [ask, loadDay, loadProgress],
  );
  const askFromCompass = useCallback((text: string) => void send(text), [send]);
  const pick = useCallback(
    (chip: Suggestion) => {
      if (chip.draft !== undefined) setSeed({ text: chip.draft, at: Date.now() });
      else void send(chip.label);
    },
    [send],
  );
  const takeBack = useCallback(
    (mealId: string) => {
      void undo(mealId).then((done) => {
        if (done) void loadDay(todayKey());
      });
    },
    [undo, loadDay],
  );

  const notePlate = useCallback(
    (messageId: string) => {
      void useCoachStore
        .getState()
        .notePlate(messageId)
        .then((outcome) => {
          if (outcome === 'noted') void Promise.all([loadDay(todayKey()), loadProgress()]);
          else
            Alert.alert(
              outcome === 'quota' ? "Plus d'analyse aujourd'hui" : "L'assiette n'a pas été notée",
              outcome === 'quota'
                ? "Elles reviennent demain. Tu peux la noter à la main."
                : 'Réessaie dans un instant.',
            );
        });
    },
    [loadDay, loadProgress],
  );

  // One scroll at most every quarter second while an answer streams in, and
  // always one after the last change, so the end stays in view without a
  // fresh animation per chunk.
  const follow = useRef<ReturnType<typeof setTimeout> | null>(null);
  const followEnd = useCallback(() => {
    if (follow.current !== null) return;
    follow.current = setTimeout(() => {
      follow.current = null;
      scroll.current?.scrollToEnd({ animated: true });
    }, 250);
  }, []);
  useEffect(
    () => () => {
      if (follow.current !== null) clearTimeout(follow.current);
    },
    [],
  );

  // Recomputed when the day moves or the thread grows, not on every render.
  const skipped = useMeStore((state) => state.profile?.skippedMoments);
  const chips = useMemo(
    () => suggestionsFor(summary, new Date(), skipped),
    [summary, skipped, messages.length],
  );
  // Under an answer, two next steps are enough, and never a question the thread already asked.
  const followUps = useMemo(() => {
    const asked = new Set(messages.filter((message) => message.role === 'user').map((message) => message.content.trim()));
    return chips.filter((chip) => !asked.has(chip.label)).slice(0, 2);
  }, [chips, messages]);
  const stamps = useMemo(() => {
    const now = new Date();
    return messages.map((message, index) =>
      index === 0 || Date.parse(message.createdAt) - Date.parse(messages[index - 1].createdAt) > STAMP_GAP_MS
        ? stampOf(message.createdAt, now)
        : null,
    );
  }, [messages]);

  const empty = messages.length === 0;
  const glassButton = { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View style={{ paddingTop: sheetTop, paddingHorizontal: theme.space.screen, paddingBottom: theme.space.sm, flexDirection: 'row', alignItems: 'center' }}>
        <Tap onPress={() => router.back()} accessibilityLabel="Fermer le coach">
          <Glass interactive style={glassButton}>
            <Icon name="close" size={17} weight="bold" color={theme.color.ink} />
          </Glass>
        </Tap>
        <View style={{ flex: 1, alignItems: 'center', gap: 1 }}>
          {!empty && (
            <>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Monogram size={30} />
              </View>
              <Text accessibilityRole="header" style={[theme.text.caption, { fontSize: 12, ...theme.font.bodyHeavy, color: theme.color.ink }]}>
                Ton coach
              </Text>
            </>
          )}
        </View>
        {empty ? (
          <View style={{ width: 44 }} />
        ) : (
          <Tap onPress={openMenu} accessibilityLabel="Plus d'options">
            <Glass interactive style={glassButton}>
              <Icon name="more" size={19} weight="bold" color={theme.color.ink} />
            </Glass>
          </Tap>
        )}
      </View>

      {!empty && (
        <View style={{ marginHorizontal: theme.space.screen, marginBottom: theme.space.xs }}>
          <CoachCompass progress={progress} lever={lever} today={todayKey()} onAsk={askFromCompass} />
        </View>
      )}

      <ScrollView
        ref={scroll}
        onContentSizeChange={empty ? undefined : followEnd}
        // The keyboard shrinks the thread without changing its content: keep the end in view.
        onLayout={empty ? undefined : () => scroll.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.sm, paddingBottom: theme.space.lg, gap: 8 }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        {empty && (
          <>
            <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: theme.space.xl, marginBottom: theme.space.sm }}>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Monogram size={64} />
              </View>
              <Text accessibilityRole="header" style={[theme.text.heading, { color: theme.color.ink }]}>
                Ton coach
              </Text>
              {status !== 'loading' && status !== 'error' && (
                <Text style={[theme.text.label, { ...theme.font.body, textAlign: 'center', color: theme.color.inkSecondary }]}>
                  Pose-moi une question, ou dis-moi ce que tu as mangé.
                </Text>
              )}
            </View>

            <CoachCompass progress={progress} lever={lever} today={todayKey()} onAsk={askFromCompass} foldable={false} />

            {status !== 'loading' && status !== 'error' && chips.length > 0 && (
              <>
                <Eyebrow style={{ marginTop: theme.space.md, marginHorizontal: theme.space.lg }}>Par exemple</Eyebrow>
                <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' }}>
                  {chips.map((suggestion, index) => (
                    <Tap
                      key={suggestion.label}
                      onPress={() => pick(suggestion)}
                      dim={false}
                      accessibilityHint={suggestion.draft !== undefined ? 'Commence la phrase dans le champ' : 'Envoie la question au coach'}
                      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: theme.space.lg, paddingRight: theme.space.lg, paddingVertical: 11, borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth, borderTopColor: theme.color.line }}
                    >
                      <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>{suggestion.label}</Text>
                      <Icon name="chevron" color={theme.color.inkTertiary} size={14} weight="bold" />
                    </Tap>
                  ))}
                </View>
              </>
            )}
          </>
        )}

        {messages.map((message, index) => (
          <Bubble key={`${message.createdAt}-${index}`} message={message} stamp={stamps[index]} onUndo={takeBack} onNotePlate={notePlate} />
        ))}

        {!empty && (status === 'ready' || status === 'idle') && <Chips chips={followUps} onPick={pick} />}

        {status === 'sending' && <Answer />}

        {(status === 'error' || status === 'offline') && (
          <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: theme.space.lg, gap: 6 }}>
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
              {status === 'offline' ? 'Pas de réseau' : "Ta question n'est pas partie"}
            </Text>
            <Text style={[theme.text.label, { ...theme.font.body, color: theme.color.inkSecondary }]}>
              {status === 'offline'
                ? "Ta question attend dans le champ, rien n'a été décompté."
                : "Renvoie-la quand tu veux, rien n'a été décompté."}
            </Text>
            <Button label="Recharger la conversation" variant="secondary" size="compact" style={{ alignSelf: 'flex-start', marginTop: 6 }} onPress={() => void load()} />
          </View>
        )}

        {status === 'quota' && (
          <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: theme.space.lg, gap: 6 }}>
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>Tes demandes de la semaine sont passées</Text>
            <Text style={[theme.text.label, { ...theme.font.body, color: theme.color.inkSecondary }]}>
              Elles reviennent lundi.
            </Text>
            <Button
              label="Découvrir Gloups illimité"
              variant="secondary"
              size="compact"
              style={{ alignSelf: 'flex-start', marginTop: 6 }}
              onPress={() => router.push({ pathname: '/paywall', params: { reason: 'coach' } })}
            />
          </View>
        )}
      </ScrollView>

      <Composer busy={status === 'sending'} seed={seed} onSend={send} />
    </View>
  );
}
