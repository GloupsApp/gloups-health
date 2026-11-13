import { mealTypeForHour } from "@gloups/contracts";
import type { BatchSlot, MealType } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useShallow } from "zustand/react/shallow";

import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { CookingLoader, CookingSkeleton } from "@/components/cooking-loader";
import { DishArt } from "@/components/dish-art";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { dateFormat, useLocale } from "@/i18n/format";
import { formatKcal, formatMealType } from "@/lib/format";
import { COOKING_LEVELS, DIETS } from "@/lib/kitchen";
import { useNow } from "@/lib/now";
import { DAY_MOMENTS, dayName, weekDays } from "@/lib/planned";
import { useBatchStore } from "@/store/batch";
import { useMeStore } from "@/store/me";
import { usePlannedStore } from "@/store/planned";
import { useShoppingStore } from "@/store/shopping";
import { useWeekStore } from "@/store/week";
import { arrive } from "@/theme/motion";
import { useTheme } from "@/theme/use-theme";

/** As many meals as a batch session: past that, the answer takes too long to write. */
const MAX_SLOTS = 21;

/** About how long one meal of the week takes to write, for the bar to keep pace. */
const MEAL_MS = 8000;

/** What a session can fill: a breakfast is never boxed. */
const BOX_MOMENTS: MealType[] = ["lunch", "dinner", "snack"];

/** The way the week was last cooked, kept on the phone so it opens the same next time. */
const CHOICES_KEY = "gloups.weekChoices";

/** Their words are under planning.week.modes, by key. */
const MODES: { key: "daily" | "batch" | "mixed"; icon: IconName }[] = [
  { icon: "forkKnife", key: "daily" },
  { icon: "box", key: "batch" },
  { icon: "split", key: "mixed" },
];

/** closed: behind the clock today, before the cooking day, or a breakfast in a box. */
type Cell = "on" | "off" | "planned" | "closed";

const SlotCell = memo(
  ({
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
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const on = cell === "on";
    return (
      <Tap
        disabled={cell === "planned" || cell === "closed"}
        // A planned meal shows its word at full strength; a closed cell has its own fade.
        dim={false}
        onPress={() => onToggle(slot)}
        accessibilityRole="checkbox"
        accessibilityState={{
          checked: on,
          disabled: cell === "planned" || cell === "closed",
        }}
        accessibilityLabel={label}
        style={{
          flex: 1,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: cell === "closed" ? 0.3 : 1,
        }}
      >
        {cell === "planned" ? (
          <View
            style={{
              backgroundColor: theme.color.surface,
              borderRadius: theme.radius.pill,
              paddingHorizontal: 7,
              paddingVertical: 1,
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={[
                theme.text.caption,
                {
                  fontSize: 12,
                  lineHeight: 16,
                  color: theme.color.inkSecondary,
                },
              ]}
            >
              {t("planning.week.planned")}
            </Text>
          </View>
        ) : (
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: on ? theme.color.primaryFill : "transparent",
              borderWidth: on ? 0 : 1.5,
              borderColor: theme.color.line,
            }}
          >
            {on && (
              <Icon
                name={boxed ? "box" : "check"}
                size={boxed ? 12 : 13}
                weight="bold"
                color={theme.color.onPrimary}
              />
            )}
          </View>
        )}
      </Tap>
    );
  }
);

/** One row of a grouped choice: its symbol, its words, the tick when it is chosen. */
const ChoiceRow = memo(
  ({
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
  }) => {
    const theme = useTheme();
    return (
      <Tap
        onPress={onPress}
        accessibilityRole={multiple ? "checkbox" : "radio"}
        accessibilityState={{ selected: on, checked: on }}
        accessibilityLabel={
          detail === undefined ? label : `${label}, ${detail}`
        }
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
        }}
      >
        {icon !== undefined && (
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              backgroundColor: theme.color.surface,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={icon} size={17} color={theme.color.accentText} />
          </View>
        )}
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.md,
            minHeight: detail === undefined ? 44 : 60,
            paddingVertical: theme.space.sm,
            paddingRight: theme.space.lg,
            borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={[theme.text.body, { color: theme.color.ink }]}>
              {label}
            </Text>
            {detail !== undefined && (
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {detail}
              </Text>
            )}
          </View>
          {on && (
            <Icon
              name="check"
              size={17}
              weight="bold"
              color={theme.color.accentText}
            />
          )}
        </View>
      </Tap>
    );
  }
);

/**
 * The week in one question: tick the meals to plan, then cook them day by day
 * or in one batch session. Either way each meal or box is sized for its part
 * of its day. Day by day, the meals are planned as they are written; a
 * session is read over first, on the batch screen.
 */
export default function WeekScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const planned = usePlannedStore((state) => state.planned);
  const profile = useMeStore((state) => state.profile);
  const kitchen = useMeStore((state) => state.kitchen);
  const loadMe = useMeStore((state) => state.load);
  const loadShopping = useShoppingStore((state) => state.load);

  const { status, meals, asked } = useWeekStore(
    useShallow((state) => ({
      asked: state.asked,
      meals: state.meals,
      status: state.status,
    }))
  );

  const compose = useBatchStore((state) => state.compose);

  const now = useNow();
  const days = useMemo(() => weekDays(now, locale), [now, locale]);
  const [mode, setMode] = useState<(typeof MODES)[number]["key"]>("daily");
  // Mixed: the lunches in boxes and the dinners fresh, the usual split.
  const [mixed, setMixed] = useState<MealType[]>(["lunch"]);
  const [inBox, setInBox] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(CHOICES_KEY)
      .then((raw) => {
        if (raw === null) {
          return;
        }
        const saved = JSON.parse(raw) as {
          mode?: typeof mode;
          mixed?: MealType[];
          inBox?: boolean;
        };

        if (saved.mode !== undefined) {
          setMode(saved.mode);
        }
        if (saved.mixed !== undefined) {
          setMixed(saved.mixed);
        }
        if (saved.inBox !== undefined) {
          setInBox(saved.inBox);
        }
      })
      .catch(() => {
        // Nothing kept: the defaults stand.
      });
  }, []);

  const remember = (change: {
    mode?: typeof mode;
    mixed?: MealType[];
    inBox?: boolean;
  }) =>
    void AsyncStorage.setItem(
      CHOICES_KEY,
      JSON.stringify({ inBox, mixed, mode, ...change })
    ).catch(() => {
      // Only a convenience: the next visit opens on the defaults.
    });

  const boxed = useMemo(
    () => (mode === "daily" ? [] : mode === "batch" ? BOX_MOMENTS : mixed),
    [mode, mixed]
  );

  // Sunday by default, the day most people have the two hours.
  const [cookDate, setCookDate] = useState(
    () => days[(7 - new Date().getDay()) % 7].date
  );

  const cells = useMemo(() => {
    // Today, the moments the clock has left behind cannot be planned any more.
    const moment = mealTypeForHour(now.getHours());

    const past: MealType[] =
      moment === "lunch"
        ? ["breakfast"]
        : moment === "breakfast"
          ? []
          : ["breakfast", "lunch"];

    const map = new Map<string, Cell>();

    for (const [index, day] of days.entries()) {
      for (const mealType of DAY_MOMENTS) {
        const key = `${day.date}:${mealType}`;

        const closed =
          (index === 0 && past.includes(mealType)) ||
          (boxed.includes(mealType) && day.date < cookDate) ||
          (mode === "batch" && mealType === "breakfast");

        if (
          planned.some(
            (meal) => meal.date === day.date && meal.mealType === mealType
          )
        ) {
          map.set(key, "planned");
        } else {
          map.set(key, closed ? "closed" : "off");
        }
      }
    }

    return map;
  }, [days, now, planned, mode, boxed, cookDate]);

  // Lunches and dinners by default, minus the meals usually gone without.
  const [picked, setPicked] = useState<Set<string>>(() => {
    const start = new Set<string>();

    for (const [key, cell] of cells) {
      const mealType = key.split(":")[1] as MealType;

      if (
        cell === "off" &&
        (mealType === "lunch" || mealType === "dinner") &&
        !(profile?.skippedMoments ?? []).includes(mealType)
      ) {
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
    if (status === "done") {
      void loadShopping();
    }
  }, [status, loadShopping]);

  const toggle = useCallback(
    (key: string) =>
      setPicked((current) => {
        const next = new Set(current);

        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      }),
    []
  );

  const slots = useMemo<BatchSlot[]>(
    () =>
      [...picked]
        .filter((key) => cells.get(key) === "off")
        .map((key) => {
          const [date, mealType] = key.split(":");

          return { date, mealType: mealType as MealType };
        }),
    [picked, cells]
  );

  // Every slot asked for, its meal once written: the ones still cooking show as such.
  const byDay = useMemo(
    () =>
      days
        .map((day) => ({
          ...day,
          entries: DAY_MOMENTS.flatMap((mealType) => {
            const meal =
              meals.find(
                (one) => one.date === day.date && one.mealType === mealType
              ) ?? null;

            const waiting =
              status === "writing" &&
              asked.some(
                (slot) => slot.date === day.date && slot.mealType === mealType
              );

            return meal !== null || waiting ? [{ meal, mealType }] : [];
          }),
        }))
        .filter((day) => day.entries.length > 0),
    [days, meals, asked, status]
  );

  const setup =
    status === "idle" ||
    status === "error" ||
    status === "quota" ||
    status === "full";

  const boxSlots = slots.filter((slot) => boxed.includes(slot.mealType));
  const daySlots = slots.filter((slot) => !boxed.includes(slot.mealType));
  const noKitchen = kitchen.equipment.length === 0;

  const blocked =
    boxSlots.length > MAX_SLOTS ||
    daySlots.length > MAX_SLOTS ||
    (mode === "daily"
      ? daySlots.length === 0
      : mode === "batch"
        ? boxSlots.length < 2 || noKitchen
        : boxSlots.length < 2 || daySlots.length === 0 || noKitchen);

  const toBuy = useShoppingStore(
    (state) => state.items.filter((item) => !item.checked).length
  );

  const short = useMemo(
    () =>
      days.map((day) => ({
        date: day.date,
        day: dayName(new Date(`${day.date}T12:00:00`), "short", locale),
        initial: dateFormat({ weekday: "narrow" }, locale).format(
          new Date(`${day.date}T12:00:00`)
        ),
      })),
    [days, locale]
  );

  const card = {
    backgroundColor: theme.color.card,
    borderCurve: "continuous",
    borderRadius: theme.radius.card,
  } as const;

  const footer = [
    theme.text.caption,
    { color: theme.color.inkSecondary, paddingHorizontal: theme.space.lg },
  ];

  const header = { paddingHorizontal: theme.space.lg };

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
      >
        <View style={{ gap: theme.space.xxs }}>
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {setup
              ? t("planning.week.title.setup")
              : t("planning.week.title.done")}
          </Text>
          {setup && (
            <Text
              style={[theme.text.body, { color: theme.color.inkSecondary }]}
            >
              {t("planning.week.intro")}
            </Text>
          )}
        </View>

        {setup && (
          <>
            {status !== "idle" && (
              <Text
                accessibilityLiveRegion="polite"
                style={[theme.text.body, { color: theme.color.inkSecondary }]}
              >
                {status === "quota"
                  ? t("planning.quotaWeek")
                  : status === "full"
                    ? t("planning.week.full")
                    : t("planning.week.error")}
              </Text>
            )}

            <View
              accessibilityRole="radiogroup"
              style={[card, { overflow: "hidden" }]}
            >
              {MODES.map((one, index) => (
                <ChoiceRow
                  key={one.key}
                  label={t(`planning.week.modes.${one.key}.label`)}
                  detail={t(`planning.week.modes.${one.key}.detail`)}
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

            {mode !== "daily" && (
              <View style={{ gap: 6 }}>
                <Eyebrow style={header}>{t("planning.week.cookOn")}</Eyebrow>
                <View
                  accessibilityRole="radiogroup"
                  style={[
                    card,
                    {
                      flexDirection: "row",
                      paddingHorizontal: theme.space.sm,
                      paddingVertical: theme.space.xs,
                    },
                  ]}
                >
                  {days.map((day, index) => {
                    const on = day.date === cookDate;

                    return (
                      <Tap
                        key={day.date}
                        onPress={() => setCookDate(day.date)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on, selected: on }}
                        accessibilityLabel={day.label}
                        style={{
                          alignItems: "center",
                          flex: 1,
                          height: 48,
                          justifyContent: "center",
                        }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: on
                              ? theme.color.primaryFill
                              : theme.color.surface,
                            borderRadius: 18,
                            height: 36,
                            justifyContent: "center",
                            width: 36,
                          }}
                        >
                          <Text
                            maxFontSizeMultiplier={1.2}
                            style={[
                              theme.text.meta,
                              {
                                color: on
                                  ? theme.color.onPrimary
                                  : theme.color.ink,
                              },
                            ]}
                          >
                            {short[index].initial.toUpperCase()}
                          </Text>
                        </View>
                      </Tap>
                    );
                  })}
                </View>
                <View
                  style={[
                    card,
                    {
                      alignItems: "center",
                      flexDirection: "row",
                      gap: theme.space.md,
                      marginTop: theme.space.sm,
                      minHeight: 50,
                      paddingHorizontal: theme.space.lg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      theme.text.body,
                      { color: theme.color.ink, flex: 1 },
                    ]}
                  >
                    {t("planning.week.inBox")}
                  </Text>
                  <Switch
                    value={inBox}
                    onValueChange={(next) => {
                      setInBox(next);
                      remember({ inBox: next });
                    }}
                    trackColor={{ true: theme.color.primaryFill }}
                    accessibilityLabel={t("planning.week.inBox")}
                  />
                </View>
                <Text style={footer}>{t("planning.week.inBoxNote")}</Text>
              </View>
            )}

            {mode === "mixed" && (
              <View style={{ gap: 6 }}>
                <Eyebrow style={header}>{t("planning.week.boxed")}</Eyebrow>
                <View style={[card, { overflow: "hidden" }]}>
                  {BOX_MOMENTS.map((mealType, index) => (
                    <ChoiceRow
                      key={mealType}
                      multiple
                      label={t(`planning.week.column.${mealType}`)}
                      on={mixed.includes(mealType)}
                      first={index === 0}
                      onPress={() => {
                        const next = mixed.includes(mealType)
                          ? mixed.filter((one) => one !== mealType)
                          : [...mixed, mealType];

                        setMixed(next);
                        remember({ mixed: next });
                      }}
                    />
                  ))}
                </View>
                <Text style={footer}>{t("planning.week.restDaily")}</Text>
              </View>
            )}

            <View style={{ gap: 6 }}>
              <Eyebrow style={header}>{t("planning.week.toPlan")}</Eyebrow>
              {/* The day names make a column as wide as the longest of them, so none is cut. */}
              <View
                style={[
                  card,
                  {
                    flexDirection: "row",
                    gap: theme.space.xs,
                    paddingHorizontal: theme.space.lg,
                    paddingVertical: theme.space.sm,
                  },
                ]}
              >
                <View style={{ minWidth: 64 }}>
                  <View style={{ height: 22 }} />
                  {days.map((day, index) => (
                    <View
                      key={day.date}
                      style={{ height: 44, justifyContent: "center" }}
                    >
                      <Text
                        maxFontSizeMultiplier={1.3}
                        style={[theme.text.meta, { color: theme.color.ink }]}
                      >
                        {short[index].day}
                      </Text>
                    </View>
                  ))}
                </View>
                <View style={{ flex: 1 }}>
                  <View
                    style={{
                      alignItems: "center",
                      flexDirection: "row",
                      height: 22,
                    }}
                  >
                    {DAY_MOMENTS.map((mealType) => (
                      <Text
                        key={mealType}
                        maxFontSizeMultiplier={1.2}
                        style={[
                          theme.text.caption,
                          {
                            color: theme.color.inkSecondary,
                            flex: 1,
                            fontSize: 12,
                            textAlign: "center",
                          },
                        ]}
                      >
                        {t(`planning.week.column.${mealType}`)}
                      </Text>
                    ))}
                  </View>
                  {days.map((day) => (
                    <View key={day.date} style={{ flexDirection: "row" }}>
                      {DAY_MOMENTS.map((mealType) => {
                        const key = `${day.date}:${mealType}`;
                        const cell = cells.get(key) ?? "off";

                        return (
                          <SlotCell
                            key={key}
                            slot={key}
                            cell={
                              cell === "off" && picked.has(key) ? "on" : cell
                            }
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
              onPress={() => router.push("/settings/kitchen")}
              accessibilityLabel={t("planning.week.kitchen.a11y")}
              style={[
                card,
                {
                  alignItems: "center",
                  flexDirection: "row",
                  gap: theme.space.md,
                  minHeight: 58,
                  paddingHorizontal: theme.space.lg,
                  paddingVertical: 10,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[theme.text.body, { color: theme.color.ink }]}>
                  {t("planning.week.kitchen.title")}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {[
                    kitchen.household === 1
                      ? t("planning.week.kitchen.justYou")
                      : t("planning.week.kitchen.atTable", {
                          people: kitchen.household,
                        }),
                    COOKING_LEVELS.find(
                      (one) => one.key === kitchen.cookingLevel
                    )?.label,
                    kitchen.novelty
                      ? t("planning.week.kitchen.novelty")
                      : t("planning.week.kitchen.classics"),
                    kitchen.equipment.length === 0
                      ? t("planning.week.kitchen.noEquipment")
                      : null,
                    kitchen.diet === "omnivore"
                      ? null
                      : DIETS.find((one) => one.key === kitchen.diet)?.label,
                    kitchen.dislikes.trim() === ""
                      ? null
                      : t("planning.week.kitchen.dislikes", {
                          dislikes: kitchen.dislikes.trim(),
                        }),
                  ]
                    .filter((part) => part !== null && part !== undefined)
                    .join(" · ")}
                </Text>
              </View>
              <Text
                style={[theme.text.body, { color: theme.color.accentText }]}
              >
                {t("common.edit")}
              </Text>
            </Tap>
          </>
        )}

        {!setup && (
          <>
            {status === "writing" && (
              <CookingLoader
                done={meals.length}
                total={Math.max(1, asked.length)}
                stepMs={MEAL_MS}
                caption={t("planning.week.progress", {
                  done: meals.length,
                  total: asked.length,
                })}
              />
            )}
            {status === "done" && (
              <View style={{ gap: 6 }}>
                <View
                  style={[
                    card,
                    {
                      alignItems: "center",
                      flexDirection: "row",
                      gap: theme.space.md,
                      paddingLeft: theme.space.lg,
                      paddingVertical: theme.space.md,
                    },
                  ]}
                >
                  <View
                    style={{
                      alignItems: "center",
                      backgroundColor: theme.color.positive,
                      borderRadius: 16,
                      height: 32,
                      justifyContent: "center",
                      width: 32,
                    }}
                  >
                    <Icon
                      name="check"
                      size={16}
                      weight="bold"
                      color={theme.color.onPrimary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[theme.text.label, { color: theme.color.ink }]}
                    >
                      {t("planning.week.doneTitle")}
                    </Text>
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {`${t("planning.week.mealsPlanned", { count: meals.length })} · ${t(toBuy === 1 ? "planning.week.itemOne" : "planning.week.itemOther", { items: toBuy })}`}
                    </Text>
                  </View>
                  <Tap
                    onPress={() => router.push("/courses")}
                    accessibilityLabel={t("planning.week.seeListA11y")}
                    style={{
                      justifyContent: "center",
                      minHeight: 44,
                      paddingHorizontal: theme.space.lg,
                    }}
                  >
                    <Text
                      style={[
                        theme.text.body,
                        { color: theme.color.accentText },
                      ]}
                    >
                      {t("planning.week.see")}
                    </Text>
                  </Tap>
                </View>
                <Text style={footer}>{t("planning.week.changeTip")}</Text>
              </View>
            )}
            {byDay.map((day) => (
              <View key={day.date} style={{ gap: 6 }}>
                <Eyebrow style={header}>{day.label}</Eyebrow>
                <View style={[card, { overflow: "hidden" }]}>
                  {day.entries.map(({ mealType, meal }, index) => (
                    <View key={mealType}>
                      {index > 0 && (
                        <View
                          style={{
                            backgroundColor: theme.color.line,
                            height: StyleSheet.hairlineWidth,
                            marginLeft: 72,
                          }}
                        />
                      )}
                      {meal === null ? (
                        <CookingSkeleton
                          label={t(`planning.week.column.${mealType}`)}
                          delay={index * 250}
                        />
                      ) : (
                        <Animated.View
                          entering={arrive()}
                          accessible
                          accessibilityLabel={`${formatMealType(mealType)}, ${meal.title}, ${formatKcal(meal.totalKcal)} calories`}
                          style={{
                            alignItems: "center",
                            flexDirection: "row",
                            gap: theme.space.md,
                            paddingHorizontal: theme.space.lg,
                            paddingVertical: 10,
                          }}
                        >
                          <DishArt
                            title={meal.title}
                            mealType={mealType}
                            size={44}
                            radius={10}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                theme.text.label,
                                { color: theme.color.ink },
                              ]}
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
                              {[
                                formatMealType(mealType),
                                `${formatKcal(meal.totalKcal)}\u00A0cal`,
                                meal.description,
                              ]
                                .filter((part) => part !== null)
                                .join(" · ")}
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
              if (daySlots.length > 0) {
                void useWeekStore.getState().prepare(daySlots);
              }
              if (mode === "daily") {
                return;
              }
              // The fresh meals keep writing themselves into the week meanwhile.
              void compose({
                cookDate,
                inBox,
                people: kitchen.household,
                slots: boxSlots,
              });
              router.replace("/batch");
            }}
            label={
              boxSlots.length > MAX_SLOTS || daySlots.length > MAX_SLOTS
                ? t("planning.week.atMost", { max: MAX_SLOTS })
                : mode === "daily"
                  ? t("planning.week.suggest", { count: daySlots.length })
                  : mode === "batch"
                    ? t("planning.week.compose", {
                        count: boxSlots.length * kitchen.household,
                      })
                    : t("planning.week.mixedLabel", {
                        boxes: boxSlots.length * kitchen.household,
                        meals: daySlots.length,
                      })
            }
          />
          {mode === "mixed" && (
            <Text
              style={[
                theme.text.caption,
                {
                  color: theme.color.inkSecondary,
                  paddingBottom: theme.space.xxs,
                  textAlign: "center",
                },
              ]}
            >
              {t("planning.week.twoRequests")}
            </Text>
          )}
        </BottomBar>
      )}
      {status === "done" && (
        <BottomBar>
          <Button
            label={t("planning.week.seeWeek")}
            onPress={() => router.back()}
          />
        </BottomBar>
      )}
    </View>
  );
}
