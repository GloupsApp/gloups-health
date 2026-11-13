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

const formatGrams = (value: number): string =>
  (Math.round(value * 10) / 10)
    .toString()
    .replace(".", currentLanguage() === "fr" ? "," : ".");

/** One action of an opened food: an icon and a word, the width shared with its neighbours. */
const ItemAction = ({
  icon,
  label,
  accessibilityLabel,
  onPress,
  colour,
  fill = "none",
}: {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  colour: string;
  fill?: string;
}) => {
  const theme = useTheme();

  return (
    <Tap
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={{
        alignItems: "center",
        backgroundColor: theme.color.surface,
        borderRadius: theme.radius.tile,
        flex: 1,
        flexDirection: "row",
        gap: 6,
        justifyContent: "center",
        minHeight: 44,
      }}
    >
      <Icon name={icon} size={15} weight="light" color={colour} fill={fill} />
      <Text style={[theme.text.meta, { color: colour }]}>{label}</Text>
    </Tap>
  );
};

/** The pin, detach and remove actions of an opened food, each only when the caller offers it. */
const ItemActions = ({
  item,
  pinned,
  onPin,
  onDetach,
  onRemove,
}: {
  item: MealItem;
  pinned: boolean;
  onPin?: (itemId: string) => void;
  onDetach?: (itemId: string) => void;
  onRemove?: (itemId: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const alone = onPin === undefined && onDetach === undefined;

  return (
    <Animated.View
      entering={arrive(2 * STAGGER_MS)}
      exiting={LEAVE}
      style={{ flexDirection: "row", gap: theme.space.sm }}
    >
      {onPin !== undefined && (
        <ItemAction
          icon="star"
          label={
            pinned
              ? t("logging.mealItemRow.pinned")
              : t("logging.mealItemRow.pin")
          }
          accessibilityLabel={
            pinned
              ? t("logging.mealItemRow.unpinLabel", { name: item.name })
              : t("logging.mealItemRow.pinLabel", { name: item.name })
          }
          onPress={() => onPin(item.id)}
          colour={pinned ? theme.color.accentText : theme.color.inkOnSurface}
          fill={pinned ? theme.color.accent : "none"}
        />
      )}
      {onDetach !== undefined && (
        <ItemAction
          icon="external"
          label={t("logging.mealItemRow.detach")}
          accessibilityLabel={t("logging.mealItemRow.detachLabel", {
            name: item.name,
          })}
          onPress={() => onDetach(item.id)}
          colour={theme.color.inkOnSurface}
        />
      )}
      {onRemove !== undefined && (
        <ItemAction
          icon="trash"
          label={
            alone
              ? t("logging.mealItemRow.removeFromMeal")
              : t("logging.mealItemRow.remove")
          }
          accessibilityLabel={t("logging.mealItemRow.removeLabel", {
            name: item.name,
          })}
          onPress={() => onRemove(item.id)}
          colour={theme.color.danger}
        />
      )}
    </Animated.View>
  );
};

interface MacroCell {
  colour: string;
  grams: number;
  key: string;
  label: string;
}

/** The grams of each macro in an opened food, and of alcohol when it has some. */
const ItemMacros = ({ item }: { item: MealItem }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  const cells: MacroCell[] = MACROS.map((macro) => ({
    colour: theme.color[`${macro.key}Text`],
    grams: item[`${macro.key}G`],
    key: macro.key,
    label: macro.label,
  }));

  if (item.alcoholG > 0) {
    cells.push({
      colour: theme.color.accentText,
      grams: item.alcoholG,
      key: "alcohol",
      label: t("logging.mealItemRow.alcohol"),
    });
  }

  return (
    <Animated.View
      entering={arrive(STAGGER_MS)}
      exiting={LEAVE}
      style={{
        backgroundColor: theme.color.background,
        borderCurve: "continuous",
        borderRadius: theme.radius.tile,
        flexDirection: "row",
        gap: theme.space.sm,
        paddingHorizontal: theme.space.md,
        paddingVertical: 9,
      }}
    >
      {cells.map((macro) => (
        <View key={macro.key} style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[theme.text.caption, { color: macro.colour, fontSize: 12 }]}
          >
            {macro.label}
          </Text>
          <Text
            style={[theme.text.meta, { color: theme.color.ink }]}
          >{`${formatGrams(macro.grams)} g`}</Text>
        </View>
      ))}
    </Animated.View>
  );
};

/** The closed line of a food: its name, portion and figure, and the dot when it is still to check. */
const ItemHeader = ({
  item,
  open,
  settled,
  onToggle,
}: {
  item: MealItem;
  open: boolean;
  settled: boolean;
  onToggle: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useLanguageStore((state) => state.language);

  return (
    <Tap
      onPress={onToggle}
      accessibilityLabel={t(
        open
          ? "logging.mealItemRow.hideDetail"
          : "logging.mealItemRow.showDetail",
        { name: item.name }
      )}
      accessibilityState={{ expanded: open }}
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: theme.space.sm,
        minHeight: 26,
      }}
    >
      {!settled && (
        <View
          style={{
            backgroundColor: theme.color.accent,
            borderRadius: 999,
            height: 7,
            width: 7,
          }}
        />
      )}
      {/* The name owns its line: sharing it with the portion and the figure left it four characters wide. */}
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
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
            alignItems: "center",
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 6,
          }}
        >
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {formatPortion(item.quantity, item.unit, item.grams, language)}
          </Text>
          {!settled && (
            <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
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
  );
};

/**
 * One food of a meal, a row of a grouped list: the card around the rows is
 * the caller's. Closed, it is a name, a portion and a figure; touched, it
 * opens in place on the portion, its macros, the other food it may be, and
 * removal, so a wrong portion never costs a second analysis.
 *
 * A line nobody can name carries the tint dot of "à vérifier" and its one-tap
 * answers, without being opened.
 */
const MealItemRowView = ({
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
  const [open, setOpen] = useState(false);
  const settled = item.confidence >= COUNTED_CONFIDENCE;

  return (
    <Animated.View
      layout={SETTLE}
      style={{
        borderTopColor: theme.color.line,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        gap: 10,
        paddingRight: theme.space.lg,
        paddingVertical: 11,
      }}
    >
      <ItemHeader
        item={item}
        open={open}
        settled={settled}
        onToggle={() => setOpen(!open)}
      />

      {/* The answers that settle an unnamed line sit on it, so checking the plate takes no opening. */}
      {!settled && onSwap !== undefined && (
        <View style={{ marginLeft: 15 }}>
          <ItemAlternatives
            item={item}
            onPick={(name) => onSwap(item.id, name)}
            onConfirm={
              onConfirm === undefined ? undefined : () => onConfirm(item.id)
            }
            onRemove={
              onRemove === undefined ? undefined : () => onRemove(item.id)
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

      {open && <ItemMacros item={item} />}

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
          <ItemActions
            item={item}
            pinned={pinned === true}
            onPin={onPin}
            onDetach={onDetach}
            onRemove={onRemove}
          />
        )}
    </Animated.View>
  );
};

export const MealItemRow = memo(MealItemRowView);
