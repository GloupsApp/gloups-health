import type { FavoriteLine } from "@gloups/contracts";
import { useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/**
 * A food just taken off, with the way back while it is fresh. It sits in the
 * screen rather than in a toast, since toasts are hidden behind a modal.
 */
export const UndoRemove = ({
  line,
  onUndo,
  onExpire,
}: {
  line: FavoriteLine;
  onUndo: (line: FavoriteLine) => void;
  onExpire: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const expire = useEffectEvent(onExpire);

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      t("logging.undoRemove.announce", { name: line.name })
    );
    const timer = setTimeout(() => expire(), 6000);

    return () => clearTimeout(timer);
  }, [line, t]);

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.pill,
        flexDirection: "row",
        gap: theme.space.sm,
        minHeight: 48,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.xs,
        shadowColor: "#000000",
        shadowOffset: { height: 4, width: 0 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
      }}
    >
      <Text
        numberOfLines={2}
        style={[
          theme.text.label,
          { color: theme.color.ink, flex: 1, fontWeight: "400" },
        ]}
      >
        {t("logging.undoRemove.removed", { name: line.name })}
      </Text>
      <Tap
        // A meal line carries ids and alternatives; only the food goes back.
        onPress={() =>
          onUndo({
            alcoholG: line.alcoholG,
            carbG: line.carbG,
            fatG: line.fatG,
            fiberG: line.fiberG,
            grams: line.grams,
            hidden: line.hidden,
            kcal: line.kcal,
            name: line.name,
            proteinG: line.proteinG,
            quantity: line.quantity,
            unit: line.unit,
          })
        }
        accessibilityLabel={t("logging.undoRemove.undoLabel", {
          name: line.name,
        })}
        style={{
          alignItems: "center",
          justifyContent: "center",
          minHeight: 44,
          minWidth: 44,
          paddingHorizontal: theme.space.md,
        }}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={[theme.text.label, { color: theme.color.accentText }]}
        >
          {t("logging.undoRemove.undo")}
        </Text>
      </Tap>
    </View>
  );
};
