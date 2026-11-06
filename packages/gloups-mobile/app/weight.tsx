import { router } from 'expo-router';
import type { Progress } from '@gloups/contracts';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { Trajectory } from '@/components/progress/Trajectory';
import { formatArrival, formatDay, formatKg, formatTargetKg } from '@/lib/progress-format';
import { useProgressStore } from '@/store/progress';
import { useTheme } from '@/theme/useTheme';

const DAY_MS = 86_400_000;
/** A step passed this recently is still worth a line. */
const FRESH_MILESTONE_DAYS = 7;

const time = (iso: string) => Date.parse(`${iso}T12:00:00.000Z`);

/** The weight in full, opened from the Progrès curve: the periods, every reading, the road and the target. */
export default function WeightScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useProgressStore((state) => state.progress);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingBottom: insets.bottom + 24, gap: 12 }}>
        <Text accessibilityRole="header" style={[theme.text.title, { paddingHorizontal: theme.space.xs, color: theme.color.ink }]}>
          Poids
        </Text>
        {progress !== null && <Trajectory progress={progress} />}
        {progress !== null && progress.target !== null && <Road progress={progress} target={progress.target} />}
      </ScrollView>
    </View>
  );
}

/** How far along the road the trend is, the next step, the target and when it comes. */
function Road({ progress, target }: { progress: Progress; target: NonNullable<Progress['target']> }) {
  const theme = useTheme();
  const { trend, projection } = progress;
  // What the scale said last, as the person read it; the trend only stands in before the first reading.
  const current = progress.latestKg ?? trend?.kg ?? null;
  // The path to the target reads the smoothed weight, the same the arrival date is computed on.
  const smoothed = trend?.kg ?? current;
  // Rounded as it is shown: a delta that reads 0,0 kg is no progress at all.
  const moved = smoothed === null ? 0 : Math.round((smoothed - target.startKg) * 10) / 10;
  const share = smoothed === null ? 0 : Math.min(1, Math.max(0, (target.startKg - smoothed) / (target.startKg - target.kg)));
  const next = progress.milestones.find((step) => step.reachedOn === null);
  const fresh = progress.milestones.filter((step) => step.reachedOn !== null).at(-1);
  const today = progress.month[progress.month.length - 1].date;
  const freshLine =
    fresh !== undefined && fresh.reachedOn !== null && time(today) - time(fresh.reachedOn) <= FRESH_MILESTONE_DAYS * DAY_MS
      ? `${fresh.kg}\u00a0kg passé le ${formatDay(fresh.reachedOn)}.`
      : null;
  const arrival = projection === null ? null : formatArrival(projection);
  const separator = { marginLeft: 16, height: StyleSheet.hairlineWidth, backgroundColor: theme.color.line } as const;

  return (
    <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
      {current !== null && smoothed !== null && (
        <>
          <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 8 }}>
            <View
              accessible
              accessibilityLabel={
                moved === 0
                  ? `Le chemin\u00a0: ${formatTargetKg(target.startKg)} kilos au départ, ${formatTargetKg(target.kg)} kilos visés.`
                  : `Le chemin\u00a0: ${formatKg(moved, true)} kilos depuis ${formatTargetKg(target.startKg)} kilos au départ, ${formatTargetKg(target.kg)} kilos visés.`
              }
              style={{ gap: 8 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                <Text style={[theme.text.meta, { color: theme.color.ink }]}>Le chemin</Text>
                <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                  {moved === 0
                    ? `${formatTargetKg(target.startKg)}\u00a0kg au départ`
                    : `${formatKg(moved, true)} sur ${formatTargetKg(Math.abs(target.startKg - target.kg))}\u00a0kg`}
                </Text>
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.color.surface, overflow: 'hidden' }}>
                {share > 0 && <View style={{ width: `${share * 100}%`, height: '100%', borderRadius: 4, backgroundColor: theme.color.accent }} />}
                {progress.milestones.map((step) => (
                  <View
                    key={step.kg}
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      width: 2,
                      left: `${((target.startKg - step.kg) / (target.startKg - target.kg)) * 100}%`,
                      backgroundColor: theme.color.card,
                    }}
                  />
                ))}
              </View>
            </View>
            {next !== undefined && moved !== 0 && (
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                {(target.kg < target.startKg ? current <= next.kg : current >= next.kg)
                  ? `Ta pesée a passé ${next.kg}\u00a0kg, ta moyenne va suivre.`
                  : `Prochain palier\u00a0: ${next.kg}\u00a0kg, encore ${formatKg(Math.abs(smoothed - next.kg))}\u00a0kg.`}
              </Text>
            )}
            {freshLine !== null && (
              <Text style={[theme.text.caption, { ...theme.font.bodyHeavy, color: theme.color.positiveText }]}>{freshLine}</Text>
            )}
          </View>
          <View style={separator} />
        </>
      )}

      <Pressable
        onPress={() => router.push('/settings/profile')}
        accessibilityRole="button"
        accessibilityLabel={`Poids visé ${formatTargetKg(target.kg)} kilos`}
        accessibilityHint="Ouvre ton profil pour le changer"
        style={({ pressed }) => [
          { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
          pressed && { backgroundColor: theme.color.surface },
        ]}
      >
        <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Poids visé</Text>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{`${formatTargetKg(target.kg)}\u00a0kg`}</Text>
        <Icon name="chevron" size={14} weight="bold" color={theme.color.inkTertiary} />
      </Pressable>

      {arrival !== null && (
        <>
          <View style={separator} />
          <Text style={[theme.text.caption, { paddingHorizontal: 16, paddingVertical: 12, color: theme.color.inkSecondary }]}>
            {`${arrival.charAt(0).toUpperCase()}${arrival.slice(1)}${
              trend === null ? '' : `, à ${formatKg(trend.ratePerWeekKg, true)}\u00a0kg par semaine`
            }.`}
          </Text>
        </>
      )}
    </View>
  );
}
