import { COUNTED_CONFIDENCE, formatPortion } from "@gloups/contracts";
import type { MealItem } from "@gloups/contracts";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  FadeOut,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";

import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { Tap } from "@/components/tap";
import { currentLanguage, useLanguageStore } from "@/i18n";
import { formatCalories } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { arrive, STAGGER_MS } from "@/theme/motion";
import { useTheme } from "@/theme/use-theme";

import { ItemAlternatives } from "./item-alternatives";
import { QuantityEditor } from "./quantity-editor";

const SETTLE = LinearTransition.springify()
  .duration(520)
  .dampingRatio(0.8)
  .reduceMotion(ReduceMotion.System);

const LEAVE = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

function formatGrams(value: number): string {
  return (Math.round(value * 10) / 10)
    .toString()
    .replace(".", currentLanguage() === "fr" ? "," : ".");
}

/**
 * One food of a meal, a row of a grouped list: the card around the rows is
 * the caller's. Closed, it is a name, a portion and a figure; touched, it
 * opens in place on the portion, its macros, the other food it may be, and
 * removal, so a wrong portion never costs a second analysis.
 *
 * A line nobody can name carries the tint dot of "à vérifier" and its one-tap
 * answers, without being opened.
 */
export const MealItemRow = memo(
  ({
    item,
    divider = false,
    onSwap,
    onConfirm,
    onResize,
    onRemove,
    onDetach,
    onPin,
    pinned,
  }: {
    item: MealItem;
    /** Draws the hairline above, inset like every grouped list. */
    divider?: boolean;
    onSwap?: (itemId: string, name: string) => void;
    /** Vouches for a line the model could not name, so its calories count. */
    onConfirm?: (itemId: string) => void;
    onResize?: (itemId: string, quantity: number, unit?: string) => void;
    onRemove?: (itemId: string) => void;
    /** Moves this food out into a meal of its own. */
    onDetach?: (itemId: string) => void;
    onPin?: (itemId: string) => void;
    pinned?: boolean;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const language = useLanguageStore((state) => state.language);
    const [open, setOpen] = useState(false);
    const settled = item.confidence >= COUNTED_CONFIDENCE;
    const alone = onPin === undefined && onDetach === undefined;

    const action = (
      icon: IconName,
      label: string,
      accessibilityLabel: string,
      onPress: () => void,
      colour: string,
      fill = "none"
    ) => (
      <Tap
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
        style={{
          flex: 1,
          minHeight: 44,
          borderRadius: theme.radius.tile,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          backgroundColor: theme.color.surface,
        }}
      >
        <Icon name={icon} size={15} weight="light" color={colour} fill={fill} />
        <Text style={[theme.text.meta, { color: colour }]}>{label}</Text>
      </Tap>
    );

    return (
      <Animated.View
        layout={SETTLE}
        style={{
          paddingRight: theme.space.lg,
          paddingVertical: 11,
          gap: 10,
          borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
          borderTopColor: theme.color.line,
        }}
      >
        <Tap
          onPress={() => setOpen(!open)}
          accessibilityLabel={t(
            open
              ? "logging.mealItemRow.hideDetail"
              : "logging.mealItemRow.showDetail",
            { name: item.name }
          )}
          accessibilityState={{ expanded: open }}
          style={{
            minHeight: 26,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.sm,
          }}
        >
          {!settled && (
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 999,
                backgroundColor: theme.color.accent,
              }}
            />
          )}
          {/* The name owns its line: sharing it with the portion and the figure left it four characters wide. */}
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text
              numberOfLines={2}
              style={[
                open ? theme.text.bodyStrong : theme.text.body,
                { color: theme.color.ink },
              ]}
            >
              {item.name}
            </Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 6,
              }}
            >
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {formatPortion(item.quantity, item.unit, item.grams, language)}
              </Text>
              {!settled && (
                <Text
                  style={[theme.text.meta, { color: theme.color.accentText }]}
                >
                  {t("logging.mealItemRow.toCheck")}
                </Text>
              )}
            </View>
          </View>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {formatCalories(item.kcal)}
          </Text>
          {open && (
            <View style={{ transform: [{ rotate: "180deg" }] }}>
              <Icon
                name="chevronDown"
                size={13}
                weight="bold"
                color={theme.color.inkTertiary}
              />
            </View>
          )}
        </Tap>

        {/* The answers that settle an unnamed line sit on it, so checking the plate takes no opening. */}
        {!settled && onSwap !== undefined && (
          <View style={{ marginLeft: 15 }}>
            <ItemAlternatives
              item={item}
              onPick={(name) => onSwap(item.id, name)}
              onConfirm={
                onConfirm !== undefined ? () => onConfirm(item.id) : undefined
              }
              onRemove={
                onRemove !== undefined ? () => onRemove(item.id) : undefined
              }
            />
          </View>
        )}

        {open && onResize !== undefined && (
          <Animated.View entering={arrive()} exiting={LEAVE}>
            <QuantityEditor
              quantity={item.quantity}
              unit={item.unit}
              grams={item.grams}
              onChange={(quantity, unit) => onResize(item.id, quantity, unit)}
            />
          </Animated.View>
        )}

        {open && (
          <Animated.View
            entering={arrive(STAGGER_MS)}
            exiting={LEAVE}
            style={{
              flexDirection: "row",
              gap: theme.space.sm,
              backgroundColor: theme.color.background,
              borderRadius: theme.radius.tile,
              borderCurve: "continuous",
              paddingHorizontal: theme.space.md,
              paddingVertical: 9,
            }}
          >
            {[
              ...MACROS.map((macro) => ({
                key: macro.key as string,
                label: macro.label,
                colour: theme.color[`${macro.key}Text`],
                grams: item[`${macro.key}G`],
              })),
              ...(item.alcoholG > 0
                ? [
                    {
                      key: "alcohol",
                      label: t("logging.mealItemRow.alcohol"),
                      colour: theme.color.accentText,
                      grams: item.alcoholG,
                    },
                  ]
                : []),
            ].map((macro) => (
              <View key={macro.key} style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    theme.text.caption,
                    { fontSize: 12, color: macro.colour },
                  ]}
                >
                  {macro.label}
                </Text>
                <Text
                  style={[theme.text.meta, { color: theme.color.ink }]}
                >{`${formatGrams(macro.grams)} g`}</Text>
              </View>
            ))}
          </Animated.View>
        )}

        {open &&
          settled &&
          onSwap !== undefined &&
          item.alternatives.length > 0 && (
            <Animated.View entering={arrive(STAGGER_MS)} exiting={LEAVE}>
              <ItemAlternatives
                item={item}
                onPick={(name) => onSwap(item.id, name)}
              />
            </Animated.View>
          )}

        {open &&
          (onPin !== undefined ||
            onRemove !== undefined ||
            onDetach !== undefined) && (
            <Animated.View
              entering={arrive(2 * STAGGER_MS)}
              exiting={LEAVE}
              style={{ flexDirection: "row", gap: theme.space.sm }}
            >
              {onPin !== undefined &&
                action(
                  "star",
                  pinned === true
                    ? t("logging.mealItemRow.pinned")
                    : t("logging.mealItemRow.pin"),
                  pinned === true
                    ? t("logging.mealItemRow.unpinLabel", { name: item.name })
                    : t("logging.mealItemRow.pinLabel", { name: item.name }),
                  () => onPin(item.id),
                  pinned === true
                    ? theme.color.accentText
                    : theme.color.inkOnSurface,
                  pinned === true ? theme.color.accent : "none"
                )}
              {onDetach !== undefined &&
                action(
                  "external",
                  t("logging.mealItemRow.detach"),
                  t("logging.mealItemRow.detachLabel", { name: item.name }),
                  () => onDetach(item.id),
                  theme.color.inkOnSurface
                )}
              {onRemove !== undefined &&
                action(
                  "trash",
                  alone
                    ? t("logging.mealItemRow.removeFromMeal")
                    : t("logging.mealItemRow.remove"),
                  t("logging.mealItemRow.removeLabel", { name: item.name }),
                  () => onRemove(item.id),
                  theme.color.danger
                )}
            </Animated.View>
          )}
      </Animated.View>
    );
  }
);
