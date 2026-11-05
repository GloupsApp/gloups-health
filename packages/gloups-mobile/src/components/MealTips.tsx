import { Tap } from '@/components/Tap';
import { StyleSheet, Text, View } from 'react-native';
import type { MealTip } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatCalories } from '@/lib/format';
import { Eyebrow } from '@/components/Eyebrow';

/**
 * What would make the plate lighter, when the model found anything worth
 * saying. One tap does exactly what the figure beside it says: the server
 * counted it by the arithmetic that applies it.
 */
export function MealTips({ tips, onTip }: { tips: MealTip[]; onTip: (tip: MealTip) => void }) {
  const theme = useTheme();
  if (tips.length === 0) return null;

  return (
    <View style={{ gap: theme.space.sm }}>
      <Eyebrow style={{ marginLeft: theme.space.lg }}>Pour l&apos;ajuster</Eyebrow>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', paddingLeft: theme.space.lg, overflow: 'hidden' }}>
        {tips.map((tip, index) => (
          <Tap
            key={`${tip.action.kind}-${tip.action.itemId}`}
            onPress={() => onTip(tip)}
            accessibilityLabel={tip.text}
            style={{
              minHeight: 52,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.space.md,
              paddingRight: theme.space.lg,
              paddingVertical: 11,
              borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: theme.color.line,
            }}
          >
            <Text style={[theme.text.label, { flex: 1, fontWeight: '400', color: theme.color.ink }]}>{tip.text}</Text>
            <View style={{ alignItems: 'flex-end', gap: 1 }}>
              {tip.deltaKcal !== 0 && (
                <Text style={[theme.text.meta, { color: theme.color.positiveText }]}>
                  {`${tip.deltaKcal > 0 ? '+' : '-'}${formatCalories(Math.abs(tip.deltaKcal))}`}
                </Text>
              )}
              {tip.deltaProteinG >= 5 && (
                <Text style={[theme.text.caption, { color: theme.color.proteinText }]}>
                  {`+${Math.round(tip.deltaProteinG)}\u00a0g de protéines`}
                </Text>
              )}
            </View>
          </Tap>
        ))}
      </View>
    </View>
  );
}
