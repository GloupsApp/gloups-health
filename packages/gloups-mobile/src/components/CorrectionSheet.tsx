import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, TextInput, View } from "react-native";

import { Button } from "@/components/Button";
import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

/** The corrections people actually make, in the order they make them. */
const SHORTCUTS = ["bigger", "smaller", "noSauce", "twoServings"] as const;

/**
 * The sentence correction, drawn as a sheet over the meal. It stays in the
 * screen's flow rather than in a modal so the keyboard pushes it up like any
 * other field.
 */
export function CorrectionSheet({
  onSubmit,
  onCancel,
}: {
  onSubmit: (text: string) => void;
  onCancel?: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [text, setText] = useState("");

  return (
    <View
      style={{
        marginHorizontal: theme.space.sm,
        marginTop: theme.space.sm,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.sheet,
        borderCurve: "continuous",
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.sm,
        paddingBottom: theme.space.lg,
        gap: theme.space.md,
      }}
    >
      <View
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center" }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.bodyStrong,
            {
              position: "absolute",
              left: 0,
              right: 0,
              textAlign: "center",
              color: theme.color.ink,
            },
          ]}
        >
          {t("logging.correctionSheet.title")}
        </Text>
        {onCancel !== undefined && (
          <Tap
            onPress={onCancel}
            hitSlop={8}
            style={{ minHeight: 44, justifyContent: "center" }}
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
          { fontWeight: "400", color: theme.color.inkSecondary },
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
                width: "48%",
                flexGrow: 1,
                minHeight: 44,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.color.surface,
                borderRadius: theme.radius.tile,
                borderCurve: "continuous",
                paddingHorizontal: theme.space.sm,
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
          minHeight: 88,
          backgroundColor: theme.color.surface,
          borderRadius: theme.radius.tile,
          borderCurve: "continuous",
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: 12,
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
          { textAlign: "center", color: theme.color.inkSecondary },
        ]}
      >
        {t("logging.correctionSheet.footer")}
      </Text>
    </View>
  );
}
