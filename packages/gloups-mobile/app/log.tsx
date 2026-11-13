import type {
  DaySummary,
  FavoriteLine,
  MealItem,
  MealType,
} from "@gloups/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";

import { AddFoodSheet } from "@/components/add-food-sheet";
import { AnalysingSheet } from "@/components/analysing-sheet";
import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { CorrectionSheet } from "@/components/correction-sheet";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { MealResult } from "@/components/meal-result";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { UndoRemove } from "@/components/undo-remove";
import { formatCalories, formatKcal } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useAnalysisStore } from "@/store/analysis";
import type { AnalysisPhase, QuotaState } from "@/store/analysis";
import { useDayStore, todayKey } from "@/store/day";
import { useHabitsStore } from "@/store/habits";
import type { Habit } from "@/store/habits";
import { quotaLabel, useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

const SUGGESTIONS = ["coffee", "apple", "croissant", "pasta", "wine"] as const;

type Trouble =
  | "quota"
  | "unreadable"
  | "nofood"
  | "unavailable"
  | "queued"
  | "error";

/** Each way an analysis can end without a plate; its title is also what VoiceOver says. */
const TROUBLE: Record<Trouble, IconName> = {
  error: "warning",
  nofood: "forkKnife",
  queued: "offline",
  quota: "hourglass",
  unavailable: "clock",
  unreadable: "eyeSlash",
};

const isTrouble = (phase: AnalysisPhase): phase is Trouble => phase in TROUBLE;

const QuickMealView = ({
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
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      disabled={busy}
      dim={!mine}
      onPress={() => onLog(habit.id)}
      accessibilityLabel={t("logging.log.again", { title: habit.title })}
      accessibilityState={{ busy: mine, disabled: busy }}
      style={{
        alignItems: "center",
        borderTopColor: theme.color.line,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        flexDirection: "row",
        gap: 10,
        minHeight: 52,
        paddingRight: theme.space.lg,
        paddingVertical: 10,
      }}
    >
      <Icon
        name={habit.favorite ? "star" : "clock"}
        size={16}
        weight="light"
        color={habit.favorite ? theme.color.accent : theme.color.inkSecondary}
        fill={habit.favorite ? theme.color.accent : "none"}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[theme.text.body, { color: theme.color.ink }]}>
          {habit.title}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {habit.detail}
        </Text>
      </View>
      {mine ? (
        <ActivityIndicator color={theme.color.accentText} />
      ) : (
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {formatCalories(habit.totalKcal)}
        </Text>
      )}
    </Tap>
  );
};

const QuickMeal = memo(QuickMealView);

/**
 * The commonest entry, in one gesture. Logging is the first thing people
 * give up on, and a meal already agreed needs no model to be logged again.
 */
const HabitsView = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const habits = useHabitsStore((state) => state.habits);
  const logging = useHabitsStore((state) => state.logging);
  const [failed, setFailed] = useState(false);

  const again = useCallback(async (id: string) => {
    // Two taps in one frame both arrive before the rows grey out.
    if (useHabitsStore.getState().logging !== null) {
      return;
    }

    setFailed(false);
    const result = await useHabitsStore.getState().log(id);

    if (result.status === "error") {
      setFailed(true);

      return;
    }

    router.back();
    announceLogged(result);
  }, []);

  if (habits.length === 0) {
    return null;
  }

  return (
    <View style={{ gap: theme.space.sm }}>
      <Eyebrow style={{ marginLeft: theme.space.lg }}>
        {t("logging.log.habits")}
      </Eyebrow>
      <View
        style={{
          backgroundColor: theme.color.card,
          borderCurve: "continuous",
          borderRadius: theme.radius.card,
          overflow: "hidden",
          paddingLeft: theme.space.lg,
        }}
      >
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
        <Text
          accessibilityRole="alert"
          style={[
            theme.text.caption,
            { color: theme.color.danger, marginLeft: theme.space.lg },
          ]}
        >
          {t("logging.log.habitFailed")}
        </Text>
      )}
    </View>
  );
};

const Habits = memo(HabitsView);

/**
 * Keeps its own letters, so typing redraws this and not the sheet. A
 * suggestion fills the field the same way.
 */
const ComposerView = ({
  initial,
  date,
  onAnalyse,
}: {
  initial: string;
  /** A past day: its habits would log now, so they are left out. */
  date?: string;
  onAnalyse: (text: string) => Promise<void>;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const quota = quotaLabel(useMeStore((state) => state.analyses));
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const written = text.trim();

  return (
    <>
      <ScrollView
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: theme.space.md }}>
          <Text
            accessibilityRole="header"
            style={[theme.text.heading, { color: theme.color.ink }]}
          >
            {t("logging.log.question")}
          </Text>

          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus
            multiline
            placeholder={t("logging.log.placeholder")}
            placeholderTextColor={theme.color.inkSecondary}
            accessibilityLabel={t("logging.log.inputLabel")}
            style={{
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: 18,
              minHeight: 88,
              paddingBottom: 14,
              paddingHorizontal: theme.space.lg,
              paddingTop: 14,
              ...theme.text.body,
              color: theme.color.ink,
              textAlignVertical: "top",
            }}
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -theme.space.screen }}
            contentContainerStyle={{
              gap: theme.space.sm,
              paddingHorizontal: theme.space.screen,
            }}
          >
            {SUGGESTIONS.map((id) => t(`logging.log.suggestions.${id}`)).map(
              (suggestion) => (
                <Tap
                  key={suggestion}
                  onPress={() => setText(suggestion)}
                  style={{
                    backgroundColor: theme.color.card,
                    borderRadius: theme.radius.pill,
                    justifyContent: "center",
                    minHeight: 36,
                    paddingHorizontal: 14,
                  }}
                  hitSlop={4}
                >
                  <Text
                    style={[
                      theme.text.label,
                      { color: theme.color.ink, fontWeight: "400" },
                    ]}
                  >
                    {suggestion}
                  </Text>
                </Tap>
              )
            )}
          </ScrollView>
        </View>

        {date === undefined && <Habits />}

        <Tap
          onPress={() =>
            router.push({
              params: { date, q: written.length > 0 ? written : undefined },
              pathname: "/manual",
            })
          }
          style={{
            alignItems: "center",
            backgroundColor: theme.color.card,
            borderCurve: "continuous",
            borderRadius: theme.radius.card,
            flexDirection: "row",
            gap: 10,
            minHeight: 48,
            paddingHorizontal: theme.space.lg,
          }}
        >
          <Icon name="pencil" size={17} color={theme.color.accentText} />
          <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
            {t("logging.log.manual")}
          </Text>
          <Icon
            name="chevron"
            size={13}
            weight="bold"
            color={theme.color.inkTertiary}
          />
        </Tap>
      </ScrollView>

      {/* The accessory that rides on the keyboard: the quota beside the one action it spends. */}
      <BottomBar style={{ alignItems: "center", flexDirection: "row" }}>
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, flex: 1 },
          ]}
        >
          {quota ?? ""}
        </Text>
        <Button
          label={t("logging.photoConfirmation.analyse")}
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
};

const Composer = memo(ComposerView);

/** How an analysis ended without a plate, and the way on from there. */
const TroublePanel = ({
  phase,
  date,
  onClose,
  onReset,
  onRetry,
}: {
  phase: Trouble;
  date?: string;
  onClose: () => void;
  onReset: () => void;
  onRetry: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  const trouble = {
    body: t(`logging.log.trouble.${phase}.body`),
    icon: TROUBLE[phase],
    title: t(`logging.log.trouble.${phase}.title`),
  };

  return (
    <View style={{ alignItems: "center", paddingHorizontal: 32 }}>
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.surface,
          borderRadius: 26,
          height: 52,
          justifyContent: "center",
          width: 52,
        }}
      >
        <Icon name={trouble.icon} size={24} color={theme.color.accentText} />
      </View>
      <Text
        accessibilityRole="header"
        style={[
          theme.text.heading,
          {
            color: theme.color.ink,
            marginTop: theme.space.md,
            textAlign: "center",
          },
        ]}
      >
        {trouble.title}
      </Text>
      <Text
        style={[
          theme.text.body,
          {
            color: theme.color.inkSecondary,
            marginTop: theme.space.sm,
            textAlign: "center",
          },
        ]}
      >
        {trouble.body}
      </Text>
      <View
        style={{
          alignSelf: "stretch",
          gap: theme.space.sm,
          marginTop: theme.space.xl,
        }}
      >
        {phase === "quota" && (
          <>
            <Button
              label={t("logging.log.manualShort")}
              icon="pencil"
              onPress={() =>
                router.replace({
                  params: { date },
                  pathname: "/manual",
                })
              }
            />
            <Button
              label={t("logging.log.options")}
              variant="secondary"
              onPress={() => router.replace("/paywall")}
            />
          </>
        )}
        {phase === "unreadable" && (
          <>
            <Button
              label={t("logging.photoConfirmation.retakeLabel")}
              icon="camera"
              onPress={() =>
                router.replace({
                  params: { date },
                  pathname: "/camera",
                })
              }
            />
            <Button
              label={t("logging.productScreen.describe")}
              icon="keyboard"
              variant="secondary"
              onPress={() => onReset()}
            />
          </>
        )}
        {phase === "nofood" && (
          <Button label={t("logging.log.restart")} onPress={onReset} />
        )}
        {/* The same sentence or the same photo, under the same name: nothing to redo. */}
        {(phase === "error" || phase === "unavailable") && (
          <Button label={t("common.retry")} onPress={onRetry} />
        )}
        {phase === "queued" && (
          <Button label={t("common.close")} onPress={onClose} />
        )}
      </View>
    </View>
  );
};

/** Under a logged meal: the analyses nearly spent, and what the day has left. */
const DoneNotes = ({
  quota,
  summary,
  date,
}: {
  quota: QuotaState | null;
  summary: DaySummary | null;
  date?: string;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <>
      {quota !== null && quota.remaining !== null && quota.remaining <= 1 && (
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, textAlign: "center" },
          ]}
        >
          {quotaLabel(quota)}
        </Text>
      )}
      {/* The meal is in the journal before this screen draws, so there is nothing to confirm: one button to leave. */}
      {summary !== null && date === undefined && (
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, textAlign: "center" },
          ]}
        >
          {summary.remainingKcal < 0
            ? t("logging.log.over", {
                kcal: formatKcal(-summary.remainingKcal),
              })
            : t("logging.log.left", {
                kcal: formatKcal(summary.remainingKcal),
              })}
        </Text>
      )}
    </>
  );
};

const LogScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  // A sentence written on the camera screen arrives with the route: the sheet
  // is where an analysis is watched, wherever it was asked for.
  const { q, date } = useLocalSearchParams<{ q?: string; date?: string }>();

  const eatenAt = useMemo(
    () => (date === undefined ? undefined : new Date(`${date}T12:00:00`)),
    [date]
  );

  const [asked, setAsked] = useState(q ?? "");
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
      addItems: state.addItems,
      analyseText: state.analyseText,
      answerCooking: state.answerCooking,
      applyTip: state.applyTip,
      confirmItem: state.confirmItem,
      correct: state.correct,
      meal: state.meal,
      phase: state.phase,
      photo: state.photo,
      quota: state.quota,
      removeItem: state.removeItem,
      reset: state.reset,
      resizeItem: state.resizeItem,
      retry: state.retry,
      setMoment: state.setMoment,
      setTime: state.setTime,
      startCorrection: state.startCorrection,
      streamedItems: state.streamedItems,
      swapItem: state.swapItem,
      tips: state.tips,
    }))
  );

  const loadDay = useDayStore((state) => state.load);
  const summary = useDayStore((state) => state.summary);
  const loadHabits = useHabitsStore((state) => state.load);
  const [adding, setAdding] = useState(false);
  const [addingFood, setAddingFood] = useState(false);
  const [removed, setRemoved] = useState<MealItem | null>(null);

  // A tip about a food taken off the plate, or answered away like the oil, has
  // nothing left to act on; of the rest, one is shown.
  const tip = useMemo(
    () =>
      tips.find((candidate) =>
        meal?.items.some(
          (item) => item.id === candidate.action.itemId && !item.hidden
        )
      ),
    [tips, meal]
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

      return analyseText(text, "text", eatenAt);
    },
    [analyseText, eatenAt]
  );

  useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  // The meal is in the journal before this screen draws, so the day it
  // changed is the one thing the screen can still tell.
  useEffect(() => {
    if (phase === "done") {
      void loadDay(todayKey());
    }
  }, [phase, loadDay]);

  // The outcome replaces the wait without a sound: VoiceOver has to be told.
  useEffect(() => {
    if (phase === "done") {
      const landed = useAnalysisStore.getState().meal;

      if (landed !== null) {
        AccessibilityInfo.announceForAccessibility(
          t("logging.log.done", { calories: formatCalories(landed.totalKcal) })
        );
      }

      return;
    }

    if (isTrouble(phase)) {
      AccessibilityInfo.announceForAccessibility(
        t(`logging.log.trouble.${phase}.title`)
      );
    }
  }, [phase, t]);

  useEffect(() => {
    if (started.current || q === undefined || q.trim().length < 2) {
      return;
    }

    started.current = true;
    void analyseText(q.trim(), "text", eatenAt);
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
  const onSwap = useCallback(
    (itemId: string, name: string) => {
      void swapItem(itemId, name);
    },
    [swapItem]
  );

  const onConfirm = useCallback(
    (itemId: string) => {
      void confirmItem(itemId);
    },
    [confirmItem]
  );

  const onResize = useCallback(
    (itemId: string, quantity: number, unit?: string) => {
      void resizeItem(itemId, quantity, unit);
    },
    [resizeItem]
  );

  const onRemove = useCallback(
    (itemId: string) => {
      setRemoved(
        useAnalysisStore
          .getState()
          .meal?.items.find((item) => item.id === itemId) ?? null
      );
      void removeItem(itemId);
    },
    [removeItem]
  );

  const onTime = useCallback(
    (at: Date) => {
      void setTime(at);
    },
    [setTime]
  );

  const onMealType = useCallback(
    (type: MealType) => {
      void setMoment(type);
    },
    [setMoment]
  );

  const onCooking = useCallback(
    (fat: boolean) => {
      void answerCooking(fat);
    },
    [answerCooking]
  );

  const trouble = isTrouble(phase) ? phase : undefined;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ backgroundColor: theme.color.background, flex: 1 }}
    >
      <SheetHeader
        onClose={close}
        title={phase === "idle" ? t("logging.log.title") : undefined}
      />

      {phase === "idle" ? (
        <Composer initial={asked} date={date} onAnalyse={analyse} />
      ) : (
        <>
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: trouble === undefined ? "flex-start" : "center",
              paddingBottom: 24,
            }}
            keyboardShouldPersistTaps="handled"
          >
            {phase === "analysing" && (
              <AnalysingSheet
                what={asked.length > 0 ? asked : undefined}
                photo={photo}
                items={streamedItems}
              />
            )}

            {phase === "done" && meal && (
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
                onCorrect={startCorrection}
                tip={tip}
                onTip={(picked) => {
                  void applyTip(picked);
                }}
              />
            )}

            {phase === "correcting" && (
              <CorrectionSheet
                onSubmit={(value) => {
                  void correct(value);
                }}
                onCancel={() => useAnalysisStore.setState({ phase: "done" })}
              />
            )}

            {trouble !== undefined && (
              <TroublePanel
                phase={trouble}
                date={date}
                onClose={close}
                onReset={reset}
                onRetry={() => {
                  void retry();
                }}
              />
            )}
          </ScrollView>

          {phase === "analysing" && (
            <BottomBar>
              {/* Leaving does not stop the analysis, and nothing else said so. */}
              <Button
                label={t("logging.log.background")}
                variant="secondary"
                accessibilityLabel={t("logging.log.backgroundLabel")}
                onPress={close}
              />
            </BottomBar>
          )}

          {phase === "done" && (
            <BottomBar>
              {removed !== null && meal !== null && (
                <UndoRemove
                  key={removed.id}
                  line={removed}
                  onExpire={() => setRemoved(null)}
                  onUndo={(line) => {
                    setRemoved(null);

                    // A removal that failed left the line where it was.
                    if (!meal.items.some((item) => item.id === removed.id)) {
                      void add({ items: [line] });
                    }
                  }}
                />
              )}
              <DoneNotes quota={quota} summary={summary} date={date} />
              <Button
                label={t("common.done")}
                icon="check"
                haptic
                onPress={confirm}
              />
            </BottomBar>
          )}
        </>
      )}

      <AddFoodSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onPick={(line) => {
          void add({ items: [line] });
        }}
        onDescribe={(described) => {
          void add({ text: described });
        }}
      />
    </KeyboardAvoidingView>
  );
};

export default LogScreen;
