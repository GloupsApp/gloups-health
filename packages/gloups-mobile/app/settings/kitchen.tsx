import type { Allergy, Appliance } from "@gloups/contracts";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { Chip } from "@/components/Choice";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon } from "@/components/Icon";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { ALLERGIES, APPLIANCES, COOKING_LEVELS, DIETS } from "@/lib/kitchen";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/useTheme";

const NOVELTY = [
  { novelty: false, key: "classics" },
  { novelty: true, key: "new" },
] as const;

const ApplianceRow = memo(function ApplianceRow({
  appliance,
  on,
  first,
  onToggle,
}: {
  appliance: (typeof APPLIANCES)[number];
  on: boolean;
  first: boolean;
  onToggle: (key: Appliance) => void;
}) {
  const theme = useTheme();

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: theme.space.lg,
      }}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          backgroundColor: theme.color.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg
          width={19}
          height={19}
          viewBox="0 0 24 24"
          fill="none"
          stroke={theme.color.inkOnSurface}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Path d={appliance.path} />
        </Svg>
      </View>
      <Line first={first}>
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {appliance.label}
          </Text>
          {appliance.detail !== "" && (
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {appliance.detail}
            </Text>
          )}
        </View>
        <Switch
          value={on}
          onValueChange={() => onToggle(appliance.key)}
          accessibilityLabel={appliance.label}
          trackColor={{
            true: theme.color.primaryFill,
            false: theme.color.line,
          }}
        />
      </Line>
    </View>
  );
});

/** Keeps its own letters and saves once the field is left, not on every key. */
const Dislikes = memo(function Dislikes({
  saved,
  onSave,
}: {
  saved: string;
  onSave: (text: string) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [text, setText] = useState(saved);

  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setText(saved);
  }

  return (
    <TextInput
      value={text}
      onChangeText={setText}
      onEndEditing={() => {
        if (text.trim() !== saved) onSave(text.trim());
      }}
      maxLength={200}
      accessibilityLabel={t("account.kitchen.dislikes")}
      placeholder={t("account.kitchen.dislikesPlaceholder")}
      placeholderTextColor={theme.color.inkTertiary}
      style={[
        theme.text.body,
        {
          minHeight: 48,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.sm,
          borderRadius: theme.radius.card,
          backgroundColor: theme.color.card,
          color: theme.color.ink,
        },
      ]}
    />
  );
});

/** The content of a grouped row past its leading inset, where the hairline above starts. */
function Line({ first, children }: { first: boolean; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View
      style={{
        flex: 1,
        minHeight: 52,
        marginLeft: theme.space.md,
        paddingVertical: theme.space.sm,
        paddingRight: theme.space.lg,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.space.md,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: theme.color.line,
      }}
    >
      {children}
    </View>
  );
}

/** An iOS settings section: the header, the content, and what it means underneath. */
function Section({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>{title}</Eyebrow>
      {children}
      {footer !== undefined && (
        <Text
          style={[
            theme.text.caption,
            {
              paddingHorizontal: theme.space.lg,
              color: theme.color.inkSecondary,
            },
          ]}
        >
          {footer}
        </Text>
      )}
    </View>
  );
}

/**
 * Everything a recipe has to respect, in one place: who eats, what they do not
 * eat, and what the kitchen cooks with. Each choice saves as it is made.
 */
export default function KitchenScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const kitchen = useMeStore((state) => state.kitchen);
  const saveKitchen = useMeStore((state) => state.saveKitchen);

  useEffect(() => {
    void useMeStore.getState().load();
  }, []);

  const toggleAppliance = useCallback(
    (key: Appliance) => {
      const current = useMeStore.getState().kitchen.equipment;
      void saveKitchen({
        equipment: current.includes(key)
          ? current.filter((one) => one !== key)
          : [...current, key],
      });
    },
    [saveKitchen]
  );
  const toggleAllergy = (key: Allergy) => {
    const current = kitchen.allergies;
    void saveKitchen({
      allergies: current.includes(key)
        ? current.filter((one) => one !== key)
        : [...current, key],
    });
  };
  const saveDislikes = useCallback(
    (dislikes: string) => void saveKitchen({ dislikes }),
    [saveKitchen]
  );

  const group = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;
  const checkRow = (
    key: string,
    label: string,
    detail: string,
    on: boolean,
    first: boolean,
    onPress: () => void
  ) => (
    <Tap
      key={key}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on, checked: on }}
      style={{ flexDirection: "row", paddingLeft: theme.space.xs }}
    >
      <Line first={first}>
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {label}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {detail}
          </Text>
        </View>
        <View style={{ width: 20, alignItems: "flex-end" }}>
          {on && (
            <Icon
              name="check"
              size={17}
              weight="bold"
              color={theme.color.accent}
            />
          )}
        </View>
      </Line>
    </Tap>
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: theme.color.background }}
    >
      <SheetHeader done onClose={() => router.back()} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: theme.space.xs,
          paddingHorizontal: theme.space.screen,
          paddingBottom: insets.bottom + 24,
          gap: theme.space.xl,
        }}
      >
        <View
          style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}
        >
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {t("account.kitchen.title")}
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {t("account.kitchen.intro")}
          </Text>
        </View>

        <Section
          title={t("account.kitchen.table.title")}
          footer={t("account.kitchen.table.footer")}
        >
          <View
            style={[
              group,
              {
                minHeight: 52,
                flexDirection: "row",
                alignItems: "center",
                paddingLeft: theme.space.lg,
                paddingRight: theme.space.sm,
              },
            ]}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
            >
              {kitchen.household > 1
                ? t("account.kitchen.householdOther", {
                    count: kitchen.household,
                  })
                : t("account.kitchen.householdOne", {
                    count: kitchen.household,
                  })}
            </Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                backgroundColor: theme.color.surface,
                borderRadius: theme.radius.pill,
              }}
            >
              {([-1, 1] as const).map((delta) => (
                <Tap
                  key={delta}
                  disabled={
                    kitchen.household + delta < 1 ||
                    kitchen.household + delta > 8
                  }
                  onPress={() =>
                    void saveKitchen({ household: kitchen.household + delta })
                  }
                  accessibilityLabel={
                    delta < 0
                      ? t("account.kitchen.fewer")
                      : t("account.kitchen.more")
                  }
                  hitSlop={4}
                  style={{
                    width: 48,
                    height: 36,
                    alignItems: "center",
                    justifyContent: "center",
                    borderLeftWidth: delta > 0 ? StyleSheet.hairlineWidth : 0,
                    borderLeftColor: theme.color.line,
                  }}
                >
                  <Icon
                    name={delta < 0 ? "minus" : "plus"}
                    size={17}
                    weight="bold"
                  />
                </Tap>
              ))}
            </View>
          </View>
        </Section>

        <Section
          title={t("account.kitchen.time.title")}
          footer={t("account.kitchen.time.footer")}
        >
          <View accessibilityRole="radiogroup" style={group}>
            {COOKING_LEVELS.map((level, index) =>
              checkRow(
                level.key,
                level.label,
                level.detail,
                kitchen.cookingLevel === level.key,
                index === 0,
                () => void saveKitchen({ cookingLevel: level.key })
              )
            )}
          </View>
        </Section>

        <Section title={t("account.kitchen.dishes")}>
          <View accessibilityRole="radiogroup" style={group}>
            {NOVELTY.map((option, index) =>
              checkRow(
                option.key,
                t(`account.kitchen.novelty.${option.key}.label`),
                t(`account.kitchen.novelty.${option.key}.detail`),
                kitchen.novelty === option.novelty,
                index === 0,
                () => void saveKitchen({ novelty: option.novelty })
              )
            )}
          </View>
        </Section>

        <Section title={t("account.kitchen.diet")}>
          <View
            accessibilityRole="radiogroup"
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: theme.space.sm,
            }}
          >
            {DIETS.map((diet) => (
              <Chip
                key={diet.key}
                label={diet.label}
                on={kitchen.diet === diet.key}
                onPress={() => void saveKitchen({ diet: diet.key })}
              />
            ))}
          </View>
        </Section>

        <Section
          title={t("account.kitchen.allergies.title")}
          footer={t("account.kitchen.allergies.footer")}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: theme.space.sm,
            }}
          >
            {ALLERGIES.map((allergy) => (
              <Chip
                key={allergy.key}
                multiple
                label={allergy.label}
                on={kitchen.allergies.includes(allergy.key)}
                onPress={() => toggleAllergy(allergy.key)}
              />
            ))}
          </View>
        </Section>

        <Section title={t("account.kitchen.dislikes")}>
          <Dislikes saved={kitchen.dislikes} onSave={saveDislikes} />
        </Section>

        {kitchen.pantry.length > 0 && (
          <Section
            title={t("account.kitchen.pantry.title")}
            footer={t("account.kitchen.pantry.footer")}
          >
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: theme.space.sm,
              }}
            >
              {kitchen.pantry.map((entry) => (
                <Chip
                  key={entry}
                  multiple
                  label={entry}
                  on
                  onPress={() =>
                    void saveKitchen({
                      pantry: kitchen.pantry.filter((one) => one !== entry),
                    })
                  }
                />
              ))}
            </View>
          </Section>
        )}

        <Section
          title={t("account.kitchen.appliances.title")}
          footer={t("account.kitchen.appliances.footer")}
        >
          <View style={group}>
            {APPLIANCES.map((appliance, index) => (
              <ApplianceRow
                key={appliance.key}
                appliance={appliance}
                first={index === 0}
                on={kitchen.equipment.includes(appliance.key)}
                onToggle={toggleAppliance}
              />
            ))}
          </View>
        </Section>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
