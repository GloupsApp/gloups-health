import { Tap } from '@/components/Tap';
import { StyleSheet, Text, View } from 'react-native';
import type { Meal } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';

/**
 * The one thing a photo cannot tell: how it was cooked. The estimate assumed
 * some fat it never saw; this either makes it real or takes it out.
 */
export function CookingQuestion({ meal, onAnswer }: { meal: Meal; onAnswer: (fat: boolean) => void }) {
  const theme = useTheme();
  const assumed = meal.items.filter((item) => item.hidden);
  if (assumed.length === 0) return null;

  const grams = Math.round(assumed.reduce((total, item) => total + (item.grams ?? item.quantity), 0));
  const kcal = Math.round(assumed.reduce((total, item) => total + item.kcal, 0));

  return (
    <View style={{ gap: theme.space.sm }}>
      {/* The question is about the fat, so the two answers are about the fat:
          asking "poêlé ou au four ?" and answering "oui" fitted neither. */}
      <Text style={[theme.text.label, { color: theme.color.ink }]}>Cuisiné avec une matière grasse&#8239;?</Text>
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {`J'ai compté ${grams}\u00a0g d'huile ou de beurre sans les voir, soit ${kcal} calories.`}
      </Text>
      {/* A segmented control: the first answer is what the estimate already counts. */}
      <View style={{ flexDirection: 'row', padding: 2, borderRadius: 10, borderCurve: 'continuous', backgroundColor: theme.color.surface }}>
        <Answer label="Oui, poêle ou four" onPress={() => onAnswer(true)} counted />
        <View style={{ width: StyleSheet.hairlineWidth, marginVertical: 8, backgroundColor: theme.color.line }} />
        <Answer label="Non, sans" onPress={() => onAnswer(false)} />
      </View>
    </View>
  );
}

function Answer({ label, onPress, counted = false }: { label: string; onPress: () => void; counted?: boolean }) {
  const theme = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityLabel={label}
      style={{ flex: counted ? 1.4 : 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.space.sm }}
    >
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={1.5}
        style={[theme.text.meta, { textAlign: 'center', color: counted ? theme.color.accentText : theme.color.ink }]}
      >
        {label}
      </Text>
    </Tap>
  );
}
