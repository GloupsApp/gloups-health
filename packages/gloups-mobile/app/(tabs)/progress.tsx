import { useCallback, useEffect, useMemo } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import { CoachButton } from '@/components/CoachButton';
import { Eyebrow } from '@/components/Eyebrow';
import { Button } from '@/components/Button';
import { useProgressStore } from '@/store/progress';
import { useMeStore } from '@/store/me';
import { useWeightsStore } from '@/store/weights';
import { Trajectory } from '@/components/progress/Trajectory';
import { Why } from '@/components/progress/Why';
import { Week } from '@/components/progress/Week';
import { Details } from '@/components/progress/Details';

/**
 * Answers one question first, whether it works and when the goal is reached,
 * then says why, then the week, then the details nobody needs every day.
 */
export default function ProgressScreen() {
  const theme = useTheme();
  const { status, progress, load } = useProgressStore();
  const profile = useMeStore((state) => state.profile);
  const loadWeights = useWeightsStore((state) => state.load);
  const targets = useMemo(
    () => ({
      proteinTargetG: profile?.proteinTargetG ?? 0,
      carbTargetG: profile?.carbTargetG ?? 0,
      fatTargetG: profile?.fatTargetG ?? 0,
      fiberTargetG: profile?.fiberTargetG ?? 0,
    }),
    [profile],
  );

  useEffect(() => {
    void load();
    void loadWeights();
  }, [load, loadWeights]);

  const reload = useCallback(() => {
    void load();
    void loadWeights();
  }, [load, loadWeights]);

  if (!progress) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background, alignItems: 'center', justifyContent: 'center' }}>
        {status === 'offline' || status === 'error' ? (
          <View style={{ paddingHorizontal: 30, gap: 14, alignItems: 'center' }}>
            <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary }]}>
              {status === 'offline'
                ? 'Pas de réseau. Tes progrès reviennent avec la connexion.'
                : 'Impossible de charger tes progrès.'}
            </Text>
            <Button label="Réessayer" variant="secondary" onPress={reload} />
          </View>
        ) : (
          <ActivityIndicator color={theme.color.accent} />
        )}
      </View>
    );
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: theme.color.background }}
      contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={status === 'loading'} onRefresh={reload} tintColor={theme.color.accent} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
        <Text accessibilityRole="header" style={[theme.text.title, { flex: 1, color: theme.color.ink }]}>
          Progrès
        </Text>
        <CoachButton />
      </View>
      {(status === 'offline' || status === 'error') && (
        <View style={{ marginTop: 12, backgroundColor: theme.color.surface, borderRadius: theme.radius.tile, paddingHorizontal: 16, paddingVertical: 12 }}>
          <Text style={[theme.text.caption, { color: theme.color.inkOnSurface }]}>
            {status === 'offline'
              ? 'Pas de réseau\u00a0: tes progrès à ta dernière ouverture.'
              : "Le serveur n'a pas répondu\u00a0: tes progrès à ta dernière ouverture."}
          </Text>
        </View>
      )}

      <View style={{ marginTop: 12 }}>
        <Trajectory progress={progress} onWeighed={reload} />
      </View>
      <Eyebrow style={{ marginTop: 22, marginBottom: 6, paddingHorizontal: theme.space.lg }}>Ta semaine</Eyebrow>
      <Week progress={progress} proteinTargetG={profile?.proteinTargetG ?? 0} />
      <Why progress={progress} />
      <Details progress={progress} targets={targets} />
    </ScrollView>
  );
}
