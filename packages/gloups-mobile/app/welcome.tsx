import { Button } from '@/components/Button';
import { DishArt } from '@/components/DishArt';
import { Glass } from '@/components/Glass';
import { Tap } from '@/components/Tap';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/theme/useTheme';
import { recoverAccount } from '@/api/client';
import { resetStores } from '@/api/forget';

const SAMPLE = [
  { name: 'Riz basmati', kcal: 240, tint: 'carb' },
  { name: 'Poulet grillé', kcal: 198, tint: 'protein' },
  { name: 'Sauce coco', kcal: 128, tint: 'fat' },
] as const;

export default function WelcomeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 28,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
        }}
      >
        <View style={{ alignItems: 'center', paddingHorizontal: theme.space.sm }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              backgroundColor: theme.color.accent,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000000',
              shadowOpacity: 0.12,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
            }}
          >
            <Svg width={34} height={34} viewBox="0 0 24 24" fill="none" stroke={theme.color.onPrimary} strokeWidth={2} strokeLinecap="round">
              <Path d="M5 12.5a7 7 0 0 0 14 0z" />
              <Path d="M4 12.5h16" />
            </Svg>
          </View>
          <Text accessibilityRole="header" style={[theme.text.title, { marginTop: 20, textAlign: 'center', color: theme.color.ink }]}>
            Photographie.{'\n'}C&apos;est compté.
          </Text>
          <Text style={[theme.text.body, { marginTop: 10, maxWidth: 330, textAlign: 'center', color: theme.color.inkSecondary }]}>
            Une photo ou une phrase, et c&apos;est dans ton journal.
          </Text>
        </View>

        <View style={{ flex: 1, justifyContent: 'center', paddingVertical: theme.space.xl }}>
          <View
            accessible
            accessibilityLabel="Exemple&nbsp;: Poulet curry, 566 calories. Riz basmati 240 calories, poulet grillé 198 calories, sauce coco 128 calories."
            style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: theme.space.md }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
              <DishArt title="Poulet curry" size={50} radius={14} />
              <View style={{ flex: 1 }}>
                <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>Poulet curry</Text>
                <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>3 aliments</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.figure, { flexShrink: 1, color: theme.color.ink }]}>
                566
                <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}> cal</Text>
              </Text>
            </View>
            <View style={{ marginTop: theme.space.md, backgroundColor: theme.color.surface, borderRadius: 14, paddingHorizontal: theme.space.md }}>
              {SAMPLE.map((item, index) => (
                <View
                  key={item.name}
                  style={{
                    minHeight: 36,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: theme.space.sm,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: theme.color.line,
                  }}
                >
                  <View style={{ width: 6, height: 16, borderRadius: 3, backgroundColor: theme.color[item.tint] }} />
                  <Text style={[theme.text.label, { flex: 1, fontWeight: '400', color: theme.color.inkOnSurface }]}>{item.name}</Text>
                  <Text style={[theme.text.label, { color: theme.color.ink }]}>{`${item.kcal}\u00a0cal`}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={{ gap: theme.space.xs, paddingHorizontal: 20, paddingBottom: insets.bottom + theme.space.md }}>
        <Tap haptic onPress={() => router.replace('/consent')} accessibilityLabel="Commencer">
          <Glass
            interactive
            tint={theme.color.primaryFill}
            style={{ minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text maxFontSizeMultiplier={1.3} style={[theme.text.button, { color: theme.color.onPrimary }]}>
              Commencer
            </Text>
          </Glass>
        </Tap>
        <Button label="J'ai déjà un compte" variant="ghost" onPress={askRecoveryCode} />
        <Text style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkSecondary }]}>
          Ni compte, ni email. Ton premier repas est noté en quinze secondes.
        </Text>
      </View>
    </View>
  );
}

/** The code from Réglages on the old phone brings the whole journal to this one. */
function askRecoveryCode() {
  Alert.prompt(
    'Retrouver ton journal',
    'Entre le code de récupération affiché dans Réglages sur ton ancien téléphone.',
    [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retrouver',
        onPress: async (code?: string) => {
          try {
            if (await recoverAccount((code ?? '').trim())) {
              resetStores();
              router.replace('/(tabs)');
              return;
            }
            Alert.alert('Ce code ne marche pas', 'Vérifie-le, ou crée un nouveau code sur ton ancien téléphone.');
          } catch {
            Alert.alert('Pas de réseau', 'Rien n\'a changé. Réessaie quand tu es connecté.');
          }
        },
      },
    ],
    'plain-text',
    '',
    'default',
  );
}
