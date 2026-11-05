import { memo, useState } from 'react';
import { Tap } from '@/components/Tap';
import { Text, View } from 'react-native';
import type { Progress } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { Eyebrow } from '@/components/Eyebrow';
import { formatKcal } from '@/lib/format';
import { formatDay } from '@/lib/progress-format';

/** Under this gap between the arithmetic and the scale, they agree. */
const AGREE_KG_PER_WEEK = 0.15;

const kgPerWeek = (value: number) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2).replace('.', ',')}\u00a0kg par semaine`;

/**
 * Why the weight moves the way it does: the addition the daily objective is built on,
 * then whether the scale agrees with it, then the evenings.
 */
export const Why = memo(function Why({ progress }: { progress: Progress }) {
  const theme = useTheme();
  const [why, setWhy] = useState(false);
  const { balance, hunger, corrections } = progress;
  if (balance === null && hunger.answered === 0 && corrections === null) return null;

  const gap = balance === null ? 0 : balance.spentKcal - balance.eatenKcal;
  const drift = balance === null || balance.observedKgPerWeek === null ? 0 : balance.observedKgPerWeek - balance.expectedKgPerWeek;
  const disagrees = Math.abs(drift) >= AGREE_KG_PER_WEEK;
  const figure = (value: string, label: string, tint?: string) => (
    <View style={{ flex: 1, alignItems: 'center', borderRadius: 12, paddingVertical: 6, backgroundColor: tint ?? 'transparent' }}>
      <Text style={[theme.text.figure, { color: theme.color.ink }]}>{value}</Text>
      <Text style={{ ...theme.font.bodyBold, fontSize: 12, color: theme.color.inkTertiary }}>{label}</Text>
    </View>
  );
  const sign = (text: string) => (
    <Text style={{ ...theme.font.bodyHeavy, fontSize: 16, color: theme.color.inkTertiary }}>{text}</Text>
  );
  const line = { ...theme.font.bodyBold, fontSize: 13.5, lineHeight: 19, color: theme.color.inkOnSurface };

  return (
    <View>
      <Eyebrow style={{ marginTop: 22, marginBottom: 6, paddingHorizontal: theme.space.lg }}>Pourquoi ton poids bouge</Eyebrow>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg, gap: 10 }}>
        {balance !== null && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {figure(formatKcal(balance.spentKcal), 'ta dépense')}
              {sign('−')}
              {figure(formatKcal(balance.eatenKcal), 'mangées')}
              {sign('=')}
              {figure(formatKcal(Math.abs(gap)), gap >= 0 ? 'de moins' : 'en trop', theme.color.surface)}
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
                <Text style={[theme.text.meta, { color: theme.color.accentText }]}>Pourquoi&#8239;?</Text>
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
          <Text style={{ ...theme.font.bodyBold, fontSize: 13.5, lineHeight: 19, color: theme.color.ink }}>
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
          <Text style={{ ...theme.font.bodyBold, fontSize: 13, lineHeight: 18, color: theme.color.inkTertiary }}>
            {`${describeBias(corrections)} Gloups en tient compte.`}
          </Text>
        )}
      </View>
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
