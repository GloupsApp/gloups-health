import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, TextInput, View } from "react-native";

import { apiFetch } from "@/api/client";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { getHealthBridge } from "@/health/bridge";
import { pushWeightToHealth } from "@/health/sync";
import { KG_RANGE } from "@/store/weights";
import { useTheme } from "@/theme/useTheme";

/**
 * Weighing yourself is a daily gesture; going through the profile form for it
 * is not. The budget follows the scale, so this is not only a curve.
 */
export function WeighIn({ onSaved }: { onSaved: () => void }) {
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
    try {
      await apiFetch("/health/weight", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kg, measuredAt }),
      });
      void pushWeightToHealth(getHealthBridge(), { kg, measuredAt });
      setOpen(false);
      setTyped("");
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t("home.progress.weighIn.log")}
        style={({ pressed }) => ({
          marginTop: 12,
          minHeight: 44,
          borderRadius: theme.radius.pill,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          backgroundColor: `${theme.color.accent}24`,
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
    <View style={{ marginTop: 12, gap: theme.space.xs }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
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
            flex: 1,
            minHeight: 44,
            borderRadius: theme.radius.pill,
            paddingHorizontal: 16,
            backgroundColor: theme.color.surface,
            ...theme.text.bodyStrong,
            lineHeight: undefined,
            color: theme.color.ink,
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
          onPress={() => void save()}
        />
      </View>
      {failed && (
        <Text style={[theme.text.caption, { color: theme.color.danger }]}>
          {t("home.progress.weighIn.failed")}
        </Text>
      )}
    </View>
  );
}
