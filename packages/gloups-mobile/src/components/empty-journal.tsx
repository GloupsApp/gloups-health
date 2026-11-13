import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { GloupMark } from "@/components/gloup-mark";
import { useTheme } from "@/theme/use-theme";

/** An empty day: the coach, a title, a sentence. Noting a meal is the floating "Ajouter un repas" below. */
export const EmptyJournal = () => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        alignItems: "center",
        gap: theme.space.xs,
        paddingHorizontal: theme.space.xxl,
        paddingTop: theme.space.xxl,
      }}
    >
      <GloupMark size={64} enter />
      <Text
        accessibilityRole="header"
        style={[
          theme.text.heading,
          {
            color: theme.color.ink,
            marginTop: theme.space.sm,
            textAlign: "center",
          },
        ]}
      >
        {t("home.empty.title")}
      </Text>
      <Text
        style={[
          theme.text.body,
          {
            color: theme.color.inkSecondary,
            fontSize: 15,
            lineHeight: 20,
            textAlign: "center",
          },
        ]}
      >
        {t("home.empty.body")}
      </Text>
    </View>
  );
};
