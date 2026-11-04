import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import { apiFetch } from '@/api/client';
import { getHealthBridge } from '@/health/bridge';
import { pushWeightToHealth } from '@/health/sync';
import { KG_RANGE } from '@/store/weights';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';

/**
 * Weighing yourself is a daily gesture; going through the profile form for it
 * is not. The budget follows the scale, so this is not only a curve.
 * The first row of the weigh-ins list; `divider` draws its hairline when rows follow.
 */
export function WeighIn({ onSaved, divider }: { onSaved: () => void; divider: boolean }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const kg = Number(typed.replace(',', '.'));
  const ready = Number.isFinite(kg) && kg >= KG_RANGE.min && kg <= KG_RANGE.max;

  const save = async () => {
    setSaving(true);
    setFailed(false);
    // Whole seconds, the precision Santé gives the instant back with, so the
    // next sync lands on this very entry instead of adding a second one.
    const measuredAt = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    try {
      await apiFetch('/health/weight', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kg, measuredAt }),
      });
      void pushWeightToHealth(getHealthBridge(), { kg, measuredAt });
      setOpen(false);
      setTyped('');
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const line = { borderBottomWidth: divider ? StyleSheet.hairlineWidth : 0, borderBottomColor: theme.color.line } as const;

  if (!open) {
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Noter ma pesée"
        style={({ pressed }) => [{ paddingLeft: theme.space.lg }, pressed && { backgroundColor: theme.color.surface }]}
      >
        <View style={[line, { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }]}>
          <Icon name="plus" size={16} weight="bold" color={theme.color.accentText} />
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>Noter ma pesée</Text>
        </View>
      </Pressable>
    );
  }

  return (
    <View style={{ paddingLeft: theme.space.lg }}>
      <View style={[line, { paddingVertical: theme.space.sm, paddingRight: theme.space.sm, gap: theme.space.xs }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
          <TextInput
            value={typed}
            onChangeText={setTyped}
            autoFocus
            keyboardType="decimal-pad"
            placeholder="Ton poids"
            placeholderTextColor={theme.color.inkTertiary}
            accessibilityLabel="Poids en kilos"
            style={{ flex: 1, minHeight: 40, ...theme.text.bodyStrong, lineHeight: undefined, color: theme.color.ink }}
          />
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>kg</Text>
          <Button label="Enregistrer" size="compact" disabled={!ready} loading={saving} onPress={() => void save()} />
        </View>
        {failed && (
          <Text style={[theme.text.caption, { color: theme.color.danger }]}>
            La pesée n&apos;est pas partie. Réessaie dans un instant.
          </Text>
        )}
      </View>
    </View>
  );
}
