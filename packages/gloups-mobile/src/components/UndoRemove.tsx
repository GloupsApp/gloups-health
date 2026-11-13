import type { FavoriteLine } from "@gloups/contracts";
import { useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Text, View } from "react-native";

import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

/**
 * A food just taken off, with the way back while it is fresh. It sits in the
 * screen rather than in a toast, since toasts are hidden behind a modal.
 */
export function UndoRemove({
  line,
  onUndo,
  onExpire,
}: {
  line: FavoriteLine;
  onUndo: (line: FavoriteLine) => void;
  onExpire: () => void;
}) {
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
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.space.sm,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.pill,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.xs,
        shadowColor: "#000000",
        shadowOpacity: 0.12,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <Text
        numberOfLines={2}
        style={[
          theme.text.label,
          { flex: 1, fontWeight: "400", color: theme.color.ink },
        ]}
      >
        {t("logging.undoRemove.removed", { name: line.name })}
      </Text>
      <Tap
        // A meal line carries ids and alternatives; only the food goes back.
        onPress={() =>
          onUndo({
            name: line.name,
            quantity: line.quantity,
            unit: line.unit,
            grams: line.grams,
            hidden: line.hidden,
            kcal: line.kcal,
            proteinG: line.proteinG,
            carbG: line.carbG,
            fatG: line.fatG,
            fiberG: line.fiberG,
            alcoholG: line.alcoholG,
          })
        }
        accessibilityLabel={t("logging.undoRemove.undoLabel", {
          name: line.name,
        })}
        style={{
          minHeight: 44,
          minWidth: 44,
          paddingHorizontal: theme.space.md,
          alignItems: "center",
          justifyContent: "center",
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
}
