import { mealNutritionSchema, portionUnitSchema } from "@gloups/contracts";
import type { MealNutrition, MealNutritionSummary } from "@gloups/contracts";
import { gloupsThemes, Host, TextInput, useNativeState } from "@gloups/ui";
import { useState } from "react";
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

type Nutrient = keyof MealNutrition["values"];

type PortionUnit = NonNullable<MealNutrition["portion"]>["unit"];

export interface NutritionDraft {
  basis: MealNutrition["basis"];
  labelAmount: string;
  portionAmount: string;
  unit: PortionUnit;
  values: Record<Nutrient, string>;
}

const nutrients = [
  { key: "energyKcal", label: "Energy", unit: "kcal" },
  { key: "proteinGrams", label: "Protein", unit: "g" },
  { key: "carbohydrateGrams", label: "Carbohydrates", unit: "g" },
  { key: "fatGrams", label: "Fat", unit: "g" },
] as const;

const styles = StyleSheet.create({
  action: { justifyContent: "center", minHeight: 44, paddingHorizontal: 8 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  group: { gap: 8 },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    width: "100%" as const,
  },
  title: { fontSize: 15, fontWeight: "600" },
});

export const nutritionDraft = (entry?: MealNutrition): NutritionDraft => ({
  basis: entry?.basis ?? "whole_meal",
  labelAmount: entry?.basis === "per_portion" ? String(entry.labelAmount) : "",
  portionAmount: String(entry?.portion?.amount ?? ""),
  unit: entry?.portion?.unit ?? "serving",
  values: {
    carbohydrateGrams: String(entry?.values.carbohydrateGrams ?? ""),
    energyKcal: String(entry?.values.energyKcal ?? ""),
    fatGrams: String(entry?.values.fatGrams ?? ""),
    proteinGrams: String(entry?.values.proteinGrams ?? ""),
  },
});

const readNumber = (input: string) => {
  const value = input.trim();

  if (value === "") {
    return null;
  }

  return /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/u.test(value)
    ? Number(value.replace(",", "."))
    : undefined;
};

export const parseNutrition = (draft: NutritionDraft | null) => {
  if (draft === null) {
    return { kind: "valid", value: null } as const;
  }

  const amount = readNumber(draft.portionAmount);

  const values = {
    carbohydrateGrams: readNumber(draft.values.carbohydrateGrams),
    energyKcal: readNumber(draft.values.energyKcal),
    fatGrams: readNumber(draft.values.fatGrams),
    proteinGrams: readNumber(draft.values.proteinGrams),
  };

  const portion = amount === null ? null : { amount, unit: draft.unit };

  if (
    draft.basis === "whole_meal" &&
    portion === null &&
    Object.values(values).every((value) => value === null)
  ) {
    return { kind: "valid", value: null } as const;
  }

  const entry =
    draft.basis === "whole_meal"
      ? { basis: draft.basis, portion, values }
      : {
          basis: draft.basis,
          labelAmount: readNumber(draft.labelAmount),
          portion,
          values,
        };

  const parsed = mealNutritionSchema.safeParse(entry);

  return parsed.success
    ? ({ kind: "valid", value: parsed.data } as const)
    : ({ kind: "invalid" } as const);
};

const NutritionInput = ({
  editable,
  initial,
  label,
  onChange,
}: {
  editable: boolean;
  initial: string;
  label: string;
  onChange: (value: string) => void;
}) => {
  const value = useNativeState(initial);
  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];

  return (
    <Host colorScheme={colorScheme} matchContents={{ vertical: true }}>
      <TextInput
        accessibilityLabel={label}
        editable={editable}
        keyboardType="numbers-and-punctuation"
        maxLength={16}
        onChangeText={onChange}
        onSubmitEditing={() => Keyboard.dismiss()}
        placeholder={label}
        placeholderTextColor={theme.muted}
        returnKeyType="done"
        style={{ ...styles.input, borderColor: theme.border }}
        textStyle={{ color: theme.ink }}
        value={value}
      />
    </Host>
  );
};

const NutritionChoice = ({
  disabled = false,
  label,
  onPress,
  selected,
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  selected?: boolean;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? {} : { selected }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.action,
        selected && { backgroundColor: theme.accentSurface },
      ]}
    >
      <Text style={[styles.title, { color: theme.ink }]}>{label}</Text>
    </Pressable>
  );
};

export const MealNutritionFields = ({
  draft,
  editable,
  onChange,
}: {
  draft: NutritionDraft;
  editable: boolean;
  onChange: (draft: NutritionDraft) => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const perPortion = draft.basis === "per_portion";

  return (
    <View style={styles.group}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.ink }]}
      >
        Portion and nutrition
      </Text>
      <Text style={{ color: theme.muted }}>
        Add the amounts you know. Blank nutrients stay unknown.
      </Text>
      <View style={styles.choices}>
        <NutritionChoice
          disabled={!editable}
          label="Whole meal"
          selected={!perPortion}
          onPress={() => onChange({ ...draft, basis: "whole_meal" })}
        />
        <NutritionChoice
          disabled={!editable}
          label="Per portion on label"
          selected={perPortion}
          onPress={() => onChange({ ...draft, basis: "per_portion" })}
        />
      </View>
      <NutritionInput
        editable={editable}
        initial={draft.portionAmount}
        label="Amount eaten"
        onChange={(portionAmount) => onChange({ ...draft, portionAmount })}
      />
      <View style={styles.choices}>
        {portionUnitSchema.options.map((unit) => (
          <NutritionChoice
            key={unit}
            disabled={!editable}
            label={unit}
            selected={unit === draft.unit}
            onPress={() => onChange({ ...draft, unit })}
          />
        ))}
      </View>
      {perPortion && (
        <NutritionInput
          editable={editable}
          initial={draft.labelAmount}
          label={`Amount on label (${draft.unit})`}
          onChange={(labelAmount) => onChange({ ...draft, labelAmount })}
        />
      )}
      {nutrients.map(({ key, label, unit }) => (
        <NutritionInput
          key={key}
          editable={editable}
          initial={draft.values[key]}
          label={`${label} (${unit})`}
          onChange={(value) =>
            onChange({ ...draft, values: { ...draft.values, [key]: value } })
          }
        />
      ))}
    </View>
  );
};

const quantityLabel = (value: number, unit: string) => {
  const label =
    value > 0 && value < 0.1
      ? "<0.1"
      : new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(
          value
        );

  return `${label} ${unit}`;
};

export const MealNutritionTotals = ({
  mealNames,
  summary,
}: {
  mealNames: ReadonlyMap<string, string>;
  summary: MealNutritionSummary;
}) => {
  const [details, setDetails] = useState(false);
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <View style={styles.group}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.ink }]}
      >
        Recorded nutrition
      </Text>
      {nutrients.map(({ key, label, unit }) => {
        const total = summary.totals[key];

        const value =
          total.state === "missing"
            ? "Unknown"
            : quantityLabel(total.value, unit);

        return (
          <Text key={key} style={{ color: theme.ink }}>
            {label} · {value}
            {total.state === "partial" ? " (partial)" : ""}
          </Text>
        );
      })}
      <NutritionChoice
        label={details ? "Hide meal contributions" : "Show meal contributions"}
        onPress={() => setDetails(!details)}
      />
      {details &&
        summary.contributions.map(({ mealId, values }) => (
          <View key={mealId} style={styles.group}>
            <Text style={[styles.title, { color: theme.ink }]}>
              {mealNames.get(mealId)}
            </Text>
            {nutrients.map(({ key, label, unit }) => {
              const value = values[key];

              return (
                <Text key={key} style={{ color: theme.muted }}>
                  {label} ·{" "}
                  {value === null ? "Unknown" : quantityLabel(value, unit)}
                </Text>
              );
            })}
          </View>
        ))}
    </View>
  );
};
