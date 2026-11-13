import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { readSession } from "@/api/session";
import { Button } from "@/components/button";
import { DishArt } from "@/components/dish-art";
import { Glass } from "@/components/glass";
import { GloupMark } from "@/components/gloup-mark";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

const SAMPLE = [
  { kcal: 240, name: "rice", tint: "carb" },
  { kcal: 198, name: "chicken", tint: "protein" },
  { kcal: 128, name: "sauce", tint: "fat" },
] as const;

/** Someone already signed in, who stepped back from consent, goes straight back to it. */
const start = async () => {
  router.replace((await readSession()) === null ? "/sign-in" : "/consent");
};

const WelcomeScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + 28,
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
              { color: theme.color.ink, marginTop: 20, textAlign: "center" },
            ]}
          >
            {t("account.welcome.title")}
          </Text>
          <Text
            style={[
              theme.text.body,
              {
                color: theme.color.inkSecondary,
                marginTop: 10,
                maxWidth: 330,
                textAlign: "center",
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
              style={{ alignItems: "center", flexDirection: "row", gap: 11 }}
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
                  { color: theme.color.ink, flexShrink: 1 },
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
                backgroundColor: theme.color.surface,
                borderRadius: 14,
                marginTop: theme.space.md,
                paddingHorizontal: theme.space.md,
              }}
            >
              {SAMPLE.map((item, index) => (
                <View
                  key={item.name}
                  style={{
                    alignItems: "center",
                    borderTopColor: theme.color.line,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    flexDirection: "row",
                    gap: theme.space.sm,
                    minHeight: 36,
                  }}
                >
                  <View
                    style={{
                      backgroundColor: theme.color[item.tint],
                      borderRadius: 3,
                      height: 16,
                      width: 6,
                    }}
                  />
                  <Text
                    style={[
                      theme.text.label,
                      {
                        color: theme.color.inkOnSurface,
                        flex: 1,
                        fontWeight: "400",
                      },
                    ]}
                  >
                    {t(`account.welcome.sample.${item.name}`)}
                  </Text>
                  <Text
                    style={[theme.text.label, { color: theme.color.ink }]}
                  >{`${item.kcal}\u00A0cal`}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>

      <View
        style={{
          gap: theme.space.xs,
          paddingBottom: insets.bottom + theme.space.md,
          paddingHorizontal: 20,
        }}
      >
        <Tap
          haptic
          onPress={() => {
            void start();
          }}
          accessibilityLabel={t("account.welcome.start")}
        >
          <Glass
            interactive
            tint={theme.color.primaryFill}
            style={{
              alignItems: "center",
              borderRadius: 25,
              justifyContent: "center",
              minHeight: 50,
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
              params: { mode: "sign-in" },
              pathname: "/sign-in",
            })
          }
        />
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, textAlign: "center" },
          ]}
        >
          {t("account.welcome.footnote")}
        </Text>
      </View>
    </View>
  );
};

export default WelcomeScreen;
