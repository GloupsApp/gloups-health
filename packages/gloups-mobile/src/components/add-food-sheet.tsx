import { PICKABLE_UNITS, formatPortion, unitName } from "@gloups/contracts";
import type { FavoriteLine, FoodSuggestion } from "@gloups/contracts";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SearchField } from "@/components/search-field";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { useLanguageStore } from "@/i18n";
import { formatCalories } from "@/lib/format";
import { useFavoritesStore } from "@/store/favorites";
import { useTheme } from "@/theme/use-theme";

const EMPTY = {
  carbG: "",
  fatG: "",
  fiberG: "",
  kcal: "",
  name: "",
  proteinG: "",
  quantity: "100",
};

type Form = typeof EMPTY;

const figure = (value: string) => Number(value.replace(",", "."));

const FoodRow = memo(
  ({
    food,
    last,
    disabled,
    onTake,
  }: {
    food: FoodSuggestion;
    last: boolean;
    disabled: boolean;
    onTake: (food: FoodSuggestion) => void;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const language = useLanguageStore((state) => state.language);
    return (
      <Tap
        disabled={disabled}
        dim={false}
        onPress={() => onTake(food)}
        accessibilityLabel={t("logging.addFoodSheet.addLabel", {
          name: food.name,
        })}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingLeft: theme.space.lg,
        }}
      >
        {food.favoriteId !== null && (
          <Icon
            name="star"
            size={14}
            weight="light"
            color={theme.color.accent}
            fill={theme.color.accent}
          />
        )}
        <View
          style={{
            flex: 1,
            minHeight: 48,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.md,
            paddingVertical: theme.space.sm,
            paddingRight: theme.space.lg,
            borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
            borderBottomColor: theme.color.line,
          }}
        >
          <Text
            numberOfLines={2}
            style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
          >
            {food.name}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {`${formatPortion(food.quantity, food.unit, food.grams, language)} · ${formatCalories(food.kcal)}`}
          </Text>
        </View>
      </Tap>
    );
  }
);

/**
 * Adds one food to a meal. What this person already eats comes first and costs
 * nothing; describing it to the model is the fallback, and typing the values
 * is what still works when the day's analyses are spent.
 */
export function AddFoodSheet({
  visible,
  onClose,
  onPick,
  onDescribe,
  prefill,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (line: FavoriteLine) => void;
  onDescribe?: (text: string) => void;
  /** A name to start the typed form with, open. */
  prefill?: string;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useLanguageStore((state) => state.language);
  const insets = useSafeAreaInsets();
  const search = useFavoritesStore((state) => state.search);
  const [taking, setTaking] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FoodSuggestion[]>([]);

  const [typing, setTyping] = useState(
    prefill !== undefined && prefill.length > 0
  );

  // The typed values live in the fields; the sheet only hears whether they are enough.
  const form = useRef<Form>({ ...EMPTY, name: prefill ?? "" });

  // What the fields start from when they open; they keep their own letters after.
  const [shown, setShown] = useState<Form>(() => ({
    ...EMPTY,
    name: prefill ?? "",
  }));

  const [ready, setReady] = useState(false);
  const [unit, setUnit] = useState("g");
  // The query the results on screen answer; any other one is still on its way.
  const [answered, setAnswered] = useState<string | null>(null);
  const searching = answered !== query;

  useEffect(() => {
    if (!visible) {
      return;
    }

    let current = true;
    // The field settles before it speaks, but an older answer can still land last.
    void search(query).then((found) => {
      if (!current) {
        return;
      }
      setResults(found);
      setAnswered(query);
    });

    return () => {
      current = false;
    };
  }, [query, search, visible]);

  const sections = useMemo(
    () =>
      [
        ["favorites", results.filter((food) => food.favoriteId !== null)],
        ["usual", results.filter((food) => food.favoriteId === null)],
      ] as ["favorites" | "usual", FoodSuggestion[]][],
    [results]
  );

  const close = useCallback(() => {
    setQuery("");
    setTyping(false);
    setTaking(false);
    form.current = { ...EMPTY };
    setShown({ ...EMPTY });
    setReady(false);
    setUnit("g");
    setAnswered(null);
    onClose();
  }, [onClose]);

  const take = useCallback(
    (line: FavoriteLine) => {
      setTaking(true);
      onPick(line);
      close();
    },
    [close, onPick]
  );

  const edit = useCallback((key: keyof Form, value: string) => {
    const next = { ...form.current, [key]: value };
    form.current = next;
    setReady(
      next.name.trim().length > 1 &&
        figure(next.quantity) > 0 &&
        next.kcal !== "" &&
        figure(next.kcal) >= 0
    );
  }, []);

  const addTyped = () => {
    const typed = form.current;
    const quantity = figure(typed.quantity);

    const number = (value: string) => {
      const parsed = figure(value);

      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    };

    take({
      alcoholG: 0,
      carbG: number(typed.carbG),
      fatG: number(typed.fatG),
      fiberG: number(typed.fiberG),
      grams: unit === "g" || unit === "ml" ? quantity : null,
      hidden: false,
      kcal: Math.round(figure(typed.kcal)),
      name: typed.name.trim(),
      proteinG: number(typed.proteinG),
      quantity,
      unit,
    });
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ backgroundColor: theme.color.background, flex: 1 }}
      >
        <SheetHeader onClose={close} title={t("logging.addFoodSheet.title")} />

        <ScrollView
          contentContainerStyle={{
            gap: theme.space.lg,
            paddingBottom: insets.bottom + 24,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.sm,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <SearchField
            placeholder={t("logging.addFoodSheet.searchPlaceholder")}
            onSearch={setQuery}
            autoFocus={!typing}
            delayMs={180}
          />

          {searching && results.length === 0 && (
            <ActivityIndicator color={theme.color.accent} />
          )}

          {/* Two sections rather than twenty rows: a starred food lost among
              the recent ones reads as a star that did nothing. */}
          {sections.map(([title, rows]) =>
            rows.length === 0 ? null : (
              <View key={title} style={{ gap: 6 }}>
                <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                  {t(`logging.addFoodSheet.sections.${title}`)}
                </Eyebrow>
                <View
                  style={{
                    backgroundColor: theme.color.card,
                    borderCurve: "continuous",
                    borderRadius: theme.radius.card,
                    overflow: "hidden",
                  }}
                >
                  {rows.map((food, index) => (
                    <FoodRow
                      key={`${food.favoriteId ?? "recent"}-${food.name}`}
                      food={food}
                      last={index === rows.length - 1}
                      disabled={taking}
                      onTake={take}
                    />
                  ))}
                </View>
              </View>
            )
          )}

          {onDescribe !== undefined && query.length > 1 && (
            <Tap
              onPress={() => {
                onDescribe(query);
                close();
              }}
              style={{
                alignItems: "center",
                backgroundColor: theme.color.card,
                borderCurve: "continuous",
                borderRadius: theme.radius.card,
                flexDirection: "row",
                gap: theme.space.md,
                minHeight: 56,
                paddingHorizontal: theme.space.lg,
                paddingVertical: 10,
              }}
            >
              <Icon name="sparkles" size={18} color={theme.color.accent} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text
                  style={[theme.text.body, { color: theme.color.accentText }]}
                >
                  {t("logging.addFoodSheet.ask", { query })}
                </Text>
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {t("logging.addFoodSheet.askCost")}
                </Text>
              </View>
              <Icon
                name="chevron"
                size={13}
                weight="bold"
                color={theme.color.inkTertiary}
              />
            </Tap>
          )}

          <View style={{ gap: 6 }}>
            <Tap
              onPress={() => {
                if (!typing) {
                  setShown(form.current);
                }
                setTyping(!typing);
              }}
              accessibilityState={{ expanded: typing }}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: theme.space.sm,
                minHeight: 44,
                paddingHorizontal: theme.space.lg,
              }}
            >
              <Text
                style={[
                  theme.text.eyebrow,
                  { color: theme.color.inkSecondary, flex: 1 },
                ]}
              >
                {t("logging.addFoodSheet.typeValues")}
              </Text>
              <View
                style={{ transform: [{ rotate: typing ? "180deg" : "0deg" }] }}
              >
                <Icon
                  name="chevronDown"
                  size={14}
                  weight="bold"
                  color={theme.color.inkSecondary}
                />
              </View>
            </Tap>

            {typing && (
              <View style={{ gap: theme.space.lg }}>
                {/* Settings-style rows: the label left, the value typed on the right. */}
                <View
                  style={{
                    backgroundColor: theme.color.card,
                    borderCurve: "continuous",
                    borderRadius: theme.radius.card,
                    paddingLeft: theme.space.lg,
                  }}
                >
                  <Field
                    label={t("logging.addFoodSheet.fields.food")}
                    field="name"
                    initial={shown.name}
                    onEdit={edit}
                    placeholder={t(
                      "logging.addFoodSheet.fields.foodPlaceholder"
                    )}
                  />
                  <Field
                    label={t("logging.addFoodSheet.fields.quantity")}
                    field="quantity"
                    initial={shown.quantity}
                    onEdit={edit}
                    keyboard="decimal-pad"
                    suffix={unitName(unit, language)}
                  />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={{
                      borderBottomColor: theme.color.line,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                    }}
                    contentContainerStyle={{
                      paddingRight: theme.space.lg,
                      paddingVertical: theme.space.sm,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: theme.color.surface,
                        borderRadius: 9,
                        flexDirection: "row",
                        padding: 2,
                      }}
                    >
                      {PICKABLE_UNITS.map((option) => (
                        <Tap
                          key={option}
                          onPress={() => setUnit(option)}
                          accessibilityLabel={t(
                            "logging.addFoodSheet.unitLabel",
                            { unit: unitName(option, language) }
                          )}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: option === unit }}
                          hitSlop={{ bottom: 6, top: 6 }}
                          style={{
                            backgroundColor:
                              option === unit
                                ? theme.color.card
                                : "transparent",
                            borderRadius: 7,
                            justifyContent: "center",
                            minHeight: 32,
                            paddingHorizontal: 11,
                          }}
                        >
                          <Text
                            style={[
                              theme.text.meta,
                              { color: theme.color.ink },
                            ]}
                          >
                            {unitName(option, language)}
                          </Text>
                        </Tap>
                      ))}
                    </View>
                  </ScrollView>
                  <Field
                    label={t("logging.addFoodSheet.fields.calories")}
                    field="kcal"
                    initial={shown.kcal}
                    onEdit={edit}
                    keyboard="number-pad"
                    placeholder="0"
                    suffix="cal"
                  />

                  {/* Four to a row on the smallest phone: the gram sign says what the figures are. */}
                  <View
                    style={{
                      flexDirection: "row",
                      gap: theme.space.sm,
                      paddingRight: theme.space.lg,
                      paddingVertical: 10,
                    }}
                  >
                    <Field
                      label={t("logging.addFoodSheet.fields.protein")}
                      field="proteinG"
                      initial={shown.proteinG}
                      onEdit={edit}
                      keyboard="decimal-pad"
                      placeholder="g"
                      colour={theme.color.proteinText}
                    />
                    <Field
                      label={t("logging.addFoodSheet.fields.carbs")}
                      field="carbG"
                      initial={shown.carbG}
                      onEdit={edit}
                      keyboard="decimal-pad"
                      placeholder="g"
                      colour={theme.color.carbText}
                    />
                    <Field
                      label={t("logging.addFoodSheet.fields.fat")}
                      field="fatG"
                      initial={shown.fatG}
                      onEdit={edit}
                      keyboard="decimal-pad"
                      placeholder="g"
                      colour={theme.color.fatText}
                    />
                    <Field
                      label={t("logging.addFoodSheet.fields.fiber")}
                      field="fiberG"
                      initial={shown.fiberG}
                      onEdit={edit}
                      keyboard="decimal-pad"
                      placeholder="g"
                      colour={theme.color.fiberText}
                    />
                  </View>
                </View>

                <Button
                  label={t("logging.addFoodSheet.add")}
                  disabled={!ready}
                  onPress={addTyped}
                />
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Keeps its own letters: a key redraws this field, not the sheet. A `colour` makes it a macro cell in grams, figure over label. */
const Field = memo(
  ({
    label,
    field,
    initial,
    onEdit,
    placeholder,
    keyboard,
    suffix,
    colour,
  }: {
    label: string;
    field: keyof Form;
    initial: string;
    onEdit: (field: keyof Form, value: string) => void;
    placeholder?: string;
    keyboard?: "decimal-pad" | "number-pad";
    /** Read after the value, the unit it is in. */
    suffix?: string;
    colour?: string;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const [value, setValue] = useState(initial);
    const input = (
      <TextInput
        value={value}
        onChangeText={(text) => {
          setValue(text);
          onEdit(field, text);
        }}
        placeholder={placeholder}
        placeholderTextColor={theme.color.inkTertiary}
        keyboardType={keyboard}
        accessibilityLabel={
          colour === undefined
            ? label
            : t("logging.addFoodSheet.inGrams", { label })
        }
        style={
          colour === undefined
            ? {
                flex: 1,
                minHeight: 46,
                textAlign: "right",
                ...theme.font.body,
                fontSize: 17,
                color: theme.color.ink,
              }
            : {
                alignSelf: "stretch",
                minHeight: 36,
                textAlign: "center",
                ...theme.font.rounded,
                fontSize: 17,
                color: colour,
                backgroundColor: theme.color.surface,
                borderRadius: 9,
              }
        }
      />
    );

    if (colour !== undefined) {
      return (
        <View style={{ flex: 1, alignItems: "center", gap: 4 }}>
          {input}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {`${label} (g)`}
          </Text>
        </View>
      );
    }

    return (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingRight: theme.space.lg,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
        }}
      >
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {label}
        </Text>
        {input}
        {suffix !== undefined && (
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {suffix}
          </Text>
        )}
      </View>
    );
  }
);
