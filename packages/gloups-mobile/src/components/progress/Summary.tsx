import { router } from 'expo-router';
import { memo } from 'react';
import { Text, View } from 'react-native';
import type { Progress } from '@gloups/contracts';
import { Tap } from '@/components/Tap';
import { useTheme } from '@/theme/useTheme';
import { formatArrival, formatKg, formatShortDay, formatTargetKg } from '@/lib/progress-format';
import { Trajectory } from './Trajectory';
import { WeighIn } from './WeighIn';

const DAY_MS = 86_400_000;

const time = (iso: string) => Date.parse(`${iso}T12:00:00.000Z`);

/** The top of Progrès: the weight, a glance at the curve, when the target comes, and the weigh-in. */
export const Summary = memo(function Summary({ progress, onWeighed }: { progress: Progress; onWeighed: () => void }) {
  const theme = useTheme();
  const { trend, target, projection } = progress;
  // The trend only stands in for the scale before the first reading.
  const current = progress.latestKg ?? trend?.kg ?? null;
  // The 7-day mean, not the trend line: the line extrapolated to today can sit below every reading.
  const averageKg = trend === null ? null : (progress.weights.at(-1)?.smoothedKg ?? null);
  const lastWeighIn = progress.weights.at(-1)?.date ?? null;
  const aim = projection === null || target === null ? null : { kg: formatTargetKg(target.kg), when: formatArrival(projection, true) };
  const headline = aim === null ? describe(progress) : null;

  // Rounded as it is shown: a delta that reads 0,0 kg is no progress at all.
  const moved = target === null || averageKg === null ? 0 : Math.round((averageKg - target.startKg) * 10) / 10;
  const days = target === null ? 0 : Math.round((time(progress.month[progress.month.length - 1].date) - time(target.startDate)) / DAY_MS);
  const since =
    days < 1 ? null : days < 14 ? `${days}\u00a0jour${days > 1 ? 's' : ''}` : days < 90 ? `${Math.round(days / 7)}\u00a0semaines` : `${Math.round(days / 30.4)}\u00a0mois`;

  return (
    <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', paddingTop: 14, paddingHorizontal: 16, paddingBottom: 14 }}>
      {current !== null && (
        <View
          accessible
          accessibilityLabel={
            averageKg === null
              ? `Ta pesée, ${formatKg(current)} kilos`
              : `Poids moyen, sans les variations d'eau, ${formatKg(averageKg)} kilos${
                  moved === 0 || since === null ? '' : `, ${formatKg(moved, true)} kilos en ${since}`
                }${lastWeighIn === null || progress.latestKg === null ? '' : `. Pesée du ${formatShortDay(lastWeighIn)}, ${formatKg(progress.latestKg)} kilos`}`
          }
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.figureLarge, { flexShrink: 1, color: theme.color.ink }]}>
              {formatKg(averageKg ?? current)}
              <Text style={[theme.text.label, { color: theme.color.inkSecondary }]}>{'\u00a0kg'}</Text>
            </Text>
            {averageKg !== null && moved !== 0 && since !== null && (
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{`${formatKg(moved, true)}\u00a0kg en ${since}`}</Text>
            )}
          </View>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
            {averageKg === null
              ? lastWeighIn === null
                ? 'Ta pesée'
                : `Ta pesée du ${formatShortDay(lastWeighIn)}`
              : lastWeighIn === null || progress.latestKg === null
                ? 'Poids moyen'
                : `Poids moyen · pesée du ${formatShortDay(lastWeighIn)}\u00a0: ${formatKg(progress.latestKg)}\u00a0kg`}
          </Text>
        </View>
      )}

      <Trajectory progress={progress} compact />

      {aim !== null && (
        <Text style={[theme.text.label, { ...theme.font.body, marginTop: 8, color: theme.color.ink }]}>
          {`${aim.kg}\u00a0kg visés `}
          <Text style={theme.font.bodyHeavy}>{aim.when}</Text>, à ce rythme.
        </Text>
      )}
      {headline !== null && (
        <View style={{ marginTop: current === null ? 0 : 8 }}>
          <Text style={[theme.text.label, { color: theme.color.ink }]}>{headline.title}</Text>
          {headline.line !== null &&
            (progress.noProjection === 'reached' ? (
              <Tap onPress={() => router.push('/settings/profile')} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
                <Text style={[theme.text.meta, { color: theme.color.accentText }]}>{headline.line}</Text>
              </Tap>
            ) : (
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{headline.line}</Text>
            ))}
        </View>
      )}

      <WeighIn onSaved={onWeighed} />
    </View>
  );
});

/** What the card says under the curve when no date can be given, for each way the road can stand. */
function describe(progress: Progress): { title: string; line: string | null } {
  const { trend } = progress;
  const pace = trend === null ? null : `${formatKg(trend.ratePerWeekKg, true)}\u00a0kg par semaine`;

  switch (progress.noProjection) {
    case 'few_weights': {
      const missing = progress.weighInsMissing;
      return {
        title: `Encore ${missing} pesée${missing > 1 ? 's' : ''} pour tracer ta route`,
        line: 'Une date arrive avec quelques matins de plus.',
      };
    }
    case 'reached':
      return { title: 'Poids visé atteint', line: 'Passer en maintien' };
    case 'plateau':
      return {
        title: "Un plateau, pour l'instant",
        line: "C'est normal, l'eau masque souvent la perte.",
      };
    case 'wrong_way':
      return {
        title: `Ton poids ${trend!.ratePerWeekKg > 0 ? 'remonte' : 'descend'} de ${formatKg(Math.abs(trend!.ratePerWeekKg))}\u00a0kg par semaine`,
        line: 'Ça se corrige, regarde «\u00a0Pourquoi ton poids bouge\u00a0» plus bas.',
      };
    case 'too_far':
      return { title: 'Pas avant deux ans à ce rythme', line: pace };
    default:
      if (progress.latestKg === null) {
        return { title: 'Pas encore de pesée', line: 'Note-la ci-dessous pour dessiner ta courbe.' };
      }
      return {
        title: 'Stable',
        line: trend !== null && Math.abs(trend.ratePerWeekKg) >= 0.1 ? `Ton poids dérive de ${pace}.` : 'Ton poids tient, comme prévu.',
      };
  }
}
