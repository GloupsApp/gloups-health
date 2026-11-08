import { memo, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme/useTheme';
import { remindersBlocked, setReminders, syncReminders } from '@/notify/reminders';
import { todayKey, useDayStore } from '@/store/day';
import { useShoppingStore } from '@/store/shopping';

const OFFERED_KEY = 'gloups.reminders.offered';
/** The reminders' own setting: anyone who already chose in Réglages is not asked here. */
const SETTING_KEY = 'gloups.reminders';

/**
 * Reminders offered once, after the first meal, in the person's words before
 * the system's: a refused system prompt cannot be asked again.
 */
export const RemindersOffer = memo(function RemindersOffer() {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getMany([OFFERED_KEY, SETTING_KEY])
      .then((stored) => {
        if (alive && stored[OFFERED_KEY] == null && stored[SETTING_KEY] == null) setOpen(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!open) return null;

  const decide = async (yes: boolean) => {
    setOpen(false);
    await AsyncStorage.setItem(OFFERED_KEY, yes ? 'yes' : 'later').catch(() => undefined);
    if (!yes) return;
    if (await remindersBlocked()) {
      void Linking.openSettings();
      return;
    }
    if (!(await setReminders(true))) return;
    const { summary } = useDayStore.getState();
    if (summary !== null) void syncReminders(summary, useShoppingStore.getState().items, todayKey());
  };

  return (
    <View
      style={{
        marginTop: theme.space.lg,
        marginHorizontal: theme.space.screen,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        padding: theme.space.lg,
        gap: theme.space.xs,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
        <Icon name="bell" size={17} color={theme.color.accentText} />
        <Text style={[theme.text.label, { flex: 1, color: theme.color.ink }]}>
          Deux rappels, seulement s&apos;ils servent&#8239;?
        </Text>
      </View>
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        17&nbsp;h&nbsp;40&nbsp;: courses du dîner. 20&nbsp;h&nbsp;30&nbsp;: si rien n&apos;est noté.
      </Text>
      <View style={{ flexDirection: 'row', gap: theme.space.sm, marginTop: theme.space.sm }}>
        <Button label="Oui" size="compact" onPress={() => void decide(true)} style={{ flex: 1, minHeight: 40 }} />
        <Button label="Plus tard" size="compact" variant="secondary" onPress={() => void decide(false)} style={{ flex: 1, minHeight: 40 }} />
      </View>
    </View>
  );
});
