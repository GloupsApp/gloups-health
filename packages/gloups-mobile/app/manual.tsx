import { formatQuantity } from "@gloups/contracts";
import type { FavoriteLine } from "@gloups/contracts";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { memo, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddFoodSheet } from "@/components/add-food-sheet";
import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { UndoRemove } from "@/components/undo-remove";
import { useLanguageStore } from "@/i18n";
import { formatCalories, formatKcal } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { sendOrQueue } from "@/store/analysis";
import { useTheme } from "@/theme/use-theme";

const LineRowView = ({
  line,
  at,
  onRemove,
}: {
  line: FavoriteLine;
  at: number;
  onRemove: (line: FavoriteLine, at: number) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useLanguageStore((state) => state.language);

  const rowActions = useMemo(
    () => [{ label: t("logging.mealItemRow.remove"), name: "delete" }],
    [t]
  );

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(_progress, _translation, swipeable) => (
        <Tap
          onPress={() => {
            swipeable.close();
            onRemove(line, at);
          }}
          accessibilityLabel={t("logging.manual.removeLabel", {
            name: line.name,
          })}
          style={{
            alignItems: "center",
            backgroundColor: theme.color.danger,
            justifyContent: "center",
            minWidth: 88,
            paddingHorizontal: theme.space.md,
          }}
        >
          <Icon name="trash" size={18} color="#FFFFFF" />
        </Tap>
      )}
    >
      {/* The swipe is for the finger; VoiceOver gets the same removal as a row action. */}
      <View
        accessible
        accessibilityLabel={`${line.name}, ${formatQuantity(line.quantity, line.unit, language)}, ${formatCalories(line.kcal)}`}
        accessibilityActions={rowActions}
        onAccessibilityAction={() => onRemove(line, at)}
        style={{
          backgroundColor: theme.color.card,
          paddingLeft: theme.space.lg,
        }}
      >
        <View
          style={{
            alignItems: "center",
            borderBottomColor: theme.color.line,
            borderBottomWidth: StyleSheet.hairlineWidth,
            flexDirection: "row",
            gap: theme.space.md,
            minHeight: 48,
            paddingRight: theme.space.lg,
          }}
        >
          <Text
            numberOfLines={2}
            style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
          >
            {line.name}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {formatQuantity(line.quantity, line.unit, language)}
          </Text>
          <Text
            style={[
              theme.text.bodyStrong,
              { color: theme.color.ink, minWidth: 64, textAlign: "right" },
            ]}
          >
            {formatCalories(line.kcal)}
          </Text>
        </View>
      </View>
    </ReanimatedSwipeable>
  );
};

const LineRow = memo(LineRowView);

/** What the lines add up to, in calories and grams of each macro. */
const sumLines = (lines: FavoriteLine[]) => {
  const sum = { carb: 0, fat: 0, kcal: 0, protein: 0 };

  for (const line of lines) {
    sum.carb += line.carbG;
    sum.fat += line.fatG;
    sum.kcal += line.kcal;
    sum.protein += line.proteinG;
  }

  return sum;
};

/**
 * A meal logged without the model: picked from what this person already eats,
 * or typed in. This is what the day's last analysis leaves behind, and the
 * only way in when there is no network worth waiting for.
 */
const ManualScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // A sentence written elsewhere becomes the name of the first line to fill in.
  // A past day to add to (YYYY-MM-DD) is noted at noon; the moment is read from the food.
  const { q, date } = useLocalSearchParams<{ q?: string; date?: string }>();
  const [lines, setLines] = useState<FavoriteLine[]>([]);
  const [picking, setPicking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const [removed, setRemoved] = useState<{
    line: FavoriteLine;
    at: number;
  } | null>(null);

  const total = useMemo(() => sumLines(lines), [lines]);

  const remove = useCallback((line: FavoriteLine, at: number) => {
    setRemoved({ at, line });
    setLines((current) => current.filter((_, index) => index !== at));
  }, []);

  const save = async () => {
    if (lines.length === 0) {
      return;
    }

    setSaving(true);
    setFailed(false);

    // Offline, the meal waits in the queue: that is a success too.
    const result = await sendOrQueue("/meals", {
      eatenAt: (date === undefined
        ? new Date()
        : new Date(`${date}T12:00:00`)
      ).toISOString(),
      items: lines,
    });

    setSaving(false);

    if (result.status === "error") {
      setFailed(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);

      return;
    }

    router.back();
    announceLogged(result);
  };

  const macros: [string, number, string][] = [
    [t("logging.manual.protein"), total.protein, theme.color.protein],
    [t("logging.manual.carbs"), total.carb, theme.color.carb],
    [t("logging.manual.fat"), total.fat, theme.color.fat],
  ];

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          gap: theme.space.md,
          paddingBottom: 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {t("logging.manual.title")}
        </Text>

        <View
          style={{
            backgroundColor: theme.color.card,
            borderCurve: "continuous",
            borderRadius: theme.radius.card,
            gap: theme.space.xs,
            paddingHorizontal: theme.space.lg,
            paddingVertical: 14,
          }}
        >
          <View
            style={{ alignItems: "baseline", flexDirection: "row", gap: 5 }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              style={[
                theme.text.figureLarge,
                { color: theme.color.ink, flexShrink: 1 },
              ]}
            >
              {formatKcal(total.kcal)}
            </Text>
            <Text
              style={[theme.text.meta, { color: theme.color.inkSecondary }]}
            >
              cal
            </Text>
          </View>
          <View
            style={{ columnGap: 14, flexDirection: "row", flexWrap: "wrap" }}
          >
            {macros.map(([label, grams, colour]) => (
              <View
                key={label}
                style={{ alignItems: "center", flexDirection: "row", gap: 5 }}
              >
                <View
                  style={{
                    backgroundColor: colour,
                    borderRadius: 4,
                    height: 7,
                    width: 7,
                  }}
                />
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >{`${label} ${Math.round(grams)}\u00A0g`}</Text>
              </View>
            ))}
          </View>
        </View>

        {lines.length === 0 && (
          <Text
            style={[
              theme.text.body,
              {
                color: theme.color.inkSecondary,
                paddingHorizontal: theme.space.lg,
              },
            ]}
          >
            {t("logging.manual.intro")}
          </Text>
        )}

        <View style={{ gap: 6, marginTop: theme.space.sm }}>
          <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
            {t("logging.manual.foods")}
          </Eyebrow>
          <View
            style={{
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              overflow: "hidden",
            }}
          >
            {/* The app has no gesture root of its own; the swipes need one around them. */}
            <GestureHandlerRootView>
              {lines.map((line, index) => (
                <LineRow
                  key={`${line.name}-${index}`}
                  line={line}
                  at={index}
                  onRemove={remove}
                />
              ))}
            </GestureHandlerRootView>
            <Tap
              onPress={() => setPicking(true)}
              accessibilityLabel={t("logging.mealResult.addFood")}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: theme.space.md,
                minHeight: 48,
                paddingHorizontal: theme.space.lg,
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: theme.color.primaryFill,
                  borderRadius: 11,
                  height: 22,
                  justifyContent: "center",
                  width: 22,
                }}
              >
                <Icon
                  name="plus"
                  size={12}
                  weight="bold"
                  color={theme.color.onPrimary}
                />
              </View>
              <Text
                style={[theme.text.body, { color: theme.color.accentText }]}
              >
                {t("logging.mealResult.addFood")}
              </Text>
            </Tap>
          </View>
          {lines.length > 0 && (
            <Text
              style={[
                theme.text.caption,
                {
                  color: theme.color.inkSecondary,
                  paddingHorizontal: theme.space.lg,
                },
              ]}
            >
              {t("logging.manual.swipeHint")}
            </Text>
          )}
        </View>

        {failed && (
          <Text
            accessibilityRole="alert"
            style={[
              theme.text.caption,
              { color: theme.color.danger, paddingHorizontal: theme.space.lg },
            ]}
          >
            {t("logging.manual.failed")}
          </Text>
        )}
      </ScrollView>

      <View
        style={{
          gap: theme.space.sm,
          paddingBottom: insets.bottom + theme.space.lg,
          paddingHorizontal: theme.space.screen,
        }}
      >
        {removed !== null && (
          <UndoRemove
            key={`${removed.line.name}-${removed.at}`}
            line={removed.line}
            onExpire={() => setRemoved(null)}
            onUndo={(line) => {
              const { at } = removed;
              setRemoved(null);
              setLines((current) => [
                ...current.slice(0, at),
                line,
                ...current.slice(at),
              ]);
            }}
          />
        )}
        <Button
          label={t("logging.manual.save")}
          disabled={lines.length === 0}
          loading={saving}
          onPress={() => {
            void save();
          }}
        />
      </View>

      <AddFoodSheet
        visible={picking}
        prefill={q}
        onClose={() => setPicking(false)}
        onPick={(line) => setLines((current) => [...current, line])}
      />
    </View>
  );
};

export default ManualScreen;
