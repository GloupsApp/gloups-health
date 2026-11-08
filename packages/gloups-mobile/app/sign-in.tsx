import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gloups/contracts';
import { SignInError, type SignInTrouble, signInWithEmail, signUpWithEmail } from '@/api/auth';
import { resetStores } from '@/api/forget';
import { SignInCancelled, appleSignInAvailable, signInWithApple, signInWithGoogle } from '@/api/native-sign-in';
import { initPurchases, purchasesChangeHands } from '@/billing/purchases';
import { Button } from '@/components/Button';
import { GloupMark } from '@/components/GloupMark';
import { useMeStore } from '@/store/me';
import { useTheme } from '@/theme/useTheme';

type Mode = 'sign-up' | 'sign-in';
type Way = 'apple' | 'google' | 'email';

const TROUBLES: Record<SignInTrouble, string> = {
  wrong_password: 'Adresse ou mot de passe incorrect.',
  address_taken: 'Cette adresse a déjà un compte. Connecte-toi plutôt.',
  address_invalid: 'Cette adresse ne semble pas valide.',
  password_too_short: `Choisis un mot de passe d’au moins ${PASSWORD_MIN_LENGTH} caractères.`,
  password_too_long: `Ton mot de passe dépasse ${PASSWORD_MAX_LENGTH} caractères.`,
  other_sign_in: 'Cette adresse a déjà un compte avec un mot de passe. Connecte-toi avec lui.',
  too_many_tries: 'Trop d’essais d’affilée. Attends une minute, puis réessaie.',
  refused: 'La connexion n’a pas abouti. Réessaie dans un instant.',
  network: 'Pas de réseau. Réessaie quand tu es connecté.',
};

/**
 * A new account goes on to consent and onboarding; one that already has a
 * journal opens it. Whatever the last account left on screen is dropped first.
 */
async function enter(): Promise<void> {
  resetStores();
  purchasesChangeHands();
  void initPurchases();
  await useMeStore.getState().load();
  const { status, profile } = useMeStore.getState();
  router.replace(status === 'ready' && profile === null ? '/consent' : '/(tabs)');
}

export default function SignInScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: Mode }>();
  const [mode, setMode] = useState<Mode>(params.mode === 'sign-in' ? 'sign-in' : 'sign-up');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<Way | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [apple, setApple] = useState(false);
  const passwordField = useRef<TextInputInstance>(null);

  useEffect(() => {
    void appleSignInAvailable().then(setApple, () => setApple(false));
  }, []);

  const attempt = async (way: Way, signIn: () => Promise<void>) => {
    if (busy !== null) return;
    setBusy(way);
    setTrouble(null);
    try {
      await signIn();
      await enter();
    } catch (error) {
      if (!(error instanceof SignInCancelled)) {
        setTrouble(TROUBLES[error instanceof SignInError ? error.trouble : 'refused']);
      }
      setBusy(null);
    }
  };

  const submit = () => {
    if (email.trim() === '' || password === '') {
      setTrouble('Écris ton adresse et ton mot de passe.');
      return;
    }
    if (mode === 'sign-up' && password.length < PASSWORD_MIN_LENGTH) {
      setTrouble(TROUBLES.password_too_short);
      return;
    }
    void attempt('email', () => (mode === 'sign-up' ? signUpWithEmail(email, password) : signInWithEmail(email, password)));
  };

  const field = [
    theme.text.body,
    {
      minHeight: 50,
      paddingHorizontal: theme.space.lg,
      borderRadius: theme.radius.card,
      backgroundColor: theme.color.card,
      color: theme.color.ink,
    },
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: theme.color.background }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 28,
          paddingBottom: insets.bottom + theme.space.lg,
          paddingHorizontal: theme.space.screen,
          gap: theme.space.md,
        }}
      >
        <View style={{ alignItems: 'center', marginBottom: theme.space.lg }}>
          <GloupMark size={56} />
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { marginTop: 16, textAlign: 'center', color: theme.color.ink }]}
          >
            {mode === 'sign-up' ? 'Ton compte' : 'Content de te revoir'}
          </Text>
          <Text style={[theme.text.body, { marginTop: 8, maxWidth: 320, textAlign: 'center', color: theme.color.inkSecondary }]}>
            {mode === 'sign-up'
              ? 'Ton journal reste à toi, et te suit d’un téléphone à l’autre.'
              : 'Retrouve ton journal là où tu l’as laissé.'}
          </Text>
        </View>

        {apple && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={
              mode === 'sign-up'
                ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
                : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
            }
            buttonStyle={
              theme.mode === 'dark'
                ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
            }
            cornerRadius={25}
            style={{ height: 50, opacity: busy !== null && busy !== 'apple' ? 0.5 : 1 }}
            onPress={() => void attempt('apple', signInWithApple)}
          />
        )}
        <Button
          label="Continuer avec Google"
          variant="secondary"
          loading={busy === 'google'}
          disabled={busy !== null && busy !== 'google'}
          onPress={() => void attempt('google', signInWithGoogle)}
        />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, marginVertical: theme.space.xs }}>
          <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: theme.color.line }} />
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>ou avec ton adresse</Text>
          <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: theme.color.line }} />
        </View>

        <TextInput
          value={email}
          onChangeText={setEmail}
          accessibilityLabel="Adresse email"
          placeholder="Adresse email"
          placeholderTextColor={theme.color.inkTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType={mode === 'sign-up' ? 'username' : 'emailAddress'}
          returnKeyType="next"
          onSubmitEditing={() => passwordField.current?.focus()}
          maxLength={254}
          style={field}
        />
        <TextInput
          ref={passwordField}
          value={password}
          onChangeText={setPassword}
          accessibilityLabel="Mot de passe"
          placeholder={mode === 'sign-up' ? `Mot de passe, ${PASSWORD_MIN_LENGTH} caractères ou plus` : 'Mot de passe'}
          placeholderTextColor={theme.color.inkTertiary}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
          textContentType={mode === 'sign-up' ? 'newPassword' : 'password'}
          returnKeyType="go"
          onSubmitEditing={submit}
          maxLength={PASSWORD_MAX_LENGTH}
          style={field}
        />

        {trouble !== null && (
          <Text accessibilityLiveRegion="polite" style={[theme.text.caption, { color: theme.color.danger }]}>
            {trouble}
          </Text>
        )}

        <Button
          label={mode === 'sign-up' ? 'Créer mon compte' : 'Me connecter'}
          loading={busy === 'email'}
          disabled={busy !== null && busy !== 'email'}
          haptic
          onPress={submit}
        />
        <Button
          label={mode === 'sign-up' ? 'J’ai déjà un compte' : 'Créer un compte'}
          variant="ghost"
          disabled={busy !== null}
          onPress={() => {
            setMode(mode === 'sign-up' ? 'sign-in' : 'sign-up');
            setTrouble(null);
          }}
        />

        <View style={{ flex: 1 }} />
        <Button label="Retour" variant="ghost" size="compact" disabled={busy !== null} onPress={() => router.replace('/welcome')} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
