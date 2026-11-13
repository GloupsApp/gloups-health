import type { MealType, PlannedMeal } from "@gloups/contracts";
import { router, useFocusEffect } from "expo-router";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/Button";
import { CoachButton } from "@/components/CoachButton";
import { DishArt } from "@/components/DishArt";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon, type IconName } from "@/components/Icon";
import { PlannedSheet } from "@/components/PlannedSheet";
import { SlotSheet } from "@/components/SlotSheet";
import { Tap } from "@/components/Tap";
import { useLocale } from "@/i18n/format";
import { formatMealType } from "@/lib/format";
import { DAY_MOMENTS, plannedLabel, weekDays } from "@/lib/planned";
import { formatDay } from "@/lib/progress-format";
import { useBatchStore } from "@/store/batch";
import { useDayStore, todayKey } from "@/store/day";
import { usePlannedStore } from "@/store/planned";
import { useShoppingStore } from "@/store/shopping";
import { useTheme } from "@/theme/useTheme";

/** A tab coming back into view within this long shows what it already has. */
const FRESH_MS = 30_000;
/** The slot a day's "add" opens on: the main meals first, the dessert last. */
const FIRST_OPEN: MealType[] = ["lunch", "dinner", "breakfast", "snack"];
/** Indexed by Date.getDay(): Sunday first. */
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

type Slot = { date: string; label: string; mealType: MealType };
type Day = {
  date: string;
  label: string;
  short: string;
  letter: string;
  number: number;
  meals: PlannedMeal[];
};

/**
 * The week ahead, day by day. It fills all at once, day by day or in one
 * batch session, or slot by slot: every slot opens the same sheet.
 */
export default function CuisineScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const loadDay = useDayStore((state) => state.load);
  const planned = usePlannedStore((state) => state.planned);
  const { load, plan, planFromMeal, remove, clear, eaten } = usePlannedStore(
    useShallow((state) => ({
      load: state.load,
      plan: state.plan,
      planFromMeal: state.planFromMeal,
      remove: state.remove,
      clear: state.clear,
      eaten: state.eaten,
    }))
  );
  const toBuy = useShoppingStore((state) =>
    state.items.reduce((total, item) => (item.checked ? total : total + 1), 0)
  );
  const loadShopping = useShoppingStore((state) => state.load);
  const addFromPlanned = useShoppingStore((state) => state.addFromPlanned);
  const batch = useBatchStore((state) => state.current);
  const loadBatch = useBatchStore((state) => state.loadCurrent);

  const [slot, setSlot] = useState<Slot | null>(null);
  const [open, setOpen] = useState<PlannedMeal | null>(null);
  // "Changer" closes one sheet and opens the other once it has gone: iOS
  // cannot present a sheet while another is still sliding away.
  const next = useRef<Slot | null>(null);

  const first = todayKey();
  // first changes at midnight, and the labels with it; the language too.
  const days = useMemo(
    () => weekDays(new Date(`${first}T12:00:00`), locale),
    [first, locale]
  );
  const last = days[days.length - 1].date;

  // When and for which week the four reads last went out.
  const fetched = useRef({ at: 0, first: "" });
  const refresh = useCallback(() => {
    fetched.current = { at: Date.now(), first };
    void load(first, last);
    void loadDay(first);
    void loadShopping();
    void loadBatch();
  }, [load, loadDay, loadShopping, loadBatch, first, last]);

  // Runs on the first focus too, and again on the way back from the week or a
  // batch, unless the reads are only seconds old: a tab switch costs no network.
  useFocusEffect(
    useCallback(() => {
      if (
        fetched.current.first === first &&
        Date.now() - fetched.current.at < FRESH_MS
      )
        return;
      refresh();
    }, [refresh, first])
  );

  const byDay = useMemo(
    () =>
      days.map((day): Day => {
        const at = new Date(`${day.date}T12:00:00`);
        return {
          ...day,
          short: t(`planning.cuisine.shortDays.${WEEKDAYS[at.getDay()]}`),
          letter: t(`planning.cuisine.letters.${WEEKDAYS[at.getDay()]}`),
          number: at.getDate(),
          meals: planned
            .filter((meal) => meal.date === day.date)
            .sort(
              (left, right) =>
                DAY_MOMENTS.indexOf(left.mealType) -
                DAY_MOMENTS.indexOf(right.mealType)
            ),
        };
      }),
    [days, planned, t]
  );
  const count = byDay.reduce((total, day) => total + day.meals.length, 0);

  const add = useCallback((day: Day) => {
    // Today, a moment already eaten is not one left to plan.
    const eatenToday =
      day.date === todayKey()
        ? (useDayStore.getState().summary?.meals ?? [])
        : [];
    const mealType = FIRST_OPEN.find(
      (one) =>
        !day.meals.some((meal) => meal.mealType === one) &&
        !eatenToday.some((meal) => meal.mealType === one)
    );
    setSlot({
      date: day.date,
      label: day.label,
      mealType: mealType ?? "dinner",
    });
  }, []);

  const startOver = () =>
    Alert.alert(
      t("planning.cuisine.startOverAlert.title"),
      t("planning.cuisine.startOverAlert.message"),
      [
        { text: t("planning.cuisine.startOverAlert.keep"), style: "cancel" },
        {
          text: t("planning.cuisine.startOverAlert.clear"),
          style: "destructive",
          onPress: () => void clear(first, last).then(refresh),
        },
      ]
    );

  const after = (saved: PlannedMeal | null, withShopping: boolean) => {
    if (saved === null) return;
    if (saved.date === first) void loadDay(first);
    if (withShopping) void addFromPlanned(saved.id);
  };

  const card = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    borderCurve: "continuous",
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingBottom: 32,
        }}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={refresh}
            tintColor={theme.color.accent}
          />
        }
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.sm,
          }}
        >
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[theme.text.title, { flex: 1, color: theme.color.ink }]}
          >
            {t("planning.cuisine.title")}
          </Text>
          <CoachButton />
        </View>

        <View style={[card, { marginTop: 12, padding: theme.space.lg }]}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              justifyContent: "space-between",
            }}
          >
            <Text
              accessibilityRole="header"
              style={[theme.text.bodyStrong, { color: theme.color.ink }]}
            >
              {t("planning.cuisine.week.title")}
            </Text>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {count === 0
                ? t("planning.cuisine.week.nothingPlanned")
                : t("planning.cuisine.week.planned", { count })}
            </Text>
          </View>

          {/* The list below says the same day by day, so VoiceOver skips the strip. */}
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ flexDirection: "row", marginTop: 14 }}
          >
            {byDay.map((day, index) => (
              <View
                key={day.date}
                style={{ flex: 1, alignItems: "center", gap: 4 }}
              >
                <Text
                  style={{
                    ...theme.font.bodyBold,
                    fontSize: 11,
                    lineHeight: 13,
                    color: theme.color.inkSecondary,
                  }}
                >
                  {day.letter}
                </Text>
                <Text
                  style={[
                    theme.text.label,
                    {
                      color:
                        index === 0 ? theme.color.accentText : theme.color.ink,
                    },
                  ]}
                >
                  {day.number}
                </Text>
                <View
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor:
                      day.meals.length > 0 ? theme.color.accent : "transparent",
                  }}
                />
              </View>
            ))}
          </View>

          <Button
            label={
              count === 0
                ? t("planning.cuisine.week.prepare")
                : t("planning.cuisine.week.complete")
            }
            onPress={() => router.push("/week")}
            style={{ marginTop: 14 }}
          />
          {count > 0 && (
            <Tap
              onPress={startOver}
              accessibilityLabel={t("planning.cuisine.week.startOverA11y")}
              style={{
                minHeight: 44,
                marginBottom: -theme.space.sm,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={[theme.text.meta, { color: theme.color.inkSecondary }]}
              >
                {t("planning.cuisine.week.startOver")}
              </Text>
            </Tap>
          )}
        </View>

        <View style={[card, { marginTop: 12, overflow: "hidden" }]}>
          <ToolRow
            icon="cart"
            tint={theme.color.accent}
            label={t("planning.cuisine.groceries.label")}
            detail={
              toBuy === 0
                ? t("planning.cuisine.groceries.nothing")
                : t("planning.cuisine.groceries.toGet", { count: toBuy })
            }
            accessibilityLabel={t("planning.cuisine.groceries.a11y")}
            last={batch === null}
            onPress={() => router.push("/courses")}
          />
          {batch !== null && (
            <ToolRow
              icon="pan"
              tint={theme.color.accent}
              label={t("planning.cuisine.batch.label")}
              detail={t("planning.cuisine.batch.detail", {
                boxes: batch.boxes.length * batch.people,
                when:
                  days.find((day) => day.date === batch.cookDate)?.label ??
                  t("planning.cuisine.batch.thisWeek"),
              })}
              accessibilityLabel={t("planning.cuisine.batch.a11y")}
              last
              onPress={() => router.push("/batch/session")}
            />
          )}
        </View>

        <Eyebrow
          style={{
            marginTop: 22,
            marginBottom: 6,
            paddingHorizontal: theme.space.lg,
          }}
        >
          {t("planning.cuisine.week.weekOf", { day: formatDay(first) })}
        </Eyebrow>
        <View style={[card, { overflow: "hidden" }]}>
          {byDay.map((day, index) => (
            <DayRows
              key={day.date}
              day={day}
              last={index === byDay.length - 1}
              onOpen={setOpen}
              onAdd={add}
            />
          ))}
        </View>
      </ScrollView>

      <SlotSheet
        slot={slot}
        onClose={() => setSlot(null)}
        onPickIdea={(idea, mealType) => {
          const target = slot;
          setSlot(null);
          if (target === null) return;
          void plan({
            date: target.date,
            mealType,
            title: idea.title,
            totalKcal: idea.totalKcal,
            proteinG: idea.proteinG,
            carbG: idea.carbG,
            fatG: idea.fatG,
            fiberG: idea.fiberG,
            minutes: idea.minutes,
            ingredients: idea.ingredients,
            description: idea.why,
            steps: idea.steps,
          }).then((saved) => after(saved, true));
        }}
        onPickMeal={(mealId, mealType) => {
          const target = slot;
          setSlot(null);
          if (target === null) return;
          void planFromMeal(target.date, mealType, mealId).then((saved) =>
            after(saved, false)
          );
        }}
      />

      <PlannedSheet
        meal={open}
        onShop={() => {
          const meal = open;
          setOpen(null);
          if (meal !== null) void addFromPlanned(meal.id);
        }}
        onClose={() => setOpen(null)}
        onChange={() => {
          const meal = open;
          setOpen(null);
          if (meal === null) return;
          next.current = {
            date: meal.date,
            label: days.find((day) => day.date === meal.date)?.label ?? "",
            mealType: meal.mealType,
          };
        }}
        onDismiss={() => {
          if (next.current === null) return;
          setSlot(next.current);
          next.current = null;
        }}
        onEaten={() => {
          const meal = open;
          setOpen(null);
          if (meal === null) return;
          void eaten(meal.id).then(() => loadDay(first));
        }}
        onRemove={() => {
          const meal = open;
          setOpen(null);
          if (meal === null) return;
          void remove(meal.id).then(() => loadDay(first));
        }}
      />
    </View>
  );
}

/** One of the week's tools, as a grouped-list row: a white symbol on a coloured square, two lines, a chevron. */
function ToolRow({
  icon,
  tint,
  label,
  detail,
  accessibilityLabel,
  last,
  onPress,
}: {
  icon: IconName;
  tint: string;
  label: string;
  detail: string;
  accessibilityLabel: string;
  last: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${accessibilityLabel}, ${detail}`}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
        },
        pressed && { backgroundColor: theme.color.surface },
      ]}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 7,
          borderCurve: "continuous",
          backgroundColor: tint,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon
          name={icon}
          size={17}
          weight="semibold"
          color={theme.color.onPrimary}
          fill={theme.color.onPrimary}
        />
      </View>
      <View
        style={{
          flex: 1,
          minHeight: 58,
          paddingVertical: theme.space.sm,
          paddingRight: theme.space.lg,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.sm,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {label}
          </Text>
          <Text
            numberOfLines={1}
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {detail}
          </Text>
        </View>
        <Icon
          name="chevron"
          size={14}
          weight="bold"
          color={theme.color.inkTertiary}
        />
      </View>
    </Pressable>
  );
}

/** A day of the list: its planned meals, or an add row when it has none; a day with room left keeps a plus. */
const DayRows = memo(function DayRows({
  day,
  last,
  onOpen,
  onAdd,
}: {
  day: Day;
  last: boolean;
  onOpen: (meal: PlannedMeal) => void;
  onAdd: (day: Day) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const dayLabel = (
    <Text style={[theme.text.meta, { width: 56, color: theme.color.ink }]}>
      {day.short}
      <Text
        style={{ ...theme.font.body, color: theme.color.inkSecondary }}
      >{`\u00a0${day.number}`}</Text>
    </Text>
  );
  const line = (end: boolean) =>
    ({
      flexDirection: "row",
      alignItems: "center",
      minHeight: 52,
      marginLeft: theme.space.lg,
      borderBottomWidth: last && end ? 0 : StyleSheet.hairlineWidth,
      borderBottomColor: theme.color.line,
    }) as const;
  const pressed = { backgroundColor: theme.color.surface };

  if (day.meals.length === 0) {
    return (
      <Pressable
        onPress={() => onAdd(day)}
        accessibilityRole="button"
        accessibilityLabel={t("planning.cuisine.planFor", { day: day.label })}
        style={({ pressed: down }) => [line(true), down && pressed]}
      >
        {dayLabel}
        <Icon
          name="plus"
          size={15}
          weight="semibold"
          color={theme.color.accentText}
        />
        <Text
          style={[
            theme.text.body,
            { marginLeft: 6, color: theme.color.inkSecondary },
          ]}
        >
          {t("planning.cuisine.plan")}
        </Text>
      </Pressable>
    );
  }

  const room = day.meals.length < DAY_MOMENTS.length;
  return (
    <>
      {day.meals.map((meal, index) => {
        const end = index === day.meals.length - 1;
        const moment = `${formatMealType(meal.mealType)}${meal.batchId ? ` · ${t("planning.cuisine.batchTag")}` : ""}`;
        return (
          <View key={meal.id} style={line(end)}>
            <Pressable
              onPress={() => onOpen(meal)}
              accessibilityRole="button"
              accessibilityLabel={`${day.label}, ${plannedLabel(meal.mealType)}, ${meal.title}`}
              style={({ pressed: down }) => [
                {
                  flex: 1,
                  alignSelf: "stretch",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingRight: room && end ? 0 : theme.space.lg,
                },
                down && pressed,
              ]}
            >
              {index === 0 ? dayLabel : <View style={{ width: 56 }} />}
              <DishArt
                title={meal.title}
                mealType={meal.mealType}
                size={30}
                radius={7}
              />
              <View style={{ flex: 1 }}>
                <Text
                  numberOfLines={1}
                  style={[theme.text.label, { color: theme.color.ink }]}
                >
                  {meal.title}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {moment}
                </Text>
              </View>
            </Pressable>
            {room && end && (
              <Tap
                onPress={() => onAdd(day)}
                accessibilityLabel={t("planning.cuisine.planFor", {
                  day: day.label,
                })}
                style={{
                  width: 44,
                  height: 44,
                  marginRight: 6,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon
                  name="plus"
                  size={17}
                  weight="bold"
                  color={theme.color.accentText}
                />
              </Tap>
            )}
          </View>
        );
      })}
    </>
  );
});
