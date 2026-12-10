import type { CoachPlate } from "@gloups/contracts";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useShallow } from "zustand/react/shallow";

import { DishArt } from "@/components/dish-art";
import { GloupMark } from "@/components/gloup-mark";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatKcal } from "@/lib/format";
import { useCoachStore } from "@/store/coach";
import type { CoachMeal } from "@/store/coach";
import { useTheme } from "@/theme/use-theme";

export const BUBBLE_RADIUS = 20;

/** What the coach did to a meal, said in the row. */
const mealLine = (gone: boolean, action: string) => {
  if (gone) {
    return "planning.coach.meal.removed";
  }

  return action === "fixed"
    ? "planning.coach.meal.fixed"
    : "planning.coach.meal.added";
};

export const MealCard = ({
  meal,
  onUndo,
}: {
  meal: CoachMeal;
  onUndo: (mealId: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const gone = meal.undone === true || meal.action === "removed";

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: theme.color.card,
        borderRadius: BUBBLE_RADIUS,
        flexDirection: "row",
        gap: 10,
        paddingLeft: 12,
        paddingRight: 4,
        paddingVertical: 4,
      }}
    >
      <Tap
        disabled={gone}
        dim={false}
        onPress={() =>
          router.push({ params: { id: meal.id }, pathname: "/meal/[id]" })
        }
        accessibilityLabel={t("planning.coach.meal.viewA11y", {
          title: meal.title,
        })}
        style={{
          alignItems: "center",
          flex: 1,
          flexDirection: "row",
          gap: 10,
          minHeight: 44,
        }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: gone ? theme.color.track : theme.color.positive,
            borderRadius: 999,
            height: 24,
            justifyContent: "center",
            width: 24,
          }}
        >
          <Icon
            name={gone ? "close" : "check"}
            color={gone ? theme.color.inkSecondary : theme.color.onPrimary}
            size={13}
            weight="bold"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              theme.text.label,
              {
                ...theme.font.bodyHeavy,
                color: gone ? theme.color.inkSecondary : theme.color.ink,
              },
            ]}
          >
            {t(mealLine(gone, meal.action), { title: meal.title })}
          </Text>
          {!gone && (
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >{`${meal.totalKcal}\u00A0cal`}</Text>
          )}
        </View>
      </Tap>
      {meal.action === "logged" && !gone && (
        <Tap
          onPress={() => onUndo(meal.id)}
          accessibilityLabel={t("planning.coach.meal.undoA11y", {
            title: meal.title,
          })}
          style={{
            alignItems: "center",
            justifyContent: "center",
            minHeight: 44,
            paddingHorizontal: 12,
          }}
        >
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {t("planning.coach.meal.undo")}
          </Text>
        </Tap>
      )}
    </View>
  );
};

/** The portions an answer gives, read as a list rather than a sentence, and noted in one tap. */
export const PlateCard = ({
  plate,
  noted,
  onNote,
}: {
  plate: CoachPlate;
  noted: boolean;
  onNote: () => Promise<void>;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);

  const separator = {
    borderTopColor: theme.color.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  } as const;

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderRadius: BUBBLE_RADIUS,
        overflow: "hidden",
      }}
    >
      <View
        accessible
        accessibilityLabel={t("planning.coach.plate.a11y", {
          kcal: formatKcal(plate.totalKcal),
          protein: plate.proteinG,
          title: plate.title,
        })}
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 12,
          padding: 12,
        }}
      >
        <DishArt title={plate.title} size={48} radius={12} />
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
            {plate.title}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("planning.coach.plate.figures", {
              kcal: formatKcal(plate.totalKcal),
              protein: plate.proteinG,
            })}
          </Text>
        </View>
      </View>
      {plate.items.map((item, index) => (
        <View
          key={`${index}-${item.name}`}
          accessible
          accessibilityLabel={`${item.name}, ${item.quantity}`}
          style={[
            separator,
            {
              flexDirection: "row",
              gap: 12,
              justifyContent: "space-between",
              marginLeft: 12,
              paddingRight: 12,
              paddingVertical: 9,
            },
          ]}
        >
          <Text
            style={[
              theme.text.label,
              { flex: 1, ...theme.font.body, color: theme.color.ink },
            ]}
          >
            {item.name}
          </Text>
          <Text
            style={[
              theme.text.label,
              { ...theme.font.body, color: theme.color.inkSecondary },
            ]}
          >
            {item.quantity}
          </Text>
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
            void onNote().finally(() => setPending(false));
          }}
          style={[
            separator,
            {
              alignItems: "center",
              flexDirection: "row",
              gap: 8,
              minHeight: 46,
              paddingHorizontal: 12,
            },
          ]}
        >
          <Text
            style={[
              theme.text.label,
              {
                flex: 1,
                ...theme.font.bodyHeavy,
                color: theme.color.accentText,
              },
            ]}
          >
            {t("planning.coach.plate.note")}
          </Text>
          {pending ? (
            <ActivityIndicator color={theme.color.accentText} />
          ) : (
            <Icon
              name="plus"
              color={theme.color.accentText}
              size={15}
              weight="bold"
            />
          )}
        </Tap>
      )}
    </View>
  );
};

/** What the coach is doing, named after the tool it reached for. */
const STEP_KEY = new Map<
  string,
  | "logMeal"
  | "fixMeal"
  | "removeMeal"
  | "readDays"
  | "readWeights"
  | "setLever"
  | "showPlate"
>([
  ["fix_meal", "fixMeal"],
  ["log_meal", "logMeal"],
  ["read_days", "readDays"],
  ["read_weights", "readWeights"],
  ["remove_meal", "removeMeal"],
  ["set_lever", "setLever"],
  ["show_plate", "showPlate"],
]);

/** The wait, said truthfully: the sparkle at work and the step it is on. */
const Thinking = ({ step }: { step: string | null }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const key = step === null ? undefined : STEP_KEY.get(step);
  const label = t(`planning.coach.steps.${key ?? "thinking"}`);
  const thinking = t("planning.coach.steps.thinking");

  // VoiceOver has no live regions: the wait is said once, as it starts.
  useEffect(() => {
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(thinking);
    }
  }, [thinking]);

  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={{
        alignItems: "center",
        alignSelf: "flex-start",
        backgroundColor: theme.color.card,
        borderRadius: BUBBLE_RADIUS,
        flexDirection: "row",
        gap: 10,
        paddingLeft: 8,
        paddingRight: 14,
        paddingVertical: 8,
      }}
    >
      <GloupMark size={26} />
      {/* Keyed on the words, so each new step fades in rather than snapping. */}
      <Animated.Text
        key={label}
        entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)}
        style={[
          theme.text.label,
          { ...theme.font.body, color: theme.color.inkSecondary },
        ]}
      >
        {label}
      </Animated.Text>
    </View>
  );
};

/** The plate card while the coach is still filling it in. */
const PlateSkeleton = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const pulse = useSharedValue(0.45);

  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 700 }),
      -1,
      true,
      undefined,
      ReduceMotion.System
    );

    return () => cancelAnimation(pulse);
  }, [pulse]);

  const breathe = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <View
      accessible
      accessibilityLabel={t("planning.coach.plate.preparing")}
      style={{
        alignSelf: "flex-start",
        backgroundColor: theme.color.card,
        borderRadius: BUBBLE_RADIUS,
        gap: 12,
        padding: 12,
        width: "84%",
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <Animated.View
          style={[
            {
              backgroundColor: theme.color.track,
              borderRadius: 12,
              height: 48,
              width: 48,
            },
            breathe,
          ]}
        />
        <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
          {t("planning.coach.plate.yours")}
        </Text>
      </View>
      {(["100%", "78%", "90%"] as const).map((width) => (
        <Animated.View
          key={width}
          style={[
            {
              backgroundColor: theme.color.track,
              borderRadius: 5,
              height: 10,
              width,
            },
            breathe,
          ]}
        />
      ))}
    </View>
  );
};

/**
 * The answer while it is written: the only part of the screen that follows
 * the stream, so a chunk redraws this bubble and not the thread.
 */
export const Answer = () => {
  const theme = useTheme();

  const { writing, step } = useCoachStore(
    useShallow((state) => ({ step: state.step, writing: state.writing }))
  );

  return (
    <>
      {writing.length === 0 ? (
        <Thinking step={step} />
      ) : (
        <View
          style={{
            alignSelf: "flex-start",
            backgroundColor: theme.color.card,
            borderRadius: BUBBLE_RADIUS,
            maxWidth: "84%",
            paddingHorizontal: 14,
            paddingVertical: 9,
          }}
        >
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {writing}
          </Text>
        </View>
      )}
      {step === "show_plate" && <PlateSkeleton />}
    </>
  );
};
