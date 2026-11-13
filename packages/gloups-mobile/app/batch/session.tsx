import type { BatchStep } from "@gloups/contracts";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { router } from "expo-router";
import { memo, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { useShallow } from "zustand/react/shallow";

import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useLocale } from "@/i18n/format";
import { formatMealType } from "@/lib/format";
import { APPLIANCE_LABEL } from "@/lib/kitchen";
import { dayName } from "@/lib/planned";
import { useBatchStore } from "@/store/batch";
import { useShoppingStore } from "@/store/shopping";
import { useTheme } from "@/theme/use-theme";

const RING = 2 * Math.PI * 11;

function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The timer that ends first, floating over the list whatever step is in view.
 * It counts down on its own, so a ticking second redraws this capsule and nothing else.
 */
function TimerCapsule({
  steps,
  titles,
  bottom,
}: {
  steps: BatchStep[];
  titles: (string | null)[];
  bottom: number;
}) {
  const theme = useTheme();
  const { t } = useTranslation();

  const { timers, checked, toggleStep } = useBatchStore(
    useShallow((state) => ({
      checked: state.checked,
      timers: state.timers,
      toggleStep: state.toggleStep,
    }))
  );

  const [now, setNow] = useState(Date.now);

  // A timer leaves once its step is ticked off.
  const running = useMemo(
    () =>
      Object.entries(timers)
        .map(([index, endsAt]) => ({ endsAt, index: Number(index) }))
        .filter((timer) => !checked.includes(timer.index))
        .sort((one, other) => one.endsAt - other.endsAt),
    [timers, checked]
  );

  useEffect(() => {
    if (running.length === 0) {
      return;
    }
    const clock = { last: Date.now() };

    const tick = setInterval(() => {
      const at = Date.now();

      if (
        running.some((timer) => timer.endsAt > clock.last && timer.endsAt <= at)
      ) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        );
      }

      clock.last = at;
      setNow(at);

      if (running.every((timer) => timer.endsAt <= at)) {
        clearInterval(tick);
      }
    }, 1000);

    return () => clearInterval(tick);
  }, [running]);

  if (running.length === 0) {
    return null;
  }
  const { index, endsAt } = running[0];
  const step = steps[index];
  const total = step.minutes * 60_000;
  const left = Math.max(0, endsAt - now);
  const done = left === 0;

  const what = [
    titles[index] ?? step.text,
    t("planning.session.timer", { minutes: step.minutes }),
    running.length > 1 ? `+${running.length - 1}` : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");

  return (
    <View
      pointerEvents="box-none"
      style={{ bottom, left: 30, position: "absolute", right: 30 }}
    >
      <Glass
        style={{
          alignItems: "center",
          borderRadius: theme.radius.pill,
          flexDirection: "row",
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
          paddingRight: 6,
          paddingVertical: 6,
        }}
      >
        <Svg width={28} height={28} viewBox="0 0 28 28">
          <Circle
            cx={14}
            cy={14}
            r={11}
            fill="none"
            stroke={theme.color.track}
            strokeWidth={3}
          />
          {left < total && (
            <Circle
              cx={14}
              cy={14}
              r={11}
              fill="none"
              stroke={done ? theme.color.positive : theme.color.accent}
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray={`${RING * (1 - left / total)} ${RING}`}
              transform="rotate(-90 14 14)"
            />
          )}
        </Svg>
        <View
          accessible
          accessibilityLabel={
            done
              ? t("planning.session.readyA11y", { what })
              : t("planning.session.leftA11y", { time: clock(left), what })
          }
          style={{ flex: 1 }}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              theme.text.figure,
              {
                color: done ? theme.color.positiveText : theme.color.ink,
                fontVariant: ["tabular-nums"],
              },
            ]}
          >
            {done ? t("planning.session.ready") : clock(left)}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              theme.text.caption,
              { color: theme.color.inkSecondary, fontSize: 12, lineHeight: 16 },
            ]}
          >
            {what}
          </Text>
        </View>
        <Tap
          onPress={() => toggleStep(index)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: false }}
          accessibilityLabel={t("planning.session.checkA11y", {
            step: step.text,
          })}
          style={{
            alignItems: "center",
            backgroundColor: theme.color.surface,
            borderRadius: 22,
            height: 44,
            justifyContent: "center",
            width: 44,
          }}
        >
          <Icon
            name="check"
            size={17}
            weight="bold"
            color={done ? theme.color.positiveText : theme.color.ink}
          />
        </Tap>
      </Glass>
    </View>
  );
}

const StepRow = memo(
  ({
    step,
    index,
    recipeTitle,
    done,
    current,
    running,
    first,
    last,
    onToggle,
    onTimer,
  }: {
    step: BatchStep;
    index: number;
    recipeTitle: string | null;
    done: boolean;
    current: boolean;
    /** Its timer is counting, in the capsule. */
    running: boolean;
    first: boolean;
    last: boolean;
    onToggle: (index: number) => void;
    onTimer: (index: number, minutes: number) => void;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const tags = [
      recipeTitle,
      step.appliance === null ? null : APPLIANCE_LABEL[step.appliance],
      `${step.minutes}\u00a0min`,
    ]
      .filter((tag) => tag !== null)
      .join(" · ");

    return (
      <View
        style={{
          backgroundColor: theme.color.card,
          borderTopLeftRadius: first ? theme.radius.card : 0,
          borderTopRightRadius: first ? theme.radius.card : 0,
          borderBottomLeftRadius: last ? theme.radius.card : 0,
          borderBottomRightRadius: last ? theme.radius.card : 0,
          borderCurve: "continuous",
          flexDirection: "row",
          alignItems: "flex-start",
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
        }}
      >
        <Tap
          onPress={() => onToggle(index)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={step.text}
          hitSlop={10}
          style={{
            width: 24,
            height: 24,
            marginTop: 12,
            borderRadius: 12,
            borderWidth: done ? 0 : 1.5,
            borderColor: theme.color.line,
            backgroundColor: done ? theme.color.primaryFill : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {done && (
            <Icon
              name="check"
              size={13}
              weight="bold"
              color={theme.color.onPrimary}
            />
          )}
        </Tap>

        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.sm,
            paddingVertical: 10,
            paddingRight: theme.space.lg,
            borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={[
                current ? theme.text.bodyStrong : theme.text.body,
                {
                  color: done ? theme.color.inkSecondary : theme.color.ink,
                  textDecorationLine: done ? "line-through" : "none",
                },
              ]}
            >
              {step.text}
            </Text>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {tags}
            </Text>
          </View>

          {step.passive &&
            !done &&
            (running ? (
              <Icon name="timer" size={18} color={theme.color.accentText} />
            ) : (
              <Tap
                onPress={() => onTimer(index, step.minutes)}
                accessibilityLabel={t("planning.session.timerA11y", {
                  minutes: step.minutes,
                })}
                hitSlop={8}
                style={{
                  minHeight: 30,
                  paddingHorizontal: 10,
                  borderRadius: theme.radius.pill,
                  borderWidth: StyleSheet.hairlineWidth * 2,
                  borderColor: theme.color.line,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Icon name="timer" size={14} color={theme.color.accentText} />
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={[theme.text.meta, { color: theme.color.accentText }]}
                >{`${step.minutes}\u00a0min`}</Text>
              </Tap>
            ))}
        </View>
      </View>
    );
  }
);

/**
 * The session as one thread across every dish, in the order the hands do it:
 * the long cooking goes in first, the chopping fills its time, the boxes last.
 * The screen stays lit while it is open, since the hands are rarely clean.
 */
export default function BatchSessionScreen() {
  useKeepAwake();
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const insets = useSafeAreaInsets();

  const {
    current,
    checked,
    timers,
    shopped,
    toggleStep,
    startTimer,
    setShopped,
    cancel,
  } = useBatchStore(
    useShallow((state) => ({
      cancel: state.cancel,
      checked: state.checked,
      current: state.current,
      setShopped: state.setShopped,
      shopped: state.shopped,
      startTimer: state.startTimer,
      timers: state.timers,
      toggleStep: state.toggleStep,
    }))
  );

  const items = useShoppingStore((state) => state.items);
  const check = useShoppingStore((state) => state.check);

  useEffect(() => {
    void useBatchStore.getState().loadCurrent();
    void useShoppingStore.getState().load();
  }, []);

  // What this session needs from the shop, unticked first: the list is the
  // same one as in Courses, so a line ticked here is ticked there.
  const toBuy = useMemo(() => {
    const lines = items.filter(
      (item) => current !== null && item.batchId === current.id
    );

    return [
      ...lines.filter((item) => !item.checked),
      ...lines.filter((item) => item.checked),
    ];
  }, [items, current]);

  const bought = toBuy.filter((item) => item.checked).length;

  // The steps in runs, in order: those that fill a cooking running on its own
  // make their own group. Also when the whole thing is likely to end.
  const timeline = useMemo(() => {
    if (current === null) {
      return {
        sections: [] as { during: boolean; data: number[] }[],
        total: 0,
        titles: [] as (string | null)[],
      };
    }
    let elapsed = 0;
    let until = 0;
    const sections: { during: boolean; data: number[] }[] = [];

    for (const [index, step] of current.steps.entries()) {
      let during = false;

      if (step.passive) {
        until = Math.max(until, elapsed + step.minutes);
      } else {
        during = elapsed < until;
        elapsed += step.minutes;
      }

      const run = sections.at(-1);

      if (run !== undefined && run.during === during) {
        run.data.push(index);
      } else {
        sections.push({ during, data: [index] });
      }
    }

    const titles = current.steps.map((step) =>
      step.recipe === null
        ? null
        : (current.recipes[step.recipe]?.title ?? null)
    );

    return { sections, titles, total: Math.max(elapsed, until) };
  }, [current]);

  const next =
    current === null
      ? -1
      : current.steps.findIndex((step, index) => !checked.includes(index));

  const callOff = () => {
    if (current === null) {
      return;
    }
    Alert.alert(
      t("planning.session.cancelAlert.title"),
      t("planning.session.cancelAlert.message"),
      [
        { style: "cancel", text: t("planning.session.cancelAlert.keep") },
        {
          onPress: () => {
            void cancel(current.id);
            // Straight back to the choices, so a new session starts from scratch.
            router.replace("/week");
          },
          style: "destructive",
          text: t("planning.session.cancelAlert.confirm"),
        },
      ]
    );
  };

  const card = {
    backgroundColor: theme.color.card,
    borderCurve: "continuous",
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;

  const back = (
    <Tap
      onPress={() => router.back()}
      accessibilityLabel={t("common.back")}
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: 2,
        marginLeft: -6,
        minHeight: 44,
        paddingRight: theme.space.sm,
      }}
    >
      <Icon
        name="back"
        size={20}
        weight="bold"
        color={theme.color.accentText}
      />
      <Text style={[theme.text.body, { color: theme.color.accentText }]}>
        {t("common.back")}
      </Text>
    </Tap>
  );

  const cancelRow = (
    <Tap
      onPress={callOff}
      accessibilityLabel={t("planning.session.cancel")}
      style={[
        card,
        { alignItems: "center", justifyContent: "center", minHeight: 50 },
      ]}
    >
      <Text style={[theme.text.body, { color: theme.color.danger }]}>
        {t("planning.session.cancel")}
      </Text>
    </Tap>
  );

  if (current === null) {
    return (
      <View
        style={{
          backgroundColor: theme.color.background,
          flex: 1,
          gap: theme.space.md,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + 6,
        }}
      >
        <View style={{ alignSelf: "flex-start" }}>{back}</View>
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {t("planning.session.none")}
        </Text>
      </View>
    );
  }

  if (!shopped && toBuy.length > 0) {
    return (
      <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
        <ScrollView
          contentContainerStyle={{
            gap: theme.space.xl,
            paddingBottom: 24,
            paddingHorizontal: theme.space.screen,
            paddingTop: insets.top + 6,
          }}
        >
          <View style={{ gap: theme.space.xxs }}>
            <View style={{ alignSelf: "flex-start" }}>{back}</View>
            <Eyebrow>{t("planning.session.shoppingStep")}</Eyebrow>
            <Text
              accessibilityRole="header"
              style={[theme.text.title, { color: theme.color.ink }]}
            >
              {t("planning.session.shoppingTitle")}
            </Text>
            <Text
              style={[theme.text.body, { color: theme.color.inkSecondary }]}
            >
              {t("planning.session.inCart", { bought, total: toBuy.length })}
            </Text>
          </View>
          <View style={card}>
            {toBuy.map((item, index) => (
              <Tap
                key={item.id}
                onPress={() => void check(item.id, !item.checked)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.checked }}
                accessibilityLabel={item.name}
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: theme.space.md,
                  paddingLeft: theme.space.lg,
                }}
              >
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: item.checked
                      ? theme.color.primaryFill
                      : "transparent",
                    borderColor: theme.color.line,
                    borderRadius: 12,
                    borderWidth: item.checked ? 0 : 1.5,
                    height: 24,
                    justifyContent: "center",
                    width: 24,
                  }}
                >
                  {item.checked && (
                    <Icon
                      name="check"
                      size={13}
                      weight="bold"
                      color={theme.color.onPrimary}
                    />
                  )}
                </View>
                <View
                  style={{
                    borderTopColor: theme.color.line,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    flex: 1,
                    justifyContent: "center",
                    minHeight: 50,
                    paddingRight: theme.space.lg,
                    paddingVertical: theme.space.sm,
                  }}
                >
                  <Text
                    style={[
                      theme.text.body,
                      {
                        color: item.checked
                          ? theme.color.inkSecondary
                          : theme.color.ink,
                        textDecorationLine: item.checked
                          ? "line-through"
                          : "none",
                      },
                    ]}
                  >
                    {item.quantity === null
                      ? item.name
                      : `${item.name}, ${item.quantity}`}
                  </Text>
                  {!item.checked &&
                    (item.usedFor !== null || item.alternative !== null) && (
                      <Text
                        numberOfLines={2}
                        style={[
                          theme.text.caption,
                          { color: theme.color.inkSecondary },
                        ]}
                      >
                        {[
                          item.usedFor === null
                            ? null
                            : t("planning.shopping.usedFor", {
                                dishes: item.usedFor,
                              }),
                          item.alternative === null
                            ? null
                            : t("planning.shopping.alternative", {
                                alternative: item.alternative,
                              }),
                        ]
                          .filter((part) => part !== null)
                          .join(" · ")}
                      </Text>
                    )}
                </View>
              </Tap>
            ))}
          </View>
          {cancelRow}
        </ScrollView>
        <BottomBar>
          <Button
            label={
              bought === toBuy.length
                ? t("planning.session.gotEverything")
                : t("planning.session.cook")
            }
            onPress={() => setShopped(true)}
          />
        </BottomBar>
      </View>
    );
  }

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SectionList
        sections={timeline.sections}
        keyExtractor={(index) => String(index)}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{
          paddingBottom: insets.bottom + 110,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + 6,
        }}
        ListHeaderComponent={
          <View style={{ gap: theme.space.xxs }}>
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              {back}
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("planning.session.steps", {
                  count: current.steps.length,
                  done: checked.length,
                })}
              </Text>
            </View>
            <Text
              accessibilityRole="header"
              style={[theme.text.title, { color: theme.color.ink }]}
            >
              {t("planning.session.title", {
                day: dayName(
                  new Date(`${current.cookDate}T12:00:00`),
                  "long",
                  locale
                ),
              })}
            </Text>
            <Text
              style={[theme.text.body, { color: theme.color.inkSecondary }]}
            >
              {t("planning.session.summary", {
                boxes: current.boxes.length * current.people,
                dishes: current.recipes
                  .map((recipe) => recipe.title)
                  .join(", "),
                minutes: timeline.total,
              })}
            </Text>
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={t("planning.session.progressA11y")}
              accessibilityValue={{
                max: current.steps.length,
                min: 0,
                now: checked.length,
              }}
              style={{
                backgroundColor: theme.color.track,
                borderRadius: 2,
                height: 4,
                marginTop: theme.space.sm,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  backgroundColor: theme.color.accent,
                  borderRadius: 2,
                  height: 4,
                  width: `${(checked.length / Math.max(1, current.steps.length)) * 100}%`,
                }}
              />
            </View>
            {toBuy.length > 0 && (
              <Tap
                onPress={() => setShopped(false)}
                accessibilityLabel={t("planning.session.reviewA11y")}
                style={{
                  alignSelf: "flex-start",
                  justifyContent: "center",
                  minHeight: 44,
                }}
              >
                <Text
                  style={[theme.text.body, { color: theme.color.accentText }]}
                >
                  {t("planning.session.review", {
                    bought,
                    total: toBuy.length,
                  })}
                </Text>
              </Tap>
            )}
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.during ? (
            <Eyebrow
              style={{
                marginBottom: 6,
                marginTop: theme.space.xl,
                paddingHorizontal: theme.space.lg,
              }}
            >
              {t("planning.session.whileCooking")}
            </Eyebrow>
          ) : (
            <View style={{ height: theme.space.xl }} />
          )
        }
        renderItem={({ item, index, section }) => (
          <StepRow
            step={current.steps[item]}
            index={item}
            recipeTitle={timeline.titles[item]}
            done={checked.includes(item)}
            current={item === next}
            running={timers[item] !== undefined}
            first={index === 0}
            last={index === section.data.length - 1}
            onToggle={toggleStep}
            onTimer={startTimer}
          />
        )}
        ListFooterComponent={
          <View style={{ gap: 6, marginTop: theme.space.xl }}>
            <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
              {t("planning.session.boxing", {
                boxes: current.boxes.length * current.people,
              })}
            </Eyebrow>
            <View style={card}>
              {current.boxes.map((box, index) => (
                <View
                  key={`${box.date}-${box.mealType}`}
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: theme.space.md,
                    paddingLeft: theme.space.lg,
                  }}
                >
                  <Icon
                    name={box.storage === "freezer" ? "snowflake" : "fridge"}
                    size={17}
                    color={theme.color.inkSecondary}
                  />
                  <View
                    style={{
                      alignItems: "center",
                      borderTopColor: theme.color.line,
                      borderTopWidth:
                        index === 0 ? 0 : StyleSheet.hairlineWidth,
                      flex: 1,
                      flexDirection: "row",
                      gap: theme.space.md,
                      minHeight: 50,
                      paddingRight: theme.space.lg,
                      paddingVertical: theme.space.sm,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={[theme.text.body, { color: theme.color.ink }]}
                      >
                        {current.recipes[box.recipe]?.title}
                      </Text>
                      <Text
                        style={[
                          theme.text.caption,
                          { color: theme.color.inkSecondary },
                        ]}
                      >
                        {`${dayName(new Date(`${box.date}T12:00:00`), "long", locale)}, ${box.mealType === "snack" ? t("planning.session.dessert") : formatMealType(box.mealType).toLowerCase()}`}
                      </Text>
                    </View>
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {box.storage === "freezer"
                        ? t("planning.storage.freezer")
                        : t("planning.storage.fridge")}
                    </Text>
                  </View>
                </View>
              ))}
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
              {t("planning.session.cool")}
            </Text>
            <View style={{ marginTop: theme.space.xl }}>{cancelRow}</View>
          </View>
        }
      />
      <TimerCapsule
        steps={current.steps}
        titles={timeline.titles}
        bottom={insets.bottom + 8}
      />
    </View>
  );
}
