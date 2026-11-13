import type { MealItem } from "@gloups/contracts";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/**
 * A photo cannot always tell an apple from a nectarine. Rather than pick one
 * silently, the model names the other candidate and the person settles it in
 * one tap. While it is unsettled the line counts at its estimate and stays
 * flagged; the first chip is the one that settles it.
 */
export const ItemAlternatives = ({
  item,
  onPick,
  onConfirm,
  onRemove,
}: {
  item: MealItem;
  onPick: (name: string) => void;
  /** Offered when the model was unsure: says the first reading was right. */
  onConfirm?: () => void;
  /** Offered when the model was unsure: the plate may simply not have had it. */
  onRemove?: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (
    item.alternatives.length === 0 &&
    onRemove === undefined &&
    onConfirm === undefined
  ) {
    return null;
  }

  // 32 pt chips keep a 44 pt target through their hit slop.
  const chip = {
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.pill,
    justifyContent: "center" as const,
    minHeight: 32,
    paddingHorizontal: 12,
  };

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
      }}
    >
      {onConfirm === undefined ? (
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {t("logging.itemAlternatives.orRather")}
        </Text>
      ) : (
        <Tap
          onPress={onConfirm}
          hitSlop={6}
          accessibilityLabel={t("logging.itemAlternatives.confirmLabel", {
            name: item.name,
          })}
          style={chip}
        >
          <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
            {t("logging.itemAlternatives.confirm")}
          </Text>
        </Tap>
      )}
      {item.alternatives.map((alternative) => (
        <Tap
          key={alternative.name}
          onPress={() => onPick(alternative.name)}
          hitSlop={6}
          accessibilityLabel={t("logging.itemAlternatives.swapLabel", {
            alternative: alternative.name,
            name: item.name,
          })}
          style={chip}
        >
          <Text style={[theme.text.meta, { color: theme.color.inkOnSurface }]}>
            {`${alternative.name} · ${alternative.kcal}\u00A0cal`}
          </Text>
        </Tap>
      ))}
      {onRemove !== undefined && (
        <Tap
          onPress={onRemove}
          hitSlop={6}
          accessibilityLabel={t("logging.itemAlternatives.removeLabel", {
            name: item.name,
          })}
          style={chip}
        >
          <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
            {t("logging.itemAlternatives.remove")}
          </Text>
        </Tap>
      )}
    </View>
  );
};
