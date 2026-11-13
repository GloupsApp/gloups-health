import {
  PICKABLE_UNITS,
  quantityInUnit,
  quantityStep,
  unitName,
} from "@gloups/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useLanguageStore } from "@/i18n";
import { useTheme } from "@/theme/use-theme";

/**
 * How much of a food was eaten. The stepper covers the common nudge, the field
 * covers the exact figure, and the unit covers saying the same portion in
 * other words: 30 g of chocolate is 3 squares, and the calories do not move.
 */
export const QuantityEditor = ({
  quantity,
  unit,
  grams,
  onChange,
}: {
  quantity: number;
  unit: string;
  /** What that portion weighs, so another unit can say the same plate. */
  grams: number | null;
  onChange: (quantity: number, unit?: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  // French writes 1,5 where English writes 1.5; the field reads either.
  const language = useLanguageStore((state) => state.language);
  const decimal = language === "fr" ? "," : ".";
  const [typed, setTyped] = useState<string | null>(null);
  const [pickingUnit, setPickingUnit] = useState(false);

  const commit = () => {
    const value = Number((typed ?? "").replace(",", "."));
    setTyped(null);

    if (Number.isFinite(value) && value > 0 && value !== quantity) {
      onChange(value);
    }
  };

  // The iOS stepper: one capsule, minus and plus either side of a hairline.
  const step = {
    alignItems: "center" as const,
    height: 34,
    justifyContent: "center" as const,
    width: 48,
  };

  return (
    <View style={{ gap: theme.space.sm }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <TextInput
          value={
            typed ??
            String(Math.round(quantity * 10) / 10).replace(".", decimal)
          }
          onChangeText={setTyped}
          onBlur={commit}
          onSubmitEditing={commit}
          keyboardType="decimal-pad"
          returnKeyType="done"
          selectTextOnFocus
          accessibilityLabel={t("logging.quantityEditor.quantity")}
          style={{
            backgroundColor: theme.color.surface,
            borderRadius: theme.radius.tile,
            minHeight: 44,
            minWidth: 64,
            paddingHorizontal: 10,
            textAlign: "center",
            ...theme.font.rounded,
            color: theme.color.ink,
            fontSize: 17,
            fontWeight: "600",
          }}
        />

        <Tap
          onPress={() => setPickingUnit(!pickingUnit)}
          accessibilityLabel={t("logging.quantityEditor.changeUnit")}
          accessibilityState={{ expanded: pickingUnit }}
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 4,
            minHeight: 44,
            paddingHorizontal: theme.space.sm,
          }}
        >
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {unitName(unit, language)}
          </Text>
          <View
            style={{ transform: [{ rotate: pickingUnit ? "180deg" : "0deg" }] }}
          >
            <Icon
              name="chevronDown"
              size={12}
              weight="bold"
              color={theme.color.accentText}
            />
          </View>
        </Tap>

        <View style={{ flex: 1 }} />

        {/* Arithmetic, not an analysis: moving a portion costs nothing. */}
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.surface,
            borderCurve: "continuous",
            borderRadius: 9,
            flexDirection: "row",
          }}
        >
          <Tap
            onPress={() => onChange(quantityStep(quantity, unit, -1))}
            accessibilityLabel={t("logging.quantityEditor.less")}
            hitSlop={5}
            style={step}
          >
            <Icon name="minus" size={15} weight="bold" />
          </Tap>
          <View
            style={{
              backgroundColor: theme.color.line,
              height: 18,
              width: StyleSheet.hairlineWidth,
            }}
          />
          <Tap
            onPress={() => onChange(quantityStep(quantity, unit, 1))}
            accessibilityLabel={t("logging.quantityEditor.more")}
            hitSlop={5}
            style={step}
          >
            <Icon name="plus" size={15} weight="bold" />
          </Tap>
        </View>
      </View>

      {pickingUnit && (
        <View style={{ gap: theme.space.sm }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {PICKABLE_UNITS.map((option) => (
              <Tap
                key={option}
                onPress={() => {
                  setPickingUnit(false);

                  // Grams of a piece are its weight, not the number one.
                  if (option !== unit) {
                    onChange(
                      quantityInUnit({ grams, quantity, unit }, option),
                      option
                    );
                  }
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: option === unit }}
                hitSlop={5}
                style={{
                  backgroundColor:
                    option === unit
                      ? theme.color.primaryFill
                      : theme.color.surface,
                  borderRadius: theme.radius.pill,
                  justifyContent: "center",
                  minHeight: 34,
                  paddingHorizontal: theme.space.md,
                }}
              >
                <Text
                  style={[
                    theme.text.meta,
                    {
                      color:
                        option === unit
                          ? theme.color.onPrimary
                          : theme.color.inkOnSurface,
                    },
                  ]}
                >
                  {unitName(option, language)}
                </Text>
              </Tap>
            ))}
          </View>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("logging.quantityEditor.unitNote")}
          </Text>
        </View>
      )}
    </View>
  );
};
