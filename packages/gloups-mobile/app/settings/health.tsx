import { Tap } from '@/components/Tap';
import { Eyebrow } from '@/components/Eyebrow';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/theme/useTheme';
import { getHealthBridge } from '@/health/bridge';
import { connectHealth, healthConnected, pullFromHealth, type SyncOutcome } from '@/health/sync';
import {
  DEFAULT_PREFERENCES,
  readPreferences,
  writePreferences,
  type HealthPreferences,
} from '@/health/preferences';
import { apiFetch } from '@/api/client';
import { useDayStore, todayKey } from '@/store/day';

const STORE_NAME = Platform.OS === 'android' ? 'Health Connect' : 'Apple Santé';

const READ_ROWS = [
  { key: 'activity', label: 'Calories dépensées', path: 'M13 3 5 14h6l-1 7 8-11h-6z' },
  { key: 'weight', label: 'Poids', path: 'M5 19h14M6.5 19V9.5h11V19M9.5 13h5' },
  { key: 'steps', label: 'Pas et séances', path: 'M8 20c-1.5-2 0-4 0-6a3 3 0 1 1 6 0c0 2 1.5 4 0 6z' },
] as const satisfies readonly { key: keyof HealthPreferences; label: string; path: string }[];

export default function HealthSettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [outcome, setOutcome] = useState<SyncOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [preferences, setPreferences] = useState<HealthPreferences>(DEFAULT_PREFERENCES);
  const [available, setAvailable] = useState(false);

  const toggle = async (key: keyof HealthPreferences) => {
    const next = { ...preferences, [key]: !preferences[key] };
    setPreferences(next);
    await writePreferences(next);
  };

  /** Reads Health; `ask` raises the permission sheet first, which only a tap may do. */
  const runSync = async (ask: boolean) => {
    setBusy(true);
    try {
      const bridge = getHealthBridge();
      const stored = await readPreferences();
      setPreferences(stored);
      const present = bridge !== null && (await bridge.isAvailable());
      setAvailable(present);
      if (!present) {
        setOutcome({ status: 'unavailable', daysWritten: 0, weightsWritten: 0 });
        return;
      }
      if (ask ? !(await connectHealth(bridge)) : !(await healthConnected())) {
        setOutcome(ask ? { status: 'denied', daysWritten: 0, weightsWritten: 0 } : null);
        return;
      }

      const result = await pullFromHealth(
        bridge,
        {
          sync: (payload) =>
            apiFetch('/health/sync', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(payload),
            }),
        },
        new Date(),
        stored,
      );
      setOutcome(result);
      if (result.status === 'synced') await useDayStore.getState().load(todayKey());
    } catch {
      setOutcome({ status: 'failed', daysWritten: 0, weightsWritten: 0 });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void runSync(false);
    // Only on entry: the button below is how you ask for another pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connected = outcome?.status === 'synced';
  // Connected once, a failed read is retried as a sync, without the sheet.
  const linked = connected || outcome?.status === 'failed';
  // The switches are about what leaves the phone, so they stay usable as soon
  // as a health store exists, even before the first sync succeeds.
  const switchable = available;

  const group = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader done onClose={() => router.back()} />

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.xs, paddingBottom: insets.bottom + 24, gap: theme.space.xl }}>
        <View style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            Santé compte pour toi
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            Bouger plus que d&apos;habitude fait monter ton objectif du jour.
          </Text>
        </View>

        <View style={group}>
          <View style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: 10 }}>
            <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="heart" size={18} fill={theme.color.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>{STORE_NAME}</Text>
              <Text accessibilityLiveRegion="polite" style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                {busy ? 'Lecture en cours...' : describe(outcome)}
              </Text>
            </View>
            {connected && <Icon name="check" size={18} weight="bold" color={theme.color.positiveText} />}
          </View>
          <View style={{ paddingLeft: theme.space.lg }}>
            <Tap
              onPress={() => void runSync(!linked)}
              disabled={busy || (!available && outcome !== null)}
              dim={!busy}
              accessibilityLabel={linked ? 'Synchroniser maintenant' : 'Connecter'}
              accessibilityState={{ disabled: busy || (!available && outcome !== null), busy }}
              style={{
                minHeight: 48,
                paddingRight: theme.space.lg,
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.space.sm,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: theme.color.line,
              }}
            >
              <Text style={[theme.text.body, { flex: 1, color: theme.color.accentText }]}>
                {linked ? 'Synchroniser maintenant' : 'Connecter'}
              </Text>
              {busy && <ActivityIndicator color={theme.color.accent} />}
            </Tap>
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>Gloups lit</Eyebrow>
          <View style={group}>
            {READ_ROWS.map((row, index) => (
              <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: theme.space.lg }}>
                <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' }}>
                  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={theme.color.onPrimary} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <Path d={row.path} />
                  </Svg>
                </View>
                {/* Indented like a system list, so the rule starts under the label. */}
                <View
                  style={{
                    flex: 1,
                    minHeight: 52,
                    marginLeft: theme.space.md,
                    paddingRight: theme.space.lg,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: theme.space.md,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: theme.color.line,
                  }}
                >
                  <Text style={[theme.text.body, { flex: 1, color: switchable ? theme.color.ink : theme.color.inkTertiary }]}>
                    {row.label}
                  </Text>
                  <Switch
                    value={switchable && preferences[row.key]}
                    disabled={!switchable}
                    onValueChange={() => void toggle(row.key)}
                    accessibilityLabel={row.label}
                    trackColor={{ true: theme.color.primaryFill, false: theme.color.line }}
                  />
                </View>
              </View>
            ))}
          </View>
          <Text style={[theme.text.caption, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
            {`Garmin, Fitbit, Withings, Oura et Polar écrivent déjà dans ${STORE_NAME}. Rien de plus à connecter.`}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function describe(outcome: SyncOutcome | null): string {
  if (outcome === null) return 'Pas encore connecté';

  switch (outcome.status) {
    case 'synced':
      return outcome.daysWritten === 0
        ? 'À jour, rien de nouveau'
        : `${outcome.daysWritten} ${outcome.daysWritten === 1 ? 'journée reprise' : 'journées reprises'}`;
    case 'denied':
      return `Accès refusé, à rouvrir dans ${STORE_NAME}`;
    case 'unavailable':
      return `${STORE_NAME} n'est pas disponible sur cet appareil`;
    default:
      return 'La dernière lecture a échoué';
  }
}
