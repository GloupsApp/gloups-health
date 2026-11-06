import { memo, useState } from 'react';
import { Tap } from '@/components/Tap';
import { Text, View } from 'react-native';
import type { Progress } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatKcal } from '@/lib/format';
import { formatDay, formatKg } from '@/lib/progress-format';

/** Under this gap between the arithmetic and the scale, they agree. */
const AGREE_KG_PER_WEEK = 0.15;

const kgPerWeek = (value: number) => `${formatKg(value, true)}\u00a0kg par semaine`;

/**
 * Why the weight moves the way it does: the addition the daily objective is built on,
 * then whether the scale agrees with it, then the evenings. Shown only with one of them to tell.
 */
export const Why = memo(function Why({ progress }: { progress: Progress }) {
  const theme = useTheme();
  const [why, setWhy] = useState(false);
  const { balance, hunger, corrections } = progress;

  const gap = balance === null ? 0 : balance.spentKcal - balance.eatenKcal;
  const drift = balance === null || balance.observedKgPerWeek === null ? 0 : balance.observedKgPerWeek - balance.expectedKgPerWeek;
  const disagrees = Math.abs(drift) >= AGREE_KG_PER_WEEK;
  const figure = (value: string, label: string, tint?: string) => (
    <View style={{ flex: 1, alignItems: 'center', borderRadius: 12, paddingVertical: 6, backgroundColor: tint ?? 'transparent' }}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.figure, { color: theme.color.ink }]}>{value}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ ...theme.font.bodyBold, fontSize: 14, lineHeight: 19, color: theme.color.inkTertiary }}>{label}</Text>
    </View>
  );
  const sign = (text: string) => (
    <Text style={{ ...theme.font.bodyHeavy, fontSize: 18, color: theme.color.inkTertiary }}>{text}</Text>
  );
  const line = { ...theme.text.body, color: theme.color.inkOnSurface };

  return (
    <View style={{ paddingHorizontal: theme.space.lg, paddingTop: theme.space.xs, paddingBottom: theme.space.lg, gap: 12 }}>
      {balance !== null && (
        <>
          <Text style={{ ...theme.text.caption, fontSize: 15, lineHeight: 20, color: theme.color.inkTertiary }}>Par jour, en moyenne sur 4 semaines</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {figure(formatKcal(balance.spentKcal), 'cal dépensées')}
            {sign('−')}
            {figure(formatKcal(balance.eatenKcal), 'cal mangées')}
            {sign('=')}
            {figure(formatKcal(Math.abs(gap)), gap >= 0 ? 'cal de moins' : 'cal en trop', theme.color.surface)}
          </View>
          <Text style={line}>
            {balance.observedKgPerWeek === null
              ? `Attendu\u00a0: ${kgPerWeek(balance.expectedKgPerWeek)}.`
              : disagrees
                ? `Attendu ${kgPerWeek(balance.expectedKgPerWeek)}, ta balance dit ${kgPerWeek(balance.observedKgPerWeek)}.`
                : `Attendu ${kgPerWeek(balance.expectedKgPerWeek)}, ta balance confirme.`}
          </Text>
          {disagrees && (
            <Tap onPress={() => setWhy((was) => !was)} accessibilityState={{ expanded: why }} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
              <Text style={[theme.text.label, { color: theme.color.accentText }]}>Pourquoi&#8239;?</Text>
            </Tap>
          )}
          {disagrees && why && (
            <Text style={line}>
              {`Ton corps dépense sans doute un peu ${drift > 0 ? 'moins' : 'plus'} que prévu.${
                balance.nextReview === null ? '' : ` Le prochain ajustement, le ${formatDay(balance.nextReview)}, en tiendra compte.`
              }`}
            </Text>
          )}
        </>
      )}

      {hunger.answered > 0 && (
        <Text style={line}>
          {`Faim le soir ${hunger.hungry} fois sur ${hunger.answered}${
            hunger.factor === 'snack'
              ? ', les jours sans collation.'
              : hunger.factor === 'protein'
                ? ', les jours où les protéines manquaient.'
                : '.'
          }`}
        </Text>
      )}

      {corrections !== null && (
        <Text style={{ ...theme.text.body, fontSize: 15, lineHeight: 20, color: theme.color.inkTertiary }}>
          {`${describeBias(corrections)} Gloups en tient compte.`}
        </Text>
      )}
    </View>
  );
});

/** What the estimates get wrong, said the way a person would. */
function describeBias(corrections: { bias: number; spread: number }): string {
  const amount = Math.round(Math.abs(corrections.bias) * 100);
  if (amount < 5) return `Les photos tombent juste, à ${Math.round(corrections.spread * 100)}\u00a0% près.`;
  return corrections.bias > 0
    ? `Les photos surestiment tes portions d'environ ${amount}\u00a0%.`
    : `Les photos sous-estiment tes portions d'environ ${amount}\u00a0%.`;
}
