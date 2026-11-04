import { Text, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import { Icon } from '@/components/Icon';

/** The system's empty state: a symbol, a title, a sentence. Noting a meal is the floating "Ajouter un repas" below. */
export function EmptyJournal() {
  const theme = useTheme();

  return (
    <View style={{ paddingHorizontal: theme.space.xxl, paddingTop: theme.space.xxl, alignItems: 'center', gap: theme.space.xs }}>
      <Icon name="forkKnife" size={34} color={theme.color.inkSecondary} />
      <Text accessibilityRole="header" style={{ marginTop: theme.space.sm, ...theme.font.displayHeavy, fontSize: 20, lineHeight: 25, textAlign: 'center', color: theme.color.ink }}>
        Rien de noté pour l&apos;instant
      </Text>
      <Text style={[theme.text.body, { fontSize: 15, lineHeight: 20, textAlign: 'center', color: theme.color.inkSecondary }]}>
        Prends ton prochain repas en photo, même approximatif.
      </Text>
    </View>
  );
}
