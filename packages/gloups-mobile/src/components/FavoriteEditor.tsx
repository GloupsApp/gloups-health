import {
  formatQuantity,
  type Favorite,
  type FavoriteLine,
} from "@gloups/contracts";
import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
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

import { Tap } from "@/components/Tap";
import { useLanguageStore } from "@/i18n";
import { formatCalories, formatKcal } from "@/lib/format";
import { useTheme } from "@/theme/useTheme";

import { Button } from "./Button";
import { QuantityEditor } from "./QuantityEditor";
import { SheetHeader } from "./SheetHeader";

/** Keeps its own letters: typing the name redraws this field, not every line below. */
const TitleField = memo(function TitleField({
  initial,
  onChange,
}: {
  initial: string;
  onChange: (title: string) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial);
  return (
    <TextInput
      value={title}
      onChangeText={(value) => {
        setTitle(value);
        onChange(value);
      }}
      placeholder={t("logging.favoriteEditor.name")}
      placeholderTextColor={theme.color.inkTertiary}
      accessibilityLabel={t("logging.favoriteEditor.name")}
      style={{
        minHeight: 52,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        borderCurve: "continuous",
        paddingHorizontal: theme.space.lg,
        ...theme.font.bodyHeavy,
        fontSize: 17,
        color: theme.color.ink,
      }}
    />
  );
});

/**
 * A favourite is a snapshot, and a snapshot can be retouched: a better name,
 * a line that was never part of it, a portion that has settled since. Each
 * line scales by the rule of three, like a meal's, so no model is involved.
 */
export function FavoriteEditor({
  favorite,
  onSave,
  onClose,
}: {
  favorite: Favorite;
  onSave: (patch: { title: string; items: FavoriteLine[] }) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useLanguageStore((state) => state.language);
  const insets = useSafeAreaInsets();
  const title = useRef(favorite.title);
  const [named, setNamed] = useState(favorite.title.trim().length > 0);
  const [items, setItems] = useState(favorite.items);

  const resize = (at: number, quantity: number, unit?: string) => {
    const line = items[at];
    // A different unit says the same portion in other words; the same unit
    // means more or less of it, and everything scales.
    const factor =
      unit !== undefined && unit !== line.unit ? 1 : quantity / line.quantity;
    const round = (value: number) => Math.round(value * 10) / 10;
    setItems(
      items.map((one, index) =>
        index !== at
          ? one
          : {
              ...one,
              quantity,
              unit: unit ?? one.unit,
              grams: one.grams === null ? null : round(one.grams * factor),
              kcal: Math.round(one.kcal * factor),
              proteinG: round(one.proteinG * factor),
              carbG: round(one.carbG * factor),
              fatG: round(one.fatG * factor),
              fiberG: round(one.fiberG * factor),
              alcoholG: round(one.alcoholG * factor),
            }
      )
    );
  };

  const total = items.reduce((sum, item) => sum + item.kcal, 0);

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, backgroundColor: theme.color.background }}
      >
        <SheetHeader
          onClose={onClose}
          title={t("logging.favoriteEditor.title")}
        />

        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.sm,
            paddingBottom: 24,
            gap: theme.space.md,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <TitleField
            initial={favorite.title}
            onChange={(value) => {
              title.current = value;
              setNamed(value.trim().length > 0);
            }}
          />

          {items.map((item, at) => (
            <View
              key={`${item.name}-${at}`}
              style={{
                backgroundColor: theme.color.card,
                borderRadius: theme.radius.card,
                borderCurve: "continuous",
                padding: theme.space.lg,
                gap: theme.space.md,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingBottom: theme.space.md,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.color.line,
                }}
              >
                <Text
                  style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
                >
                  {item.name}
                </Text>
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {formatQuantity(item.quantity, item.unit, language)}
                </Text>
                <Text
                  style={[theme.text.bodyStrong, { color: theme.color.ink }]}
                >
                  {formatCalories(item.kcal)}
                </Text>
              </View>
              <QuantityEditor
                quantity={item.quantity}
                unit={item.unit}
                grams={item.grams}
                onChange={(quantity, unit) => resize(at, quantity, unit)}
              />
              {items.length > 1 && (
                <Tap
                  onPress={() =>
                    setItems(items.filter((_, index) => index !== at))
                  }
                  accessibilityLabel={t(
                    "logging.favoriteEditor.removeLineLabel",
                    { name: item.name }
                  )}
                  style={{
                    alignSelf: "flex-start",
                    minHeight: 44,
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={[theme.text.meta, { color: theme.color.danger }]}
                  >
                    {t("logging.favoriteEditor.removeLine")}
                  </Text>
                </Tap>
              )}
            </View>
          ))}
        </ScrollView>

        <View
          style={{
            paddingHorizontal: theme.space.screen,
            paddingBottom: insets.bottom + theme.space.lg,
            gap: theme.space.sm,
          }}
        >
          <Text
            style={[
              theme.text.caption,
              { textAlign: "center", color: theme.color.inkSecondary },
            ]}
          >
            {t("logging.favoriteEditor.total", { kcal: formatKcal(total) })}
          </Text>
          <Button
            label={t("common.save")}
            disabled={!named || items.length === 0}
            onPress={() => onSave({ title: title.current.trim(), items })}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
