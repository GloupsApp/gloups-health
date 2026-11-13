import AsyncStorage from "@react-native-async-storage/async-storage";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Text, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import {
  remindersBlocked,
  setReminders,
  syncReminders,
} from "@/notify/reminders";
import { todayKey, useDayStore } from "@/store/day";
import { useShoppingStore } from "@/store/shopping";
import { useTheme } from "@/theme/use-theme";

const OFFERED_KEY = "gloups.reminders.offered";

/** The reminders' own setting: anyone who already chose in Réglages is not asked here. */
const SETTING_KEY = "gloups.reminders";

/**
 * Reminders offered once, after the first meal, in the person's words before
 * the system's: a refused system prompt cannot be asked again.
 */
const RemindersOfferCard = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      const stored = await AsyncStorage.getMany([OFFERED_KEY, SETTING_KEY]);

      if (
        alive &&
        (stored[OFFERED_KEY] ?? null) === null &&
        (stored[SETTING_KEY] ?? null) === null
      ) {
        setOpen(true);
      }
    };

    load().catch(() => null);

    return () => {
      alive = false;
    };
  }, []);

  if (!open) {
    return null;
  }

  const decide = async (yes: boolean) => {
    setOpen(false);
    await AsyncStorage.setItem(OFFERED_KEY, yes ? "yes" : "later").catch(
      () => null
    );

    if (!yes) {
      return;
    }

    if (await remindersBlocked()) {
      void Linking.openSettings().catch(() => null);

      return;
    }

    if (!(await setReminders(true))) {
      return;
    }

    const { summary } = useDayStore.getState();

    if (summary !== null) {
      void syncReminders(
        summary,
        useShoppingStore.getState().items,
        todayKey()
      );
    }
  };

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        gap: theme.space.xs,
        marginHorizontal: theme.space.screen,
        marginTop: theme.space.lg,
        padding: theme.space.lg,
      }}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <Icon name="bell" size={17} color={theme.color.accentText} />
        <Text style={[theme.text.label, { color: theme.color.ink, flex: 1 }]}>
          {t("planning.reminders.offer.title")}
        </Text>
      </View>
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {t("planning.reminders.offer.detail")}
      </Text>
      <View
        style={{
          flexDirection: "row",
          gap: theme.space.sm,
          marginTop: theme.space.sm,
        }}
      >
        <Button
          label={t("planning.reminders.offer.yes")}
          size="compact"
          onPress={async () => {
            await decide(true);
          }}
          style={{ flex: 1, minHeight: 40 }}
        />
        <Button
          label={t("common.later")}
          size="compact"
          variant="secondary"
          onPress={async () => {
            await decide(false);
          }}
          style={{ flex: 1, minHeight: 40 }}
        />
      </View>
    </View>
  );
};

export const RemindersOffer = memo(RemindersOfferCard);
