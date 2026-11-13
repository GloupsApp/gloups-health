import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";

import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/**
 * Opens the coach with the question already written, not sent: the person
 * reads it, changes a word if they like, and spends a question only on send.
 */
export const AskCoach = ({ question }: { question: string }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      onPress={() =>
        router.navigate({ params: { ask: question }, pathname: "/coach" })
      }
      accessibilityLabel={t("home.coach.ask")}
      // A side door beside the screen's own actions, drawn as a link like them.
      style={{
        alignItems: "center",
        alignSelf: "center",
        flexDirection: "row",
        gap: 6,
        minHeight: 44,
      }}
    >
      <Icon name="sparkles" size={15} color={theme.color.accentText} />
      <Text style={[theme.text.label, { color: theme.color.accentText }]}>
        {t("home.coach.ask")}
      </Text>
    </Tap>
  );
};
