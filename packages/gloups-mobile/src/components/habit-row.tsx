import { router } from "expo-router";
import { memo, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatCalories } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useHabitsStore } from "@/store/habits";
import type { Habit } from "@/store/habits";
import { useTheme } from "@/theme/use-theme";

/**
 * Logs a habit again in one tap, then leaves the screen and says so. `failed`
 * is set while the last try did not land.
 */
export const useLogHabit = () => {
  const [failed, setFailed] = useState(false);

  const again = useCallback(async (id: string) => {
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
  }, []);

  return { again, failed };
};

const HabitRowView = ({
  habit,
  divider,
  busy,
  mine,
  onLog,
}: {
  habit: Habit;
  divider: boolean;
  /** Some habit is on its way: one at a time. */
  busy: boolean;
  mine: boolean;
  onLog: (id: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      disabled={busy}
      dim={!mine}
      onPress={() => onLog(habit.id)}
      accessibilityLabel={t("logging.log.again", { title: habit.title })}
      accessibilityState={{ busy: mine, disabled: busy }}
      style={{
        alignItems: "center",
        borderTopColor: theme.color.line,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        flexDirection: "row",
        gap: 10,
        minHeight: 52,
        paddingRight: theme.space.lg,
        paddingVertical: 10,
      }}
    >
      <Icon
        name={habit.favorite ? "star" : "clock"}
        size={16}
        weight="light"
        color={habit.favorite ? theme.color.accent : theme.color.inkSecondary}
        fill={habit.favorite ? theme.color.accent : "none"}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[theme.text.body, { color: theme.color.ink }]}>
          {habit.title}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {habit.detail}
        </Text>
      </View>
      {mine ? (
        <ActivityIndicator color={theme.color.accentText} />
      ) : (
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {formatCalories(habit.totalKcal)}
        </Text>
      )}
    </Tap>
  );
};

/** A meal already agreed, logged again in one tap: no model needed. */
export const HabitRow = memo(HabitRowView);
