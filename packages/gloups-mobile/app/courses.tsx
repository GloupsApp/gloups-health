import { AISLES, aisleFor } from "@gloups/contracts";
import type { Aisle, ShoppingItem } from "@gloups/contracts";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextInputInstance } from "react-native";
import Animated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Glass } from "@/components/glass";
import { GloupMark } from "@/components/gloup-mark";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { useLanguageStore } from "@/i18n";
import { mergeLines } from "@/lib/shopping-merge";
import type { ShoppingLine } from "@/lib/shopping-merge";
import { todayKey } from "@/store/day";
import { useMeStore } from "@/store/me";
import { useShoppingStore } from "@/store/shopping";
import { useTheme } from "@/theme/use-theme";

const Row = memo(
  ({
    item,
    onCheck,
    onHold,
    first,
  }: {
    item: ShoppingLine;
    onCheck: (line: ShoppingLine) => void;
    onHold: (line: ShoppingLine) => void;
    first: boolean;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const detail = [
      item.usedFor === null
        ? null
        : t("planning.shopping.usedFor", { dishes: item.usedFor }),
      item.alternative === null
        ? null
        : t("planning.shopping.alternative", { alternative: item.alternative }),
    ]
      .filter((part) => part !== null)
      .join(" · ");

    return (
      <Tap
        onPress={() => onCheck(item)}
        onLongPress={() => onHold(item)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.checked }}
        accessibilityLabel={
          item.tonight && !item.checked
            ? t("planning.courses.row.tonightA11y", { name: item.name })
            : item.name
        }
        accessibilityHint={t("planning.courses.row.hint")}
        accessibilityActions={[
          { name: "longpress", label: t("planning.courses.row.action") },
        ]}
        onAccessibilityAction={() => onHold(item)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            borderWidth: item.checked ? 0 : 1.5,
            borderColor: theme.color.line,
            backgroundColor: item.checked
              ? theme.color.primaryFill
              : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {item.checked && (
            <Icon
              name="check"
              size={13}
              weight="bold"
              color={theme.color.onPrimary}
            />
          )}
        </View>

        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.sm,
            minHeight: 50,
            paddingVertical: theme.space.sm,
            paddingRight: theme.space.lg,
            borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={[
                theme.text.body,
                {
                  color: item.checked
                    ? theme.color.inkSecondary
                    : theme.color.ink,
                  textDecorationLine: item.checked ? "line-through" : "none",
                },
              ]}
            >
              {item.quantity === null
                ? item.name
                : `${item.name}, ${item.quantity}`}
            </Text>
            {!item.checked && detail !== "" && (
              <Text
                numberOfLines={2}
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {detail}
              </Text>
            )}
          </View>
          {item.tonight && !item.checked && (
            <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
              {t("planning.courses.row.tonight")}
            </Text>
          )}
        </View>
      </Tap>
    );
  }
);

/** Keeps its own letters, so typing redraws this bar and not the list. */
const AddField = memo(
  ({ onAdd, shop }: { onAdd: (name: string) => void; shop: boolean }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const input = useRef<TextInputInstance>(null);
    const [text, setText] = useState("");
    // A sheet starts below the top of the screen, which throws KeyboardAvoidingView's
    // arithmetic off; the bar rides the keyboard's own height instead, frame by frame.
    const keyboard = useAnimatedKeyboard();
    const lift = useAnimatedStyle(() => ({
      paddingBottom: Math.max(
        keyboard.height.value + theme.space.sm,
        insets.bottom,
        theme.space.md
      ),
    }));
    const submit = () => {
      if (text.trim().length === 0) {
        input.current?.focus();
        return;
      }
      onAdd(text.trim());
      setText("");
    };

    return (
      <Animated.View
        style={[
          {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.sm,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.sm,
            backgroundColor: theme.color.background,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          },
          lift,
        ]}
      >
        <View
          style={{
            flex: 1,
            minHeight: 44,
            borderRadius: theme.radius.pill,
            flexDirection: "row",
            alignItems: "center",
            paddingRight: theme.space.lg,
            backgroundColor: theme.color.card,
          }}
        >
          <Tap
            onPress={submit}
            accessibilityLabel={t("planning.courses.add.a11y")}
            style={{
              width: 44,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name="plus"
              size={18}
              weight="bold"
              color={theme.color.accentText}
            />
          </Tap>
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder={t("planning.courses.add.placeholder")}
            placeholderTextColor={theme.color.inkSecondary}
            returnKeyType="done"
            submitBehavior="submit"
            onSubmitEditing={submit}
            accessibilityLabel={t("planning.courses.add.fieldA11y")}
            // No line height: on iOS it pushes a single-line field's text off its centre.
            style={{
              ...theme.font.body,
              fontSize: 17,
              flex: 1,
              minHeight: 44,
              paddingVertical: 0,
              color: theme.color.ink,
            }}
          />
        </View>
        {shop && (
          <Button
            label={t("planning.courses.add.shop")}
            icon="barcode"
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/scanner", params: { mode: "shop" } })
            }
            accessibilityLabel={t("planning.courses.add.shopA11y")}
            accessibilityHint={t("planning.courses.add.shopHint")}
            style={{ minHeight: 44 }}
          />
        )}
      </Animated.View>
    );
  }
);

/**
 * The list, aisle by aisle in the order a shop is walked, what tonight needs
 * tagged. Nothing empties itself: clearing is the person's own gesture.
 */
export default function CoursesScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useLanguageStore((state) => state.language);
  const items = useShoppingStore((state) => state.items);

  useEffect(() => {
    void useShoppingStore.getState().load();
  }, []);

  const today = todayKey();

  // Aisle by aisle, in the order the shop is walked; ticked lines sink to the
  // bottom of their aisle rather than disappearing.
  const aisles = useMemo(() => {
    const groups = new Map<Aisle, ShoppingItem[]>();

    for (const item of items) {
      const aisle = aisleFor(item.name, language);
      const list = groups.get(aisle) ?? [];
      list.push(item);
      groups.set(aisle, list);
    }

    return AISLES.filter((aisle) => groups.has(aisle)).map((aisle) => {
      // The same thing bought for several dishes is one line, quantities added.
      const lines = mergeLines(groups.get(aisle) ?? [], today);

      return {
        aisle,
        items: [
          ...lines.filter((line) => !line.checked),
          ...lines.filter((line) => line.checked),
        ],
      };
    });
  }, [items, today, language]);

  const pantry = useMeStore((state) => state.kitchen.pantry);
  useEffect(() => {
    void useMeStore.getState().load();
  }, []);

  const onCheck = useCallback((line: ShoppingLine) => {
    const { check } = useShoppingStore.getState();

    for (const id of line.ids) {
      void check(id, !line.checked);
    }
  }, []);

  const onHold = useCallback(
    (line: ShoppingLine) => {
      const { remove } = useShoppingStore.getState();
      Alert.alert(line.name, undefined, [
        {
          // Kept at home for good: off the list now, and never put back on.
          text: t("planning.courses.hold.pantry"),
          onPress: () => {
            const { kitchen, saveKitchen } = useMeStore.getState();
            void saveKitchen({
              pantry: [...kitchen.pantry, line.name.toLowerCase()],
            });

            for (const id of line.ids) {
              void remove(id);
            }
          },
        },
        {
          onPress: () => line.ids.forEach((id) => void remove(id)),
          style: "destructive",
          text: t("planning.courses.hold.remove"),
        },
        { style: "cancel", text: t("common.cancel") },
      ]);
    },
    [t]
  );

  const onAdd = useCallback(
    (name: string) => void useShoppingStore.getState().add(name, null),
    []
  );

  const left = items.filter((item) => !item.checked).length;

  const share = () => {
    const text = aisles
      .map(({ aisle, items: lines }) => {
        const open = lines.filter((line) => !line.checked);

        return open.length === 0
          ? null
          : `${t(`planning.courses.aisles.${aisle}`)}\n${open.map((line) => `- ${line.name}${line.quantity === null ? "" : ` (${line.quantity})`}`).join("\n")}`;
      })
      .filter((block) => block !== null)
      .join("\n\n");

    const title = t("planning.courses.share.title");
    void Share.share({ message: `${title}\n\n${text}`, title });
  };

  const askClear = () => {
    Alert.alert(
      t("planning.courses.clear.title"),
      t("planning.courses.clear.message"),
      [
        { style: "cancel", text: t("common.cancel") },
        {
          onPress: () => void useShoppingStore.getState().clear(false),
          style: "destructive",
          text: t("planning.courses.clear.confirm"),
        },
      ]
    );
  };

  const pill = {
    alignItems: "center",
    borderRadius: theme.radius.pill,
    flexDirection: "row",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
  } as const;

  // Under the cards the notes line up with the rows; with no card, with the text above.
  const footnote = [
    theme.text.caption,
    {
      color: theme.color.inkSecondary,
      paddingHorizontal: items.length > 0 ? theme.space.lg : 0,
    },
  ];

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader
        onClose={() => router.back()}
        right={
          items.length > 0 && (
            <View style={{ flexDirection: "row", gap: theme.space.sm }}>
              {left > 0 && (
                <Tap
                  onPress={share}
                  accessibilityLabel={t("planning.courses.share.a11y")}
                >
                  <Glass interactive style={pill}>
                    <Icon name="share" size={16} color={theme.color.ink} />
                    <Text
                      maxFontSizeMultiplier={1.3}
                      style={[theme.text.label, { color: theme.color.ink }]}
                    >
                      {t("planning.courses.share.label")}
                    </Text>
                  </Glass>
                </Tap>
              )}
              <Tap
                onPress={askClear}
                accessibilityLabel={t("planning.courses.clear.a11y")}
              >
                <Glass interactive style={pill}>
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={[theme.text.label, { color: theme.color.ink }]}
                  >
                    {t("planning.courses.clear.label")}
                  </Text>
                </Glass>
              </Tap>
            </View>
          )
        }
      />

      <ScrollView
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: 32,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: theme.space.xxs }}>
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {t("planning.courses.title")}
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {items.length === 0
              ? t("planning.courses.nothing")
              : t(
                  left === 1
                    ? "planning.courses.leftOne"
                    : "planning.courses.leftOther",
                  { left, total: items.length }
                )}
          </Text>
        </View>

        {aisles.map(({ aisle, items: lines }) => (
          <View key={aisle} style={{ gap: 6 }}>
            <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
              {t(`planning.courses.aisles.${aisle}`)}
            </Eyebrow>
            <View
              style={{
                backgroundColor: theme.color.card,
                borderCurve: "continuous",
                borderRadius: theme.radius.card,
                overflow: "hidden",
              }}
            >
              {lines.map((item, index) => (
                <Row
                  key={item.key}
                  item={item}
                  first={index === 0}
                  onCheck={onCheck}
                  onHold={onHold}
                />
              ))}
            </View>
          </View>
        ))}

        {items.length === 0 && (
          <View
            style={{
              alignItems: "center",
              gap: theme.space.sm,
              paddingHorizontal: theme.space.xl,
            }}
          >
            <GloupMark size={64} enter />
            <Text
              style={[
                theme.text.body,
                { color: theme.color.inkSecondary, textAlign: "center" },
              ]}
            >
              {t("planning.courses.empty")}
            </Text>
          </View>
        )}

        <View style={{ gap: theme.space.sm }}>
          {items.length > 0 && (
            <Text style={footnote}>{t("planning.courses.holdTip")}</Text>
          )}
          {pantry.length > 0 && (
            <Tap
              onPress={() => router.push("/settings/kitchen")}
              accessibilityLabel={t("planning.courses.pantryA11y")}
              style={{ justifyContent: "center", minHeight: 44 }}
            >
              <Text style={footnote}>
                {t("planning.courses.pantry", { items: pantry.join(", ") })}
              </Text>
            </Tap>
          )}
        </View>
      </ScrollView>

      <AddField onAdd={onAdd} shop={items.length > 0} />
    </View>
  );
}
