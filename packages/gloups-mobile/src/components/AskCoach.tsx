import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";

import { Icon } from "@/components/Icon";
import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

/**
 * Opens the coach with the question already written, not sent: the person
 * reads it, changes a word if they like, and spends a question only on send.
 */
export function AskCoach({ question }: { question: string }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <Tap
      onPress={() =>
        router.navigate({ pathname: "/coach", params: { ask: question } })
      }
      accessibilityLabel={t("home.coach.ask")}
      // A side door beside the screen's own actions, drawn as a link like them.
      style={{
        alignSelf: "center",
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
      }}
    >
      <Icon name="sparkles" size={15} color={theme.color.accentText} />
      <Text style={[theme.text.label, { color: theme.color.accentText }]}>
        {t("home.coach.ask")}
      </Text>
    </Tap>
  );
}
