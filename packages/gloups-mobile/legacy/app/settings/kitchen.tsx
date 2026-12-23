import type { Allergy, Appliance } from "@gloups/contracts";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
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

import { Chip } from "@/components/choice";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { ALLERGIES, APPLIANCES, COOKING_LEVELS, DIETS } from "@/lib/kitchen";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

const NOVELTY = [
  { key: "classics", novelty: false },
  { key: "new", novelty: true },
] as const;

/** Keeps its own letters and saves once the field is left, not on every key. */
const DislikesComponent = ({
  saved,
  onSave,
}: {
  saved: string;
  onSave: (text: string) => void;
}) => {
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
        if (text.trim() !== saved) {
          onSave(text.trim());
        }
      }}
      maxLength={200}
      accessibilityLabel={t("account.kitchen.dislikes")}
      placeholder={t("account.kitchen.dislikesPlaceholder")}
      placeholderTextColor={theme.color.inkTertiary}
      style={[
        theme.text.body,
        {
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          color: theme.color.ink,
          minHeight: 48,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.sm,
        },
      ]}
    />
  );
};

const Dislikes = memo(DislikesComponent);

/** The content of a grouped row past its leading inset, where the hairline above starts. */
const Line = ({ first, children }: { first: boolean; children: ReactNode }) => {
  const theme = useTheme();

  return (
    <View
      style={{
        alignItems: "center",
        borderTopColor: theme.color.line,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        flex: 1,
        flexDirection: "row",
        gap: theme.space.md,
        marginLeft: theme.space.md,
        minHeight: 52,
        paddingRight: theme.space.lg,
        paddingVertical: theme.space.sm,
      }}
    >
      {children}
    </View>
  );
};

const ApplianceRowComponent = ({
  appliance,
  on,
  first,
  onToggle,
}: {
  appliance: (typeof APPLIANCES)[number];
  on: boolean;
  first: boolean;
  onToggle: (key: Appliance) => void;
}) => {
  const theme = useTheme();

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        paddingLeft: theme.space.lg,
      }}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.surface,
          borderRadius: 8,
          height: 30,
          justifyContent: "center",
          width: 30,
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
            false: theme.color.line,
            true: theme.color.primaryFill,
          }}
        />
      </Line>
    </View>
  );
};

const ApplianceRow = memo(ApplianceRowComponent);

/** An iOS settings section: the header, the content, and what it means underneath. */
const Section = ({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: ReactNode;
}) => {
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
              color: theme.color.inkSecondary,
              paddingHorizontal: theme.space.lg,
            },
          ]}
        >
          {footer}
        </Text>
      )}
    </View>
  );
};

/**
 * Everything a recipe has to respect, in one place: who eats, what they do not
 * eat, and what the kitchen cooks with. Each choice saves as it is made.
 */
const KitchenScreen = () => {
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
    (dislikes: string) => {
      void saveKitchen({ dislikes });
    },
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
      accessibilityState={{ checked: on, selected: on }}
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
        <View style={{ alignItems: "flex-end", width: 20 }}>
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
      style={{ backgroundColor: theme.color.background, flex: 1 }}
    >
      <SheetHeader done onClose={() => router.back()} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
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
                alignItems: "center",
                flexDirection: "row",
                minHeight: 52,
                paddingLeft: theme.space.lg,
                paddingRight: theme.space.sm,
              },
            ]}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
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
                alignItems: "center",
                backgroundColor: theme.color.surface,
                borderRadius: theme.radius.pill,
                flexDirection: "row",
              }}
            >
              {([-1, 1] as const).map((delta) => (
                <Tap
                  key={delta}
                  disabled={
                    kitchen.household + delta < 1 ||
                    kitchen.household + delta > 8
                  }
                  onPress={() => {
                    void saveKitchen({ household: kitchen.household + delta });
                  }}
                  accessibilityLabel={
                    delta < 0
                      ? t("account.kitchen.fewer")
                      : t("account.kitchen.more")
                  }
                  hitSlop={4}
                  style={{
                    alignItems: "center",
                    borderLeftColor: theme.color.line,
                    borderLeftWidth: delta > 0 ? StyleSheet.hairlineWidth : 0,
                    height: 36,
                    justifyContent: "center",
                    width: 48,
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
                () => {
                  void saveKitchen({ cookingLevel: level.key });
                }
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
                () => {
                  void saveKitchen({ novelty: option.novelty });
                }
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
                onPress={() => {
                  void saveKitchen({ diet: diet.key });
                }}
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
                  onPress={() => {
                    void saveKitchen({
                      pantry: kitchen.pantry.filter((one) => one !== entry),
                    });
                  }}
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
};

export default KitchenScreen;
