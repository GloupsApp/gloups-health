import { dishesFor } from "@gloups/contracts";
import type {
  Batch,
  BatchMoment,
  BatchRecipe,
  BatchStep,
} from "@gloups/contracts";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useShallow } from "zustand/react/shallow";

import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { CookingLoader, CookingSkeleton } from "@/components/cooking-loader";
import { DishArt } from "@/components/dish-art";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { i18n } from "@/i18n";
import { dateFormat } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { APPLIANCE_LABEL } from "@/lib/kitchen";
import { MACROS } from "@/lib/macros";
import { dayName } from "@/lib/planned";
import { useBatchStore } from "@/store/batch";
import { useTheme } from "@/theme/use-theme";

/** About how long one dish of a session takes to write, for the bar to keep pace. */
const DISH_MS = 25_000;
const BOX_MOMENTS: BatchMoment[] = ["lunch", "dinner", "snack"];

/** A snack box is the dessert, and is called that here. */
function momentLabel(moment: BatchMoment): string {
  return i18n.t(`planning.batch.moment.${moment}`);
}

/** "mar." in French, "Tue" in English. */
function dayLabel(key: string): string {
  return dateFormat({ weekday: "short" }).format(new Date(`${key}T12:00:00`));
}

/** "mardi 10" in French, "Tuesday 10" in English. */
function longDay(key: string): string {
  return dayName(new Date(`${key}T12:00:00`));
}

function hours(minutes: number): string {
  const rest = minutes % 60;

  return rest === 0
    ? i18n.t("planning.batch.hours", { hours: minutes / 60 })
    : i18n.t("planning.batch.hoursMinutes", {
        hours: Math.floor(minutes / 60),
        minutes: rest,
      });
}

/** The days a storage serves, "lun." or "lun. à mer.", from dates already in order. */
function span(dates: string[]): string {
  return dates.length === 1
    ? dayLabel(dates[0])
    : i18n.t("planning.batch.span", {
        from: dayLabel(dates[0]),
        to: dayLabel(dates.at(-1)),
      });
}

const RecipeRow = memo(
  ({
    recipe,
    index,
    first,
    people = 1,
    detail,
    onSwap,
  }: {
    recipe: BatchRecipe;
    index?: number;
    first: boolean;
    /** Everyone at the table: each of them gets a box of every portion. */
    people?: number;
    /** What the dish needs and how it is made, once the whole proposal is written. */
    detail?: { shopping: Batch["shopping"]; steps: BatchStep[] };
    /** Offered once the proposal is complete: one dish out, the rest kept. */
    onSwap?: (index: number) => void;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const paragraph = [theme.text.body, { color: theme.color.ink }];

    return (
      <View>
        {!first && (
          <View
            style={{
              height: StyleSheet.hairlineWidth,
              marginLeft: 76,
              backgroundColor: theme.color.line,
            }}
          />
        )}
        <Tap
          disabled={detail === undefined}
          dim={false}
          onPress={() => setOpen((shown) => !shown)}
          accessibilityLabel={
            detail === undefined
              ? recipe.title
              : t(
                  open
                    ? "planning.batch.recipe.hideA11y"
                    : "planning.batch.recipe.showA11y",
                  { title: recipe.title }
                )
          }
          accessibilityState={
            detail === undefined ? undefined : { expanded: open }
          }
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.md,
            paddingHorizontal: theme.space.lg,
            paddingVertical: 10,
          }}
        >
          <DishArt
            title={recipe.title}
            mealType={recipe.mealType ?? "lunch"}
            size={48}
            radius={12}
          />
          <View style={{ flex: 1 }}>
            <Text style={[theme.text.label, { color: theme.color.ink }]}>
              {recipe.title}
            </Text>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {[
                recipe.mealType === null ? null : momentLabel(recipe.mealType),
                t("planning.batch.recipe.boxes", {
                  count: recipe.portions * people,
                }),
                t("planning.batch.recipe.kcalPerBox", {
                  kcal: formatKcal(recipe.totalKcal),
                }),
              ]
                .filter((part) => part !== null)
                .join(" · ")}
            </Text>
            {recipe.why !== "" && (
              <Text
                numberOfLines={open ? undefined : 2}
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {recipe.why}
              </Text>
            )}
          </View>
          {detail !== undefined && (
            <View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}>
              <Icon
                name="chevron"
                size={13}
                weight="bold"
                color={theme.color.inkTertiary}
              />
            </View>
          )}
        </Tap>
        {open && detail !== undefined && (
          <View
            style={{
              gap: theme.space.md,
              paddingLeft: 76,
              paddingRight: theme.space.lg,
              paddingBottom: theme.space.lg,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                backgroundColor: theme.color.surface,
                borderRadius: theme.radius.tile,
                paddingVertical: theme.space.sm,
              }}
            >
              {MACROS.map((macro) => (
                <View
                  key={macro.key}
                  accessible
                  accessibilityLabel={t("planning.macroA11y", {
                    macro: macro.label,
                    grams: Math.round(recipe[`${macro.key}G`]),
                  })}
                  style={{ flex: 1, alignItems: "center" }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    style={[
                      theme.text.figure,
                      {
                        fontSize: 15,
                        lineHeight: 20,
                        color: theme.color[`${macro.key}Text`],
                      },
                    ]}
                  >
                    {`${Math.round(recipe[`${macro.key}G`])}\u00a0g`}
                  </Text>
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={[
                      theme.text.caption,
                      { fontSize: 12, color: theme.color.inkSecondary },
                    ]}
                  >
                    {macro.short}
                  </Text>
                </View>
              ))}
            </View>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {[
                ...recipe.appliances.map(
                  (appliance) => APPLIANCE_LABEL[appliance]
                ),
                recipe.freezes
                  ? t("planning.batch.recipe.freezes")
                  : t("planning.batch.recipe.fridgeOnly"),
              ].join(" · ")}
            </Text>

            <View style={{ gap: theme.space.xxs }}>
              <Eyebrow>{t("planning.batch.recipe.ingredients")}</Eyebrow>
              {detail.shopping.map((line) => (
                <Text key={line.name} style={paragraph}>
                  {`${line.name}${line.quantity === null ? "" : `, ${line.quantity}`}${line.recipes.length > 1 ? ` (${t("planning.batch.recipe.severalDishes")})` : ""}`}
                </Text>
              ))}
            </View>
            {detail.steps.length > 0 && (
              <View style={{ gap: theme.space.xxs }}>
                <Eyebrow>{t("planning.batch.recipe.steps")}</Eyebrow>
                {detail.steps.map((step, at) => (
                  <Text key={step.text} style={paragraph}>
                    {`${at + 1}. ${step.text}`}
                  </Text>
                ))}
              </View>
            )}
            <View style={{ gap: theme.space.xxs }}>
              <Eyebrow>{t("planning.batch.recipe.onTheDay")}</Eyebrow>
              <Text style={paragraph}>
                {recipe.finish === null
                  ? recipe.reheat
                  : `${recipe.reheat}. ${recipe.finish}`}
              </Text>
            </View>
            {onSwap !== undefined && index !== undefined && (
              <Tap
                onPress={() => onSwap(index)}
                accessibilityLabel={t("planning.batch.recipe.swapA11y", {
                  title: recipe.title,
                })}
                style={{
                  alignSelf: "flex-start",
                  minHeight: 44,
                  justifyContent: "center",
                }}
              >
                <Text
                  style={[theme.text.body, { color: theme.color.accentText }]}
                >
                  {t("planning.batch.recipe.swap")}
                </Text>
              </Tap>
            )}
          </View>
        )}
      </View>
    );
  }
);

/**
 * A batch session read over before it is said yes to: its dishes, each one
 * swappable, and the week its boxes fill. The week and the cooking day are
 * chosen on the week screen; saying yes plans every box and fills the list.
 */
export default function BatchScreen() {
  const theme = useTheme();
  const { t } = useTranslation();

  const { status, recipes, draft, request, swapping, again, confirm, discard } =
    useBatchStore(
      useShallow((state) => ({
        again: state.again,
        confirm: state.confirm,
        discard: state.discard,
        draft: state.draft,
        recipes: state.recipes,
        request: state.request,
        status: state.status,
        swapping: state.swapping,
      }))
    );

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // A proposal composed earlier, or finished after the stream was cut.
    void useBatchStore.getState().loadDraft();

    // Nobody is left to watch a session being recovered once the screen is gone.
    return () => useBatchStore.getState().stopRecovery();
  }, []);

  const swapOne = useCallback(
    (index: number) => void useBatchStore.getState().swap(index),
    []
  );

  // The dishes the server will write for these boxes, as it counts them; a swap writes one.
  const dishes = useMemo(
    () =>
      swapping
        ? 1
        : request === null
          ? 2
          : BOX_MOMENTS.reduce(
              (total, moment) =>
                total +
                dishesFor(
                  moment,
                  request.slots.filter((slot) => slot.mealType === moment)
                    .length
                ),
              0
            ),
    [swapping, request]
  );

  const boxesByDay = useMemo(() => {
    if (draft === null) {
      return [];
    }
    const days = new Map<
      string,
      { mealType: BatchMoment; recipe: BatchRecipe; freezer: boolean }[]
    >();

    for (const box of draft.boxes) {
      const list = days.get(box.date) ?? [];
      list.push({
        freezer: box.storage === "freezer",
        mealType: box.mealType as BatchMoment,
        recipe: draft.recipes[box.recipe],
      });
      days.set(box.date, list);
    }

    return [...days];
  }, [draft]);

  // Built once per proposal, so opening a dish does not rebuild the others.
  const details = useMemo(
    () =>
      draft?.recipes.map((recipe, index) => ({
        shopping: draft.shopping.filter((line) => line.recipes.includes(index)),
        steps: draft.steps.filter((step) => step.recipe === index),
      })) ?? [],
    [draft]
  );

  // The days each storage serves, in the order they come.
  const storage = useMemo(() => {
    const fridge = new Set<string>();
    const freezer = new Set<string>();

    for (const box of draft?.boxes ?? []) {
      (box.storage === "freezer" ? freezer : fridge).add(box.date);
    }
    return { freezer: [...freezer].sort(), fridge: [...fridge].sort() };
  }, [draft]);

  const setup = status === "idle" || status === "error" || status === "quota";

  const card = {
    backgroundColor: theme.color.card,
    borderCurve: "continuous",
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;

  const secondary = [theme.text.body, { color: theme.color.inkSecondary }];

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
            {t("planning.batch.title")}
          </Text>
          {status === "ready" && draft !== null ? (
            <>
              <Text style={secondary}>
                {t("planning.batch.summary", {
                  boxes: draft.boxes.length * draft.people,
                  day: longDay(draft.cookDate),
                  duration: hours(draft.minutes),
                })}
              </Text>
              {draft.inBox && (
                <Text
                  style={[
                    theme.text.caption,
                    {
                      color: theme.color.inkSecondary,
                      marginTop: theme.space.xs,
                    },
                  ]}
                >
                  {t("planning.batch.inBox")}
                </Text>
              )}
            </>
          ) : (
            <Text style={secondary}>{t("planning.batch.intro")}</Text>
          )}
        </View>

        {setup && (status === "quota" || status === "error") && (
          <Text
            accessibilityLiveRegion="polite"
            style={[theme.text.body, { color: theme.color.ink }]}
          >
            {status === "quota"
              ? t("planning.quotaWeek")
              : t("planning.batch.error")}
          </Text>
        )}

        {(status === "composing" || status === "recovering") && (
          <>
            <CookingLoader
              done={Math.min(recipes.length, dishes)}
              total={dishes + 1}
              stepMs={DISH_MS}
              lines={
                status === "recovering"
                  ? [t("planning.batch.recovering")]
                  : undefined
              }
              caption={
                recipes.length < dishes
                  ? t("planning.batch.dishesProgress", {
                      done: recipes.length,
                      total: dishes,
                    })
                  : t("planning.batch.plan")
              }
            />
            <View style={card}>
              {recipes.map((recipe, index) => (
                <RecipeRow
                  key={recipe.title}
                  recipe={recipe}
                  first={index === 0}
                />
              ))}
              {Array.from(
                { length: Math.max(0, dishes - recipes.length) },
                (unused, index) => (
                  <CookingSkeleton key={index} size={48} delay={index * 250} />
                )
              )}
              {recipes.length >= dishes && (
                <CookingSkeleton
                  label={t("planning.batch.planSkeleton")}
                  size={48}
                />
              )}
            </View>
          </>
        )}

        {status === "ready" && draft !== null && (
          <>
            <View style={card}>
              {draft.recipes.map((recipe, index) => (
                <RecipeRow
                  key={recipe.title}
                  recipe={recipe}
                  index={index}
                  first={index === 0}
                  people={draft.people}
                  detail={details[index]}
                  onSwap={swapOne}
                />
              ))}
            </View>

            <View style={{ gap: 6 }}>
              <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                {t("planning.batch.yourWeek")}
              </Eyebrow>
              <View
                style={[
                  card,
                  {
                    flexDirection: "row",
                    paddingHorizontal: theme.space.sm,
                    paddingVertical: theme.space.md,
                  },
                ]}
              >
                {boxesByDay.map(([date, boxes]) => (
                  <View
                    key={date}
                    accessible
                    accessibilityLabel={t("planning.batch.dayA11y", {
                      boxes: boxes
                        .map(
                          (box) =>
                            `${momentLabel(box.mealType)}, ${box.recipe.title}${box.freezer ? `, ${t("planning.batch.freezerTag")}` : ""}`
                        )
                        .join(t("planning.batch.boxSeparator")),
                      day: longDay(date),
                    })}
                    style={{
                      alignItems: "center",
                      flex: 1,
                      gap: theme.space.xs,
                    }}
                  >
                    <Text
                      maxFontSizeMultiplier={1.2}
                      numberOfLines={1}
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {dayLabel(date)}
                    </Text>
                    {boxes.map((box) => (
                      <View
                        key={box.mealType}
                        style={{
                          borderColor: box.freezer
                            ? theme.color.inkTertiary
                            : "transparent",
                          borderRadius: 10,
                          borderWidth: 2,
                          opacity: box.freezer ? 0.7 : 1,
                        }}
                      >
                        <DishArt
                          title={box.recipe.title}
                          mealType={box.mealType}
                          size={34}
                          radius={8}
                        />
                      </View>
                    ))}
                  </View>
                ))}
              </View>
              <View style={[card, { marginTop: theme.space.sm }]}>
                {storage.fridge.length > 0 && (
                  <View
                    style={{
                      alignItems: "center",
                      flexDirection: "row",
                      gap: theme.space.md,
                      minHeight: 44,
                      paddingHorizontal: theme.space.lg,
                    }}
                  >
                    <Icon
                      name="fridge"
                      size={17}
                      color={theme.color.inkSecondary}
                    />
                    <Text
                      style={[
                        theme.text.body,
                        { color: theme.color.ink, flex: 1 },
                      ]}
                    >
                      {t("planning.storage.fridge")}
                    </Text>
                    <Text
                      style={[
                        theme.text.body,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {span(storage.fridge)}
                    </Text>
                  </View>
                )}
                {storage.freezer.length > 0 && (
                  <View
                    style={{
                      alignItems: "center",
                      borderTopColor: theme.color.line,
                      borderTopWidth:
                        storage.fridge.length > 0
                          ? StyleSheet.hairlineWidth
                          : 0,
                      flexDirection: "row",
                      gap: theme.space.md,
                      marginLeft: theme.space.lg,
                      minHeight: 44,
                      paddingRight: theme.space.lg,
                    }}
                  >
                    <Icon
                      name="snowflake"
                      size={17}
                      color={theme.color.inkSecondary}
                    />
                    <Text
                      style={[
                        theme.text.body,
                        { color: theme.color.ink, flex: 1 },
                      ]}
                    >
                      {t("planning.storage.freezer")}
                    </Text>
                    <Text
                      style={[
                        theme.text.body,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {t("planning.batch.takeOut", {
                        days: span(storage.freezer),
                      })}
                    </Text>
                  </View>
                )}
              </View>
              <Text
                style={[
                  theme.text.caption,
                  {
                    color: theme.color.inkSecondary,
                    paddingHorizontal: theme.space.lg,
                  },
                ]}
              >
                {`${t("planning.batch.storageNote")}${
                  request !== null && draft.boxes.length < request.slots.length
                    ? ` ${t("planning.batch.freeMeals", { count: request.slots.length - draft.boxes.length })}`
                    : ""
                }`}
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      {(setup || status === "ready") && (
        <BottomBar>
          {setup ? (
            <Button
              label={
                status === "error" && request !== null
                  ? t("common.retry")
                  : t("planning.batch.chooseWeek")
              }
              onPress={() =>
                status === "error" && request !== null
                  ? void again()
                  : router.replace("/week")
              }
            />
          ) : (
            <>
              <Button
                label={t("planning.batch.confirm")}
                loading={saving}
                onPress={() => {
                  setSaving(true);
                  void confirm().then((saved) => {
                    setSaving(false);

                    if (saved !== null) {
                      router.replace("/batch/session");
                    }
                  });
                }}
              />
              <View
                style={{
                  flexDirection: "row",
                  gap: theme.space.xxl,
                  justifyContent: "center",
                }}
              >
                <Tap
                  onPress={() => void again()}
                  accessibilityLabel={t("planning.batch.another")}
                  style={{ justifyContent: "center", minHeight: 44 }}
                >
                  <Text
                    style={[
                      theme.text.label,
                      { color: theme.color.accentText },
                    ]}
                  >
                    {t("planning.batch.another")}
                  </Text>
                </Tap>
                <Tap
                  onPress={() => {
                    void discard();
                    router.replace("/week");
                  }}
                  accessibilityLabel={t("planning.batch.restartA11y")}
                  style={{ justifyContent: "center", minHeight: 44 }}
                >
                  <Text
                    style={[
                      theme.text.label,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {t("planning.batch.restart")}
                  </Text>
                </Tap>
              </View>
            </>
          )}
        </BottomBar>
      )}
    </View>
  );
}
