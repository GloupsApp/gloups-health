import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { Glass } from "@/components/glass";
import { GloupMark } from "@/components/gloup-mark";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/** The coach, its face in a glass circle in the same corner of every tab. */
export const CoachButton = () => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      haptic
      onPress={() => router.push("/coach")}
      accessibilityLabel={t("home.coach.label")}
    >
      <Glass
        interactive
        fallback={theme.color.card}
        style={{
          alignItems: "center",
          borderRadius: 22,
          height: 44,
          justifyContent: "center",
          width: 44,
        }}
      >
        <GloupMark size={30} />
      </Glass>
    </Tap>
  );
};
