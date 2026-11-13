import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, TextInput, View } from "react-native";

import { apiFetch } from "@/api/client";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { getHealthBridge } from "@/health/bridge";
import { pushWeightToHealth } from "@/health/sync";
import { KG_RANGE } from "@/store/weights";
import { useTheme } from "@/theme/use-theme";

/**
 * Sends the reading, then copies it to Santé without waiting on it. False when
 * the API refused it or `onRecorded` failed, as the form then says it failed.
 */
const recordWeight = async (
  kg: number,
  measuredAt: string,
  onRecorded: () => void
): Promise<boolean> => {
  try {
    await apiFetch("/health/weight", {
      body: JSON.stringify({ kg, measuredAt }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    void pushWeightToHealth(getHealthBridge(), { kg, measuredAt });
    onRecorded();

    return true;
  } catch {
    return false;
  }
};

/**
 * Weighing yourself is a daily gesture; going through the profile form for it
 * is not. The budget follows the scale, so this is not only a curve.
 */
export const WeighIn = ({ onSaved }: { onSaved: () => void }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const kg = Number(typed.replace(",", "."));
  const ready = Number.isFinite(kg) && kg >= KG_RANGE.min && kg <= KG_RANGE.max;

  const save = async () => {
    setSaving(true);
    setFailed(false);

    // Whole seconds, the precision Santé gives the instant back with, so the
    // next sync lands on this very entry instead of adding a second one.
    const measuredAt = new Date(
      Math.floor(Date.now() / 1000) * 1000
    ).toISOString();

    const recorded = await recordWeight(kg, measuredAt, () => {
      setOpen(false);
      setTyped("");
      onSaved();
    });

    if (!recorded) {
      setFailed(true);
    }

    setSaving(false);
  };

  if (!open) {
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t("home.progress.weighIn.log")}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: `${theme.color.accent}24`,
          borderRadius: theme.radius.pill,
          flexDirection: "row",
          gap: 6,
          justifyContent: "center",
          marginTop: 12,
          minHeight: 44,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Icon
          name="plus"
          size={15}
          weight="bold"
          color={theme.color.accentText}
        />
        <Text style={[theme.text.label, { color: theme.color.accentText }]}>
          {t("home.progress.weighIn.log")}
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={{ gap: theme.space.xs, marginTop: 12 }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <TextInput
          value={typed}
          onChangeText={setTyped}
          autoFocus
          keyboardType="decimal-pad"
          placeholder={t("home.progress.weighIn.placeholder")}
          placeholderTextColor={theme.color.inkTertiary}
          accessibilityLabel={t("home.progress.weighIn.kgLabel")}
          style={{
            backgroundColor: theme.color.surface,
            borderRadius: theme.radius.pill,
            flex: 1,
            minHeight: 44,
            paddingHorizontal: 16,
            ...theme.text.bodyStrong,
            color: theme.color.ink,
            lineHeight: undefined,
          }}
        />
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          kg
        </Text>
        <Button
          label={t("common.save")}
          size="compact"
          disabled={!ready}
          loading={saving}
          onPress={save}
        />
      </View>
      {failed && (
        <Text style={[theme.text.caption, { color: theme.color.danger }]}>
          {t("home.progress.weighIn.failed")}
        </Text>
      )}
    </View>
  );
};
