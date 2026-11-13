import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { GloupMark } from "@/components/GloupMark";
import { useTheme } from "@/theme/useTheme";

/** An empty day: the coach, a title, a sentence. Noting a meal is the floating "Ajouter un repas" below. */
export function EmptyJournal() {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        paddingHorizontal: theme.space.xxl,
        paddingTop: theme.space.xxl,
        alignItems: "center",
        gap: theme.space.xs,
      }}
    >
      <GloupMark size={64} enter />
      <Text
        accessibilityRole="header"
        style={[
          theme.text.heading,
          {
            marginTop: theme.space.sm,
            textAlign: "center",
            color: theme.color.ink,
          },
        ]}
      >
        {t("home.empty.title")}
      </Text>
      <Text
        style={[
          theme.text.body,
          {
            fontSize: 15,
            lineHeight: 20,
            textAlign: "center",
            color: theme.color.inkSecondary,
          },
        ]}
      >
        {t("home.empty.body")}
      </Text>
    </View>
  );
}
