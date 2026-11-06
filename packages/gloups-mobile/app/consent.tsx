import { useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { forgetEverything } from '@/api/forget';
import { Button } from '@/components/Button';
import { PRIVACY_URL } from '@/lib/links';
import { CONSENT_VERSION, recordHealthConsent } from '@/privacy/consent';
import { useMeStore } from '@/store/me';
import { useTheme } from '@/theme/useTheme';

const POINTS = [
  'Elles sont stockées sur un serveur privé en France.',
  "Tes photos de repas et tes messages au coach, avec le contexte utile (repas, poids, objectif, allergies), passent par un fournisseur d'IA, parfois hors de l'Union européenne.",
  'Elles ne sont jamais vendues, ni utilisées pour la publicité.',
  'Tu peux retirer ton accord à tout moment en effaçant tes données dans Réglages.',
];

/** Comes before any health data is saved: GDPR asks for explicit consent to it. */
export default function ConsentScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const hasProfile = useMeStore((state) => state.profile !== null);
  const [saving, setSaving] = useState(false);

  const accept = async () => {
    setSaving(true);
    try {
      await recordHealthConsent();
      useMeStore.setState({ healthConsentVersion: CONSENT_VERSION });
      router.replace(hasProfile ? '/(tabs)' : '/onboarding');
    } catch {
      setSaving(false);
      Alert.alert('Ton accord n’a pas été enregistré', 'Réessaie dans un instant.');
    }
  };

  const refuse = () => {
    if (!hasProfile) {
      router.replace('/welcome');
      return;
    }
    Alert.alert('Gloups ne peut pas fonctionner sans ton accord', 'Tu peux effacer toutes tes données maintenant.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Tout effacer',
        style: 'destructive',
        onPress: () =>
          void forgetEverything().catch(() =>
            Alert.alert('Effacement impossible', "L'effacement s'est arrêté en route. Réessaie dans un instant."),
          ),
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          gap: theme.space.md,
          paddingTop: insets.top + 28,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
        }}
      >
        <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
          Tes données de santé
        </Text>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          Pour fonctionner, Gloups traite des données de santé: ton poids, ta taille, tes repas, et ce que tu autorises
          dans Santé. Il lui faut ton accord.
        </Text>
        <View style={{ gap: theme.space.sm }}>
          {POINTS.map((point) => (
            <Text key={point} style={[theme.text.body, { color: theme.color.ink }]}>
              {`•  ${point}`}
            </Text>
          ))}
        </View>
      </ScrollView>

      <View style={{ gap: theme.space.xs, paddingHorizontal: 20, paddingBottom: insets.bottom + theme.space.md }}>
        <Button label="J'accepte" loading={saving} haptic onPress={() => void accept()} />
        <Button
          label="Lire la politique de confidentialité"
          variant="ghost"
          onPress={() => void Linking.openURL(PRIVACY_URL)}
        />
        <Button label="Refuser" variant="ghost" onPress={refuse} />
      </View>
    </View>
  );
}
