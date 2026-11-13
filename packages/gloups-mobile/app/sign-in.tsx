import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import * as AppleAuthentication from "expo-apple-authentication";
import { router, useLocalSearchParams } from "expo-router";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignInError, signInWithEmail, signUpWithEmail } from "@/api/auth";
import type { SignInTrouble } from "@/api/auth";
import { resetStores } from "@/api/forget";
import {
  SignInCancelledError,
  appleSignInAvailable,
  signInWithApple,
  signInWithGoogle,
} from "@/api/native-sign-in";
import { initPurchases, purchasesChangeHands } from "@/billing/purchases";
import { Button } from "@/components/button";
import { GloupMark } from "@/components/gloup-mark";
import { GoogleButton } from "@/components/google-button";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

type Mode = "sign-up" | "sign-in";

type Way = "apple" | "google" | "email";

/** What went wrong, in the person's words; the password bounds come from the contract. */
const troubleText = (t: TFunction, trouble: SignInTrouble): string =>
  t(`account.signIn.troubles.${trouble}`, {
    max: PASSWORD_MAX_LENGTH,
    min: PASSWORD_MIN_LENGTH,
  });

/**
 * A new account goes on to consent and onboarding; one that already has a
 * journal opens it. Whatever the last account left on screen is dropped first.
 */
const enter = async (): Promise<void> => {
  resetStores();
  purchasesChangeHands();
  void initPurchases();
  await useMeStore.getState().load();
  const { status, profile } = useMeStore.getState();
  router.replace(
    status === "ready" && profile === null ? "/consent" : "/(tabs)"
  );
};

const SignInScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: Mode }>();

  const [mode, setMode] = useState<Mode>(
    params.mode === "sign-in" ? "sign-in" : "sign-up"
  );

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<Way | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [apple, setApple] = useState(false);
  const passwordField = useRef<TextInputInstance>(null);

  useEffect(() => {
    void appleSignInAvailable().then(setApple, () => setApple(false));
  }, []);

  const attempt = async (way: Way, signIn: () => Promise<void>) => {
    if (busy !== null) {
      return;
    }

    setBusy(way);
    setTrouble(null);

    try {
      await signIn();
      await enter();
    } catch (error) {
      if (!(error instanceof SignInCancelledError)) {
        setTrouble(
          troubleText(
            t,
            error instanceof SignInError ? error.trouble : "refused"
          )
        );
      }

      setBusy(null);
    }
  };

  const submit = () => {
    if (email.trim() === "" || password === "") {
      setTrouble(t("account.signIn.emptyFields"));

      return;
    }

    if (mode === "sign-up" && password.length < PASSWORD_MIN_LENGTH) {
      setTrouble(troubleText(t, "password_too_short"));

      return;
    }

    void attempt("email", () =>
      mode === "sign-up"
        ? signUpWithEmail(email, password)
        : signInWithEmail(email, password)
    );
  };

  const field = [
    theme.text.body,
    {
      backgroundColor: theme.color.card,
      borderRadius: theme.radius.card,
      color: theme.color.ink,
      minHeight: 50,
      paddingHorizontal: theme.space.lg,
    },
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ backgroundColor: theme.color.background, flex: 1 }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          gap: theme.space.md,
          paddingBottom: insets.bottom + theme.space.lg,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + 28,
        }}
      >
        <View style={{ alignItems: "center", marginBottom: theme.space.lg }}>
          <GloupMark size={56} />
          <Text
            accessibilityRole="header"
            style={[
              theme.text.title,
              { color: theme.color.ink, marginTop: 16, textAlign: "center" },
            ]}
          >
            {mode === "sign-up"
              ? t("account.signIn.title.signUp")
              : t("account.signIn.title.signIn")}
          </Text>
          <Text
            style={[
              theme.text.body,
              {
                color: theme.color.inkSecondary,
                marginTop: 8,
                maxWidth: 320,
                textAlign: "center",
              },
            ]}
          >
            {mode === "sign-up"
              ? t("account.signIn.subtitle.signUp")
              : t("account.signIn.subtitle.signIn")}
          </Text>
        </View>

        {apple && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={
              mode === "sign-up"
                ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
                : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
            }
            buttonStyle={
              theme.mode === "dark"
                ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
            }
            cornerRadius={25}
            style={{
              height: 50,
              opacity: busy !== null && busy !== "apple" ? 0.5 : 1,
            }}
            onPress={() => {
              void attempt("apple", signInWithApple);
            }}
          />
        )}
        <GoogleButton
          loading={busy === "google"}
          disabled={busy !== null && busy !== "google"}
          onPress={() => {
            void attempt("google", signInWithGoogle);
          }}
        />

        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.sm,
            marginVertical: theme.space.xs,
          }}
        >
          <View
            style={{
              backgroundColor: theme.color.line,
              flex: 1,
              height: StyleSheet.hairlineWidth,
            }}
          />
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("account.signIn.orEmail")}
          </Text>
          <View
            style={{
              backgroundColor: theme.color.line,
              flex: 1,
              height: StyleSheet.hairlineWidth,
            }}
          />
        </View>

        <TextInput
          value={email}
          onChangeText={setEmail}
          accessibilityLabel={t("account.signIn.email")}
          placeholder={t("account.signIn.email")}
          placeholderTextColor={theme.color.inkTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType={mode === "sign-up" ? "username" : "emailAddress"}
          returnKeyType="next"
          onSubmitEditing={() => passwordField.current?.focus()}
          maxLength={254}
          style={field}
        />
        <TextInput
          ref={passwordField}
          value={password}
          onChangeText={setPassword}
          accessibilityLabel={t("account.signIn.password")}
          placeholder={
            mode === "sign-up"
              ? t("account.signIn.newPassword", { min: PASSWORD_MIN_LENGTH })
              : t("account.signIn.password")
          }
          placeholderTextColor={theme.color.inkTertiary}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={
            mode === "sign-up" ? "new-password" : "current-password"
          }
          textContentType={mode === "sign-up" ? "newPassword" : "password"}
          returnKeyType="go"
          onSubmitEditing={submit}
          maxLength={PASSWORD_MAX_LENGTH}
          style={field}
        />

        {trouble !== null && (
          <Text
            accessibilityLiveRegion="polite"
            style={[theme.text.caption, { color: theme.color.danger }]}
          >
            {trouble}
          </Text>
        )}

        <Button
          label={
            mode === "sign-up"
              ? t("account.signIn.submit.signUp")
              : t("account.signIn.submit.signIn")
          }
          loading={busy === "email"}
          disabled={busy !== null && busy !== "email"}
          haptic
          onPress={submit}
        />
        <Button
          label={
            mode === "sign-up"
              ? t("account.signIn.switchMode.signUp")
              : t("account.signIn.switchMode.signIn")
          }
          variant="ghost"
          disabled={busy !== null}
          onPress={() => {
            setMode(mode === "sign-up" ? "sign-in" : "sign-up");
            setTrouble(null);
          }}
        />

        <View style={{ flex: 1 }} />
        <Button
          label={t("common.back")}
          variant="ghost"
          size="compact"
          disabled={busy !== null}
          onPress={() => router.replace("/welcome")}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default SignInScreen;
