import { router } from "expo-router";
import { memo, useState } from "react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatCalories } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useHabitsStore } from "@/store/habits";
import { useTheme } from "@/theme/use-theme";

/**
 * The sentence, kept here so typing redraws this drawer and not the camera.
 * The letters also live in `draft`, so closing the drawer loses none of them.
 */
const WritingComponent = ({
  draft,
  date,
  onDraft,
  onCancel,
}: {
  draft: RefObject<string>;
  date?: string;
  onDraft: (value: string) => void;
  onCancel: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [text, setText] = useState(draft.current);
  const written = text.trim();

  /**
   * The sentence leaves from this screen. The result sheet is the same one a
   * photo lands on, which is why the text travels with it: the sheet says
   * what it is chewing on.
   */
  const describe = () => {
    if (written.length < 2) {
      return;
    }

    Keyboard.dismiss();
    router.back();
    router.push({
      params: date === undefined ? { q: written } : { date, q: written },
      pathname: "/log",
    });
  };

  return (
    <>
      <View
        style={{ alignItems: "center", flexDirection: "row", minHeight: 44 }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.bodyStrong,
            {
              color: theme.color.ink,
              left: 0,
              position: "absolute",
              right: 0,
              textAlign: "center",
            },
          ]}
        >
          {t("logging.log.title")}
        </Text>
        <Tap
          onPress={onCancel}
          accessibilityLabel={t("logging.camera.backToPhoto")}
          hitSlop={8}
          style={{ justifyContent: "center", minHeight: 44 }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("common.cancel")}
          </Text>
        </Tap>
      </View>
      <TextInput
        value={text}
        onChangeText={(value) => {
          onDraft(value);
          setText(value);
        }}
        autoFocus
        multiline
        returnKeyType="send"
        placeholder={t("logging.log.placeholder")}
        placeholderTextColor={theme.color.inkSecondary}
        accessibilityLabel={t("logging.log.inputLabel")}
        style={{
          backgroundColor: theme.color.surface,
          borderCurve: "continuous",
          borderRadius: 18,
          minHeight: 72,
          paddingBottom: 12,
          paddingHorizontal: 14,
          paddingTop: 12,
          ...theme.text.body,
          color: theme.color.ink,
          textAlignVertical: "top",
        }}
      />
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <Tap
          onPress={() => {
            router.back();
            router.push({
              params: {
                ...(written.length > 0 && { q: written }),
                ...(date !== undefined && { date }),
              },
              pathname: "/manual",
            });
          }}
          style={{
            alignItems: "center",
            flex: 1,
            flexDirection: "row",
            gap: 6,
            minHeight: 44,
          }}
        >
          <Icon name="pencil" size={15} color={theme.color.accentText} />
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {t("logging.log.manualShort")}
          </Text>
        </Tap>
        <Button
          label={t("logging.photoConfirmation.analyse")}
          disabled={written.length < 2}
          onPress={describe}
          accessibilityLabel={t("logging.camera.analyseMeal")}
        />
      </View>
    </>
  );
};

export const Writing = memo(WritingComponent);

/** One tap, no model: the cheapest way in must not be the deepest. */
const HabitListComponent = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const habits = useHabitsStore((state) => state.habits);
  const logging = useHabitsStore((state) => state.logging);
  const [failed, setFailed] = useState(false);

  const again = async (id: string) => {
    // Two taps in one frame both arrive before the rows grey out.
    if (useHabitsStore.getState().logging !== null) {
      return;
    }

    setFailed(false);
    const result = await useHabitsStore.getState().log(id);

    if (result.status === "error") {
      setFailed(true);

      return;
    }

    router.back();
    announceLogged(result);
  };

  if (habits.length === 0) {
    return (
      <Text
        style={[
          theme.text.caption,
          {
            color: theme.color.inkSecondary,
            paddingRight: theme.space.lg,
            paddingVertical: theme.space.md,
          },
        ]}
      >
        {t("logging.camera.noHabits")}
      </Text>
    );
  }

  return (
    <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
      {failed && (
        <Text
          accessibilityRole="alert"
          style={[
            theme.text.caption,
            {
              color: theme.color.danger,
              paddingRight: theme.space.lg,
              paddingTop: 10,
            },
          ]}
        >
          {t("logging.log.habitFailed")}
        </Text>
      )}
      {habits.map((habit, index) => (
        <Tap
          key={habit.id}
          disabled={logging !== null}
          dim={logging !== habit.id}
          onPress={() => {
            void again(habit.id);
          }}
          accessibilityLabel={t("logging.log.again", { title: habit.title })}
          accessibilityState={{
            busy: logging === habit.id,
            disabled: logging !== null,
          }}
          style={{
            alignItems: "center",
            borderTopColor: theme.color.line,
            borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
            flexDirection: "row",
            gap: 10,
            minHeight: 56,
            paddingRight: theme.space.md,
            paddingVertical: 9,
          }}
        >
          {habit.favorite && (
            <Icon
              name="star"
              size={13}
              weight="light"
              color={theme.color.accent}
              fill={theme.color.accent}
            />
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              style={[
                theme.text.label,
                { color: theme.color.ink, fontWeight: "400" },
              ]}
            >
              {habit.title}
            </Text>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {habit.detail}
            </Text>
          </View>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {formatCalories(habit.totalKcal)}
          </Text>
          <View
            style={{
              alignItems: "center",
              backgroundColor: theme.color.surface,
              borderRadius: 15,
              height: 30,
              justifyContent: "center",
              width: 30,
            }}
          >
            {logging === habit.id ? (
              <ActivityIndicator size="small" color={theme.color.accentText} />
            ) : (
              <Icon
                name="plus"
                size={14}
                weight="bold"
                color={theme.color.accentText}
              />
            )}
          </View>
        </Tap>
      ))}
    </ScrollView>
  );
};

export const HabitList = memo(HabitListComponent);
