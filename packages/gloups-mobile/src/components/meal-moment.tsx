import type { Meal, MealType } from "@gloups/contracts";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, StyleSheet, Text, View } from "react-native";

import { BottomSheet } from "@/components/bottom-sheet";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useLocale } from "@/i18n/format";
import { formatMealType, formatTime } from "@/lib/format";
import { useTheme } from "@/theme/use-theme";

/** What VoiceOver says for each moment. */
const SLOTS: MealType[] = ["breakfast", "lunch", "dinner", "snack"];

/** A meal forgotten is noted the next day, rarely later. */
const DAYS: { id: "today" | "yesterday" | "dayBefore"; ago: number }[] = [
  { ago: 0, id: "today" },
  { ago: 1, id: "yesterday" },
  { ago: 2, id: "dayBefore" },
];

/** The hours a meal is usually noted at: now, and the two it takes to get to a phone. */
const SHORTCUTS: { id: "now" | "oneHour" | "twoHours"; ago: number }[] = [
  { ago: 0, id: "now" },
  { ago: 60, id: "oneHour" },
  { ago: 120, id: "twoHours" },
];

/** An iOS segmented control; `chosen` is -1 when the segments are actions rather than a choice. */
const Segments = ({
  items,
  chosen,
  onPick,
}: {
  items: { label: string; accessibilityLabel: string }[];
  chosen: number;
  onPick: (index: number) => void;
}) => {
  const theme = useTheme();

  return (
    <View
      style={{
        backgroundColor: theme.color.track,
        borderRadius: 12,
        flexDirection: "row",
        padding: 2,
      }}
    >
      {items.map((item, index) => {
        const active = index === chosen;

        return (
          <Tap
            key={item.label}
            disabled={active}
            dim={false}
            onPress={() => onPick(index)}
            accessibilityLabel={item.accessibilityLabel}
            accessibilityState={
              chosen === -1 ? undefined : { selected: active }
            }
            style={[
              {
                alignItems: "center",
                borderRadius: 10,
                flex: 1,
                justifyContent: "center",
                minHeight: 40,
              },
              active && {
                backgroundColor: theme.color.card,
                shadowColor: "#000000",
                shadowOffset: { height: 1, width: 0 },
                shadowOpacity: 0.12,
                shadowRadius: 3,
              },
            ]}
          >
            <Text
              style={[
                theme.text.meta,
                {
                  ...(active ? theme.font.bodyHeavy : theme.font.bodyBold),
                  color: theme.color.ink,
                },
              ]}
            >
              {item.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
};

/**
 * Where the meal sits in the day: which moment, and at what hour. A link under
 * the title, since the moment is read from the food and is usually right;
 * everything that changes it lives in the sheet behind it.
 */
export const MealMoment = ({
  meal,
  onMealType,
  onTime,
}: {
  meal: Meal;
  onMealType?: (type: MealType) => void;
  onTime?: (eatenAt: Date) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  // Read once and again on each opening, so the day names do not drift mid-render.
  const [now, setNow] = useState(() => Date.now());

  const eatenAt = new Date(meal.eatenAt);
  const editable = onMealType !== undefined || onTime !== undefined;

  const at = (hours: number, minutes: number) => {
    const moved = new Date(meal.eatenAt);
    moved.setHours(hours, minutes, 0, 0);

    return moved;
  };

  // The hour is kept: a lunch forgotten yesterday was still eaten at lunchtime.
  const onDay = (ago: number, from = now) => {
    const moved = new Date(from);
    moved.setDate(moved.getDate() - ago);
    moved.setHours(eatenAt.getHours(), eatenAt.getMinutes(), 0, 0);

    return moved;
  };

  const pastDay = DAYS.find(
    (day) =>
      day.ago > 0 && onDay(day.ago).toDateString() === eatenAt.toDateString()
  );

  const dayLabel = (id: (typeof DAYS)[number]["id"]) =>
    t(`logging.mealMoment.days.${id}`);

  const label = `${formatMealType(meal.mealType)} · ${pastDay === undefined ? "" : `${dayLabel(pastDay.id).toLowerCase()} `}${formatTime(eatenAt)}`;
  const ink = editable ? theme.color.accentText : theme.color.inkSecondary;

  return (
    <View>
      <Tap
        disabled={!editable}
        dim={false}
        onPress={() => {
          setNow(Date.now());
          setOpen(true);
        }}
        accessibilityLabel={
          editable ? t("logging.mealMoment.changeLabel", { label }) : label
        }
        hitSlop={12}
        style={{
          alignItems: "center",
          alignSelf: "flex-start",
          flexDirection: "row",
          gap: 4,
        }}
      >
        <Text style={[theme.text.meta, { color: ink }]}>{label}</Text>
        {editable && (
          <Icon name="chevronDown" size={10} weight="bold" color={ink} />
        )}
      </Tap>

      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        background={theme.color.background}
        gap={8}
        title={t("logging.mealMoment.title")}
      >
        <Eyebrow style={{ marginHorizontal: theme.space.lg }}>
          {t("logging.mealMoment.whichMoment")}
        </Eyebrow>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {SLOTS.map((type) => {
            const active = type === meal.mealType;
            const spoken = t(`logging.mealMoment.spoken.${type}`);

            return (
              <Tap
                key={type}
                disabled={onMealType === undefined || active}
                dim={!active}
                onPress={() => {
                  onMealType?.(type);
                  setOpen(false);
                }}
                accessibilityLabel={
                  active
                    ? t("logging.mealMoment.chosenMoment", { spoken })
                    : t("logging.mealMoment.fileUnder", { spoken })
                }
                accessibilityState={{ selected: active }}
                style={{
                  alignItems: "center",
                  backgroundColor: theme.color.card,
                  borderColor: active ? theme.color.accent : theme.color.card,
                  borderRadius: 16,
                  borderWidth: 2,
                  flexDirection: "row",
                  flexGrow: 1,
                  justifyContent: "space-between",
                  minHeight: 48,
                  paddingHorizontal: 14,
                  width: "48%",
                }}
              >
                <Text
                  style={[
                    theme.text.label,
                    {
                      ...(active ? theme.font.bodyHeavy : theme.font.bodyBold),
                      color: theme.color.ink,
                    },
                  ]}
                >
                  {formatMealType(type)}
                </Text>
                {active && (
                  <Icon
                    name="check"
                    size={15}
                    weight="bold"
                    color={theme.color.accentText}
                  />
                )}
              </Tap>
            );
          })}
        </View>

        {onTime !== undefined && (
          <>
            <Eyebrow
              style={{
                marginHorizontal: theme.space.lg,
                marginTop: theme.space.md,
              }}
            >
              {t("logging.mealMoment.whichDay")}
            </Eyebrow>
            <Segments
              items={DAYS.map((day) => ({
                accessibilityLabel:
                  onDay(day.ago).toDateString() === eatenAt.toDateString()
                    ? t("logging.mealMoment.chosenDay", {
                        day: dayLabel(day.id),
                      })
                    : t("logging.mealMoment.logAt", {
                        when: dayLabel(day.id).toLowerCase(),
                      }),
                label: dayLabel(day.id),
              }))}
              chosen={DAYS.findIndex(
                (day) =>
                  onDay(day.ago).toDateString() === eatenAt.toDateString()
              )}
              onPick={(index) => onTime(onDay(DAYS[index].ago, Date.now()))}
            />

            <Eyebrow
              style={{
                marginHorizontal: theme.space.lg,
                marginTop: theme.space.md,
              }}
            >
              {t("logging.mealMoment.whatTime")}
            </Eyebrow>
            <View
              style={{
                backgroundColor: theme.color.card,
                borderRadius: 20,
                gap: 4,
                padding: 8,
              }}
            >
              <Segments
                items={SHORTCUTS.map((shortcut) => ({
                  accessibilityLabel: t("logging.mealMoment.logAt", {
                    when: t(
                      `logging.mealMoment.shortcuts.${shortcut.id}`
                    ).toLowerCase(),
                  }),
                  label: t(`logging.mealMoment.shortcuts.${shortcut.id}`),
                }))}
                chosen={-1}
                onPick={(index) =>
                  onTime(new Date(Date.now() - SHORTCUTS[index].ago * 60_000))
                }
              />
              <View
                style={{
                  alignItems: "center",
                  borderTopColor: theme.color.line,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  marginTop: 4,
                }}
              >
                <DateTimePicker
                  value={eatenAt}
                  mode="time"
                  display={Platform.OS === "ios" ? "spinner" : "default"}
                  locale={locale}
                  themeVariant={theme.mode}
                  onChange={(_, picked) => {
                    if (picked !== undefined) {
                      onTime(at(picked.getHours(), picked.getMinutes()));
                    }
                  }}
                  // The wheel sizes itself around its two columns; stretched, it
                  // parks them off to one side of the sheet.
                  style={{ height: 168, width: 240 }}
                />
              </View>
            </View>
          </>
        )}
      </BottomSheet>
    </View>
  );
};
