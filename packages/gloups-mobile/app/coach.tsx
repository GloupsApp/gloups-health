import { router, useLocalSearchParams } from "expo-router";
import type { TFunction } from "i18next";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { ScrollViewInstance, TextInputInstance } from "react-native";
import Animated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/button";
import { CoachCompass } from "@/components/coach-compass";
import {
  Answer,
  BUBBLE_RADIUS,
  MealCard,
  PlateCard,
} from "@/components/coach/cards";
import { Glass } from "@/components/glass";
import { GloupMark } from "@/components/gloup-mark";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { dateFormat } from "@/i18n/format";
import { formatTime } from "@/lib/format";
import { useSheetTop } from "@/lib/sheet";
import { useCoachStore, suggestionsFor } from "@/store/coach";
import type { CoachMessage, Suggestion } from "@/store/coach";
import { useDayStore, todayKey } from "@/store/day";
import { useMeStore } from "@/store/me";
import { useProgressStore } from "@/store/progress";
import { useTheme } from "@/theme/use-theme";

/** A pause this long in the thread gets its time written above the next message. */
const STAMP_GAP_MS = 60 * 60_000;
const NO_CHIPS: Suggestion[] = [];

/** "Aujourd'hui 18 h 52", "Hier 9 h 05", "12 octobre 18 h 52". */
const stampOf = (createdAt: string, now: Date, t: TFunction): string => {
  const at = new Date(createdAt);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);

  const time = formatTime(at);

  if (at >= midnight) {
    return `${t("planning.coach.stamp.today")} ${time}`;
  }

  if (at.getTime() >= midnight.getTime() - 86_400_000) {
    return `${t("planning.coach.stamp.yesterday")} ${time}`;
  }

  return `${dateFormat({ day: "numeric", month: "long" }).format(at)} ${time}`;
};

const BubbleComponent = ({
  message,
  stamp,
  onUndo,
  onNotePlate,
}: {
  message: CoachMessage;
  stamp: string | null;
  onUndo: (mealId: string) => void;
  onNotePlate: (messageId: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const mine = message.role === "user";
  const { id: messageId, plate } = message;

  const noted =
    plate?.mealId !== undefined &&
    message.meals.some(
      (meal) => meal.id === plate.mealId && meal.undone !== true
    );

  return (
    <>
      {stamp !== null && (
        <Text
          style={[
            theme.text.caption,
            {
              color: theme.color.inkSecondary,
              fontSize: 12,
              marginTop: 4,
              textAlign: "center",
            },
          ]}
        >
          {stamp}
        </Text>
      )}
      <View
        style={{
          alignSelf: mine ? "flex-end" : "flex-start",
          gap: 6,
          maxWidth: mine ? "78%" : "84%",
        }}
      >
        <View
          style={{
            alignItems: "flex-end",
            alignSelf: mine ? "flex-end" : "flex-start",
            flexDirection: "row",
            gap: 6,
          }}
        >
          {!mine && <GloupMark size={26} />}
          <View
            accessible
            accessibilityLabel={t(
              mine
                ? "planning.coach.bubble.you"
                : "planning.coach.bubble.coach",
              { content: message.content }
            )}
            style={{
              backgroundColor: mine
                ? theme.color.primaryFill
                : theme.color.card,
              borderRadius: BUBBLE_RADIUS,
              flexShrink: 1,
              paddingHorizontal: 14,
              paddingVertical: 9,
            }}
          >
            <Text
              style={[
                theme.text.body,
                { color: mine ? theme.color.onPrimary : theme.color.ink },
              ]}
            >
              {message.content}
            </Text>
          </View>
        </View>

        {plate !== undefined && plate !== null && messageId !== undefined && (
          <PlateCard
            key={noted ? "noted" : "open"}
            plate={plate}
            noted={noted}
            onNote={() => onNotePlate(messageId)}
          />
        )}

        {message.meals.map((meal) => (
          <MealCard
            key={`${meal.id}-${meal.action}`}
            meal={meal}
            onUndo={onUndo}
          />
        ))}
      </View>
    </>
  );
};

const Bubble = memo(BubbleComponent);

/** Next questions, one tap each, in a row above the field. */
const ChipsComponent = ({
  chips,
  onPick,
}: {
  chips: Suggestion[];
  onPick: (chip: Suggestion) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -12 }}
      contentContainerStyle={{
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 4,
      }}
    >
      {chips.map((chip) => (
        <Tap
          key={chip.label}
          onPress={() => onPick(chip)}
          accessibilityHint={
            chip.draft === undefined
              ? t("planning.coach.chips.sendHint")
              : t("planning.coach.chips.draftHint")
          }
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.pill,
            justifyContent: "center",
            minHeight: 36,
            paddingHorizontal: 13,
          }}
          hitSlop={4}
        >
          <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
            {chip.label}
          </Text>
        </Tap>
      ))}
    </ScrollView>
  );
};

const Chips = memo(ChipsComponent);

/**
 * Keeps its own letters, so typing redraws this bar and not the thread. A
 * chip that starts a sentence hands its words in through seed.
 */
const ComposerComponent = ({
  busy,
  seed,
  chips,
  onPick,
  onSend,
}: {
  busy: boolean;
  seed: { text: string } | null;
  chips: Suggestion[];
  onPick: (chip: Suggestion) => void;
  onSend: (text: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const input = useRef<TextInputInstance>(null);
  // A question that went unanswered comes back here, ready to send again.
  const failed = useCoachStore((state) => state.failed);
  const [draft, setDraft] = useState(() => failed ?? seed?.text ?? "");
  // A new seed or a new failure replaces the letters, the failure last.
  const [seenSeed, setSeenSeed] = useState(seed);
  const [seenFailed, setSeenFailed] = useState(failed);

  if (seed !== seenSeed || failed !== seenFailed) {
    setSeenSeed(seed);
    setSeenFailed(failed);

    if (failed !== seenFailed && failed !== null) {
      setDraft(failed);
    } else if (seed !== seenSeed && seed !== null) {
      setDraft(seed.text);
    }
  }

  const remaining = useCoachStore((state) => state.remaining);
  // A sheet starts below the top of the screen, which throws KeyboardAvoidingView's
  // arithmetic off; the bar rides the keyboard's own height instead, frame by frame.
  const keyboard = useAnimatedKeyboard();

  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(keyboard.height.value + 8, insets.bottom, 8),
  }));

  useEffect(() => {
    if (seed !== null) {
      input.current?.focus();
    }
  }, [seed]);

  const blocked = draft.trim().length < 2 || busy;

  return (
    <Animated.View
      style={[
        {
          backgroundColor: theme.color.background,
          borderTopColor: theme.color.line,
          borderTopWidth: StyleSheet.hairlineWidth,
          gap: 4,
          paddingHorizontal: 12,
          paddingTop: theme.space.sm,
        },
        lift,
      ]}
    >
      {chips.length > 0 && <Chips chips={chips} onPick={onPick} />}
      <View
        style={{
          alignItems: "flex-end",
          backgroundColor: theme.color.card,
          borderRadius: 24,
          flexDirection: "row",
          gap: 8,
          paddingLeft: 16,
          paddingRight: 5,
          paddingVertical: 5,
        }}
      >
        <TextInput
          ref={input}
          value={draft}
          onChangeText={setDraft}
          placeholder={t("planning.coach.composer.placeholder")}
          accessibilityLabel={t("planning.coach.composer.a11y")}
          placeholderTextColor={theme.color.inkSecondary}
          multiline
          style={{
            flex: 1,
            maxHeight: 120,
            minHeight: 38,
            paddingBottom: 9,
            paddingTop: 9,
            ...theme.text.body,
            color: theme.color.ink,
          }}
        />
        <Tap
          disabled={blocked}
          dim={false}
          onPress={() => {
            const text = draft.trim();
            setDraft("");
            onSend(text);
          }}
          accessibilityLabel={t("planning.coach.composer.send")}
          hitSlop={4}
          style={{
            alignItems: "center",
            backgroundColor: blocked
              ? theme.color.track
              : theme.color.primaryFill,
            borderRadius: 999,
            height: 38,
            justifyContent: "center",
            width: 38,
          }}
        >
          <Svg
            width={19}
            height={19}
            viewBox="0 0 24 24"
            fill="none"
            stroke={blocked ? theme.color.inkSecondary : theme.color.onPrimary}
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <Path d="M12 19V5M6 11l6-6 6 6" />
          </Svg>
        </Tap>
      </View>
      {/* The full count lives in the menu; the field only warns when it runs low. */}
      {remaining !== null && remaining <= 2 && (
        <Text
          style={[
            theme.text.caption,
            {
              color: theme.color.inkSecondary,
              fontSize: 12,
              textAlign: "center",
            },
          ]}
        >
          {t("planning.coach.composer.remaining", { count: remaining })}
        </Text>
      )}
    </Animated.View>
  );
};

const Composer = memo(ComposerComponent);

const CoachScreen = () => {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const sheetTop = useSheetTop();
  const scroll = useRef<ScrollViewInstance>(null);
  // A question handed over from another screen lands in the field, unsent.
  const { ask: handed } = useLocalSearchParams<{ ask?: string }>();

  const [seed, setSeed] = useState<{ text: string } | null>(() =>
    handed === undefined || handed === "" ? null : { text: handed }
  );

  const [seenHanded, setSeenHanded] = useState(handed);

  if (handed !== seenHanded) {
    setSeenHanded(handed);

    if (handed !== undefined && handed !== "") {
      setSeed({ text: handed });
    }
  }

  useEffect(() => {
    if (handed === undefined || handed === "") {
      return;
    }

    router.setParams({ ask: "" });
  }, [handed]);

  const { status, messages, lever, load, ask, clear, undo } = useCoachStore(
    useShallow((state) => ({
      ask: state.ask,
      clear: state.clear,
      lever: state.lever,
      load: state.load,
      messages: state.messages,
      status: state.status,
      undo: state.undo,
    }))
  );

  const progress = useProgressStore((state) => state.progress);
  const loadProgress = useProgressStore((state) => state.load);
  const summary = useDayStore((state) => state.summary);

  // The count left and a fresh start, asked for rarely.
  const openMenu = () => {
    const { remaining } = useCoachStore.getState();
    Alert.alert(
      t("planning.coach.title"),
      remaining !== null && Number.isFinite(remaining)
        ? `${t("planning.coach.composer.remaining", { count: remaining })}.`
        : undefined,
      [
        { style: "cancel", text: t("common.close") },
        ...(useCoachStore.getState().messages.length > 0
          ? [
              {
                onPress: () =>
                  Alert.alert(
                    t("planning.coach.menu.confirmTitle"),
                    t("planning.coach.menu.confirmMessage"),
                    [
                      { style: "cancel", text: t("common.cancel") },
                      {
                        onPress: () => {
                          void clear();
                        },
                        style: "destructive",
                        text: t("planning.coach.menu.erase"),
                      },
                    ]
                  ),
                style: "destructive" as const,
                text: t("planning.coach.menu.newConversation"),
              },
            ]
          : []),
      ]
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
      if (useCoachStore.getState().status === "sending") {
        return;
      }

      const lastLever = useCoachStore.getState().lever;
      await ask(text);
      const after = useCoachStore.getState();
      const answer = after.messages.at(-1);

      if (answer?.role === "assistant") {
        AccessibilityInfo.announceForAccessibility(answer.content);
      }

      if ((after.messages.at(-1)?.meals.length ?? 0) > 0) {
        await Promise.all([loadDay(todayKey()), loadProgress()]);
      } else if (after.lever !== lastLever) {
        await loadProgress();
      }
    },
    [ask, loadDay, loadProgress]
  );

  const askFromCompass = useCallback(
    (text: string) => {
      void send(text);
    },
    [send]
  );

  const pick = useCallback(
    (chip: Suggestion) => {
      if (chip.draft === undefined) {
        void send(chip.label);
      } else {
        setSeed({ text: chip.draft });
      }
    },
    [send]
  );

  const takeBack = useCallback(
    (mealId: string) => {
      const takeBackMeal = async () => {
        if (await undo(mealId)) {
          void loadDay(todayKey());
        }
      };

      void takeBackMeal();
    },
    [undo, loadDay]
  );

  const notePlate = useCallback(
    (messageId: string) => {
      const note = async () => {
        const outcome = await useCoachStore.getState().notePlate(messageId);

        if (outcome === "noted") {
          void Promise.all([loadDay(todayKey()), loadProgress()]);
        } else {
          Alert.alert(
            outcome === "quota"
              ? t("planning.coach.notePlate.quotaTitle")
              : t("planning.coach.notePlate.errorTitle"),
            outcome === "quota"
              ? t("planning.coach.notePlate.quotaMessage")
              : t("planning.coach.notePlate.errorMessage")
          );
        }
      };

      void note();
    },
    [loadDay, loadProgress, t]
  );

  // One scroll at most every quarter second while an answer streams in, and
  // always one after the last change, so the end stays in view without a
  // fresh animation per chunk.
  const follow = useRef<ReturnType<typeof setTimeout> | null>(null);

  const followEnd = useCallback(() => {
    if (follow.current !== null) {
      return;
    }

    follow.current = setTimeout(() => {
      follow.current = null;
      scroll.current?.scrollToEnd({ animated: true });
    }, 250);
  }, []);

  useEffect(
    () => () => {
      if (follow.current !== null) {
        clearTimeout(follow.current);
      }
    },
    []
  );

  // The clock the chips and stamps read: taken again when the thread grows or
  // the language changes, so they are not recomputed on every render.
  const [now, setNow] = useState(() => new Date());
  useEffect(
    () =>
      useCoachStore.subscribe((state, previous) => {
        if (state.messages.length !== previous.messages.length) {
          setNow(new Date());
        }
      }),
    []
  );
  useEffect(() => {
    const changed = () => setNow(new Date());
    i18n.on("languageChanged", changed);

    return () => i18n.off("languageChanged", changed);
  }, [i18n]);
  const skipped = useMeStore((state) => state.profile?.skippedMoments);

  const chips = useMemo(
    () => suggestionsFor(summary, now, skipped),
    [summary, now, skipped]
  );

  // Under an answer, two next steps are enough, and never a question the thread already asked.
  const followUps = useMemo(() => {
    const asked = new Set(
      messages
        .filter((message) => message.role === "user")
        .map((message) => message.content.trim())
    );

    return chips.filter((chip) => !asked.has(chip.label)).slice(0, 2);
  }, [chips, messages]);

  const empty = messages.length === 0;

  const shownChips = useMemo(() => {
    if (empty) {
      return status !== "loading" && status !== "error" ? chips : NO_CHIPS;
    }

    return status === "ready" || status === "idle" ? followUps : NO_CHIPS;
  }, [empty, status, chips, followUps]);

  const stamps = useMemo(
    () =>
      messages.map((message, index) =>
        index === 0 ||
        Date.parse(message.createdAt) -
          Date.parse(messages[index - 1].createdAt) >
          STAMP_GAP_MS
          ? stampOf(message.createdAt, now, t)
          : null
      ),
    [messages, now, t]
  );

  const glassButton = {
    alignItems: "center",
    borderRadius: 22,
    height: 44,
    justifyContent: "center",
    width: 44,
  } as const;

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          paddingBottom: theme.space.sm,
          paddingHorizontal: theme.space.screen,
          paddingTop: sheetTop,
        }}
      >
        <Tap
          onPress={() => router.back()}
          accessibilityLabel={t("planning.coach.closeA11y")}
        >
          <Glass interactive style={glassButton}>
            <Icon
              name="close"
              size={17}
              weight="bold"
              color={theme.color.ink}
            />
          </Glass>
        </Tap>
        <View
          style={{
            alignItems: "center",
            flex: 1,
            flexDirection: "row",
            gap: 8,
            justifyContent: "center",
          }}
        >
          <GloupMark size={30} enter />
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              theme.text.heading,
              { color: theme.color.ink, flexShrink: 1 },
            ]}
          >
            {t("planning.coach.title")}
          </Text>
        </View>
        <Tap
          onPress={openMenu}
          accessibilityLabel={t("planning.coach.moreA11y")}
        >
          <Glass interactive style={glassButton}>
            <Icon name="more" size={19} weight="bold" color={theme.color.ink} />
          </Glass>
        </Tap>
      </View>

      <View
        style={{
          marginBottom: theme.space.xs,
          marginHorizontal: theme.space.screen,
        }}
      >
        <CoachCompass
          progress={progress}
          lever={lever}
          today={todayKey()}
          onAsk={askFromCompass}
        />
      </View>

      <ScrollView
        ref={scroll}
        onContentSizeChange={empty ? undefined : followEnd}
        // The keyboard shrinks the thread without changing its content: keep the end in view.
        onLayout={
          empty
            ? undefined
            : () => scroll.current?.scrollToEnd({ animated: false })
        }
        contentContainerStyle={{
          gap: 8,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
        }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        {empty && status !== "loading" && status !== "error" && (
          <Text
            style={[
              theme.text.label,
              {
                ...theme.font.body,
                color: theme.color.inkSecondary,
                marginTop: theme.space.lg,
                textAlign: "center",
              },
            ]}
          >
            {t("planning.coach.empty")}
          </Text>
        )}

        {messages.map((message, index) => (
          <Bubble
            key={`${message.createdAt}-${index}`}
            message={message}
            stamp={stamps[index]}
            onUndo={takeBack}
            onNotePlate={notePlate}
          />
        ))}

        {status === "sending" && <Answer />}

        {(status === "error" || status === "offline") && (
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              gap: 6,
              padding: theme.space.lg,
            }}
          >
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
              {status === "offline"
                ? t("planning.coach.offline.title")
                : t("planning.coach.error.title")}
            </Text>
            <Text
              style={[
                theme.text.label,
                { ...theme.font.body, color: theme.color.inkSecondary },
              ]}
            >
              {status === "offline"
                ? t("planning.coach.offline.message")
                : t("planning.coach.error.message")}
            </Text>
            <Button
              label={t("planning.coach.reload")}
              variant="secondary"
              size="compact"
              style={{ alignSelf: "flex-start", marginTop: 6 }}
              onPress={() => {
                void load();
              }}
            />
          </View>
        )}

        {status === "quota" && (
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              gap: 6,
              padding: theme.space.lg,
            }}
          >
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
              {t("planning.coach.quota.title")}
            </Text>
            <Text
              style={[
                theme.text.label,
                { ...theme.font.body, color: theme.color.inkSecondary },
              ]}
            >
              {t("planning.coach.quota.message")}
            </Text>
            <Button
              label={t("planning.coach.quota.unlimited")}
              variant="secondary"
              size="compact"
              style={{ alignSelf: "flex-start", marginTop: 6 }}
              onPress={() =>
                router.push({
                  params: { reason: "coach" },
                  pathname: "/paywall",
                })
              }
            />
          </View>
        )}
      </ScrollView>

      <Composer
        busy={status === "sending"}
        seed={seed}
        chips={shownChips}
        onPick={pick}
        onSend={send}
      />
    </View>
  );
};

export default CoachScreen;
