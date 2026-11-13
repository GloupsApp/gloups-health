import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/** The corrections people actually make, in the order they make them. */
const SHORTCUTS = ["bigger", "smaller", "noSauce", "twoServings"] as const;

/**
 * The sentence correction, drawn as a sheet over the meal. It stays in the
 * screen's flow rather than in a modal so the keyboard pushes it up like any
 * other field.
 */
export const CorrectionSheet = ({
  onSubmit,
  onCancel,
}: {
  onSubmit: (text: string) => void;
  onCancel?: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [text, setText] = useState("");

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderCurve: "continuous",
        borderRadius: theme.radius.sheet,
        gap: theme.space.md,
        marginHorizontal: theme.space.sm,
        marginTop: theme.space.sm,
        paddingBottom: theme.space.lg,
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.sm,
      }}
    >
      <View
        style={{ alignItems: "center", flexDirection: "row", minHeight: 44 }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.bodyStrong,
            {
              color: theme.color.ink,
              left: 0,
              position: "absolute",
              right: 0,
              textAlign: "center",
            },
          ]}
        >
          {t("logging.correctionSheet.title")}
        </Text>
        {onCancel !== undefined && (
          <Tap
            onPress={onCancel}
            hitSlop={8}
            style={{ justifyContent: "center", minHeight: 44 }}
          >
            <Text style={[theme.text.body, { color: theme.color.accentText }]}>
              {t("common.cancel")}
            </Text>
          </Tap>
        )}
      </View>

      <Text
        style={[
          theme.text.label,
          { color: theme.color.inkSecondary, fontWeight: "400" },
        ]}
      >
        {t("logging.correctionSheet.intro")}
      </Text>

      {/* Two by two: easier to aim at than a row running off the edge. */}
      <View
        style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm }}
      >
        {SHORTCUTS.map((id) => {
          const shortcut = t(`logging.correctionSheet.shortcuts.${id}`);

          return (
            <Tap
              key={id}
              onPress={() => onSubmit(shortcut.toLowerCase())}
              style={{
                alignItems: "center",
                backgroundColor: theme.color.surface,
                borderCurve: "continuous",
                borderRadius: theme.radius.tile,
                flexGrow: 1,
                justifyContent: "center",
                minHeight: 44,
                paddingHorizontal: theme.space.sm,
                width: "48%",
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[theme.text.label, { color: theme.color.inkOnSurface }]}
              >
                {shortcut}
              </Text>
            </Tap>
          );
        })}
      </View>

      <TextInput
        value={text}
        onChangeText={setText}
        autoFocus
        multiline
        placeholder={t("logging.correctionSheet.placeholder")}
        placeholderTextColor={theme.color.inkSecondary}
        accessibilityLabel={t("logging.correctionSheet.inputLabel")}
        style={{
          backgroundColor: theme.color.surface,
          borderCurve: "continuous",
          borderRadius: theme.radius.tile,
          minHeight: 88,
          paddingBottom: 12,
          paddingHorizontal: 14,
          paddingTop: 12,
          ...theme.text.body,
          color: theme.color.ink,
          textAlignVertical: "top",
        }}
      />

      <Button
        label={t("logging.correctionSheet.submit")}
        disabled={text.trim().length < 2}
        onPress={() => onSubmit(text.trim())}
      />

      <Text
        style={[
          theme.text.caption,
          { color: theme.color.inkSecondary, textAlign: "center" },
        ]}
      >
        {t("logging.correctionSheet.footer")}
      </Text>
    </View>
  );
};
