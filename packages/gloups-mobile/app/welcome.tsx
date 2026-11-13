import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { readSession } from "@/api/session";
import { Button } from "@/components/Button";
import { DishArt } from "@/components/DishArt";
import { Glass } from "@/components/Glass";
import { GloupMark } from "@/components/GloupMark";
import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

const SAMPLE = [
  { name: "rice", kcal: 240, tint: "carb" },
  { name: "chicken", kcal: 198, tint: "protein" },
  { name: "sauce", kcal: 128, tint: "fat" },
] as const;

export default function WelcomeScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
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
        <View
          style={{ alignItems: "center", paddingHorizontal: theme.space.sm }}
        >
          <GloupMark size={72} enter />
          <Text
            accessibilityRole="header"
            style={[
              theme.text.title,
              { marginTop: 20, textAlign: "center", color: theme.color.ink },
            ]}
          >
            {t("account.welcome.title")}
          </Text>
          <Text
            style={[
              theme.text.body,
              {
                marginTop: 10,
                maxWidth: 330,
                textAlign: "center",
                color: theme.color.inkSecondary,
              },
            ]}
          >
            {t("account.welcome.subtitle")}
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingVertical: theme.space.xl,
          }}
        >
          <View
            accessible
            accessibilityLabel={t("account.welcome.sampleLabel")}
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              padding: theme.space.md,
            }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 11 }}
            >
              <DishArt title="Poulet curry" size={50} radius={14} />
              <View style={{ flex: 1 }}>
                <Text
                  style={[theme.text.bodyStrong, { color: theme.color.ink }]}
                >
                  {t("account.welcome.sample.title")}
                </Text>
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {t("account.welcome.sample.items")}
                </Text>
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.figure,
                  { flexShrink: 1, color: theme.color.ink },
                ]}
              >
                566
                <Text
                  style={[theme.text.meta, { color: theme.color.inkSecondary }]}
                >
                  {" "}
                  cal
                </Text>
              </Text>
            </View>
            <View
              style={{
                marginTop: theme.space.md,
                backgroundColor: theme.color.surface,
                borderRadius: 14,
                paddingHorizontal: theme.space.md,
              }}
            >
              {SAMPLE.map((item, index) => (
                <View
                  key={item.name}
                  style={{
                    minHeight: 36,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: theme.space.sm,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: theme.color.line,
                  }}
                >
                  <View
                    style={{
                      width: 6,
                      height: 16,
                      borderRadius: 3,
                      backgroundColor: theme.color[item.tint],
                    }}
                  />
                  <Text
                    style={[
                      theme.text.label,
                      {
                        flex: 1,
                        fontWeight: "400",
                        color: theme.color.inkOnSurface,
                      },
                    ]}
                  >
                    {t(`account.welcome.sample.${item.name}`)}
                  </Text>
                  <Text
                    style={[theme.text.label, { color: theme.color.ink }]}
                  >{`${item.kcal}\u00a0cal`}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>

      <View
        style={{
          gap: theme.space.xs,
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + theme.space.md,
        }}
      >
        <Tap
          haptic
          onPress={() => void start()}
          accessibilityLabel={t("account.welcome.start")}
        >
          <Glass
            interactive
            tint={theme.color.primaryFill}
            style={{
              minHeight: 50,
              borderRadius: 25,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              style={[theme.text.button, { color: theme.color.onPrimary }]}
            >
              {t("account.welcome.start")}
            </Text>
          </Glass>
        </Tap>
        <Button
          label={t("account.welcome.haveAccount")}
          variant="ghost"
          onPress={() =>
            router.replace({
              pathname: "/sign-in",
              params: { mode: "sign-in" },
            })
          }
        />
        <Text
          style={[
            theme.text.caption,
            { textAlign: "center", color: theme.color.inkSecondary },
          ]}
        >
          {t("account.welcome.footnote")}
        </Text>
      </View>
    </View>
  );
}

/** Someone already signed in, who stepped back from consent, goes straight back to it. */
async function start() {
  router.replace((await readSession()) === null ? "/sign-in" : "/consent");
}
