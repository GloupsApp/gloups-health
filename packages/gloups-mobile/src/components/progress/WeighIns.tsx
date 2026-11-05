import { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { WeightEntry } from '@gloups/contracts';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { NumberField } from '@/components/NumberField';
import { showToast } from '@/components/Toast';
import { formatKg, formatReadingDay } from '@/lib/progress-format';
import { WeighIn } from './WeighIn';
import { KG_RANGE, useWeightsStore } from '@/store/weights';
import { useTheme } from '@/theme/useTheme';

const PREVIEW = 5;
const ROW_ACTIONS = [
  { name: 'correct', label: 'Corriger' },
  { name: 'delete', label: 'Supprimer' },
];

/**
 * The weigh-ins behind the curve, newest first, under the field that adds one;
 * the ones typed here can be corrected or taken back.
 */
export const WeighIns = memo(function WeighIns({ onWeighed }: { onWeighed: () => void }) {
  const theme = useTheme();
  const weights = useWeightsStore((state) => state.weights);
  const [expanded, setExpanded] = useState(false);
  // Kept while the sheet slides away, so it does not empty under the finger.
  const [picked, setPicked] = useState<{ weight: WeightEntry; correcting: boolean } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const shown = useMemo(() => (expanded ? weights : weights.slice(0, PREVIEW)), [weights, expanded]);
  const fromHealth = useMemo(() => weights.some((weight) => weight.source === 'HEALTH'), [weights]);

  const open = useCallback((weight: WeightEntry) => {
    setPicked({ weight, correcting: false });
    setSheetOpen(true);
  }, []);
  const correct = useCallback((weight: WeightEntry) => {
    setPicked({ weight, correcting: true });
    setSheetOpen(true);
  }, []);
  const remove = useCallback((weight: WeightEntry) => {
    setSheetOpen(false);
    const gone = useWeightsStore.getState().remove(weight);
    showToast('Pesée supprimée', {
      label: 'Annuler',
      // The delete lands first, or it would take the restored entry with it.
      onPress: async () => {
        if (!(await gone)) return;
        if (!(await useWeightsStore.getState().restore(weight))) {
          showToast("La pesée n'est pas revenue. Note-la de nouveau.");
        }
      },
    });
    void gone.then((ok) => ok || showToast("La pesée n'a pas pu être supprimée. Réessaie dans un instant."));
  }, []);
  const save = useCallback(async (weight: WeightEntry, kg: number) => {
    setSheetOpen(false);
    if (!(await useWeightsStore.getState().correct(weight.id, kg))) {
      showToast("La correction n'est pas passée. Réessaie dans un instant.");
    }
  }, []);

  const more = weights.length > PREVIEW;

  return (
    <View>
      <Eyebrow style={{ marginTop: 22, marginBottom: 6, paddingHorizontal: theme.space.lg }}>Tes pesées</Eyebrow>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
        <WeighIn onSaved={onWeighed} divider={weights.length > 0} />
        {/* The app has no gesture root of its own; the swipes need one around them. */}
        <GestureHandlerRootView>
          {shown.map((weight, index) => (
            <WeighInRow
              key={weight.id}
              weight={weight}
              divider={more || index < shown.length - 1}
              onOpen={open}
              onCorrect={correct}
              onRemove={remove}
            />
          ))}
        </GestureHandlerRootView>
        {more && (
          <Pressable
            onPress={() => setExpanded((was) => !was)}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Voir moins de pesées' : `Voir les ${weights.length} pesées`}
            accessibilityState={{ expanded }}
            style={({ pressed }) => [{ minHeight: 44, paddingHorizontal: theme.space.lg, justifyContent: 'center' }, pressed && { backgroundColor: theme.color.surface }]}
          >
            <Text style={[theme.text.body, { color: theme.color.accentText }]}>{expanded ? 'Voir moins' : 'Tout voir'}</Text>
          </Pressable>
        )}
      </View>
      {fromHealth && (
        <Text style={[theme.text.caption, { marginTop: 6, paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
          Les pesées Santé se modifient dans l&apos;app Santé.
        </Text>
      )}

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={
          picked === null
            ? undefined
            : picked.correcting && picked.weight.source !== 'HEALTH'
              ? `Corriger la pesée du ${formatReadingDay(picked.weight.measuredAt, true)}`
              : `Pesée du ${formatReadingDay(picked.weight.measuredAt, true)}\u00a0: ${formatKg(picked.weight.kg)}\u00a0kg`
        }
      >
        {picked !== null && (
          <WeighInSheet
            key={`${picked.weight.id}-${picked.correcting}`}
            weight={picked.weight}
            correcting={picked.correcting}
            onCorrect={correct}
            onRemove={remove}
            onSave={save}
          />
        )}
      </BottomSheet>
    </View>
  );
});

const WeighInRow = memo(function WeighInRow({
  weight,
  divider,
  onOpen,
  onCorrect,
  onRemove,
}: {
  weight: WeightEntry;
  divider: boolean;
  onOpen: (weight: WeightEntry) => void;
  onCorrect: (weight: WeightEntry) => void;
  onRemove: (weight: WeightEntry) => void;
}) {
  const theme = useTheme();
  const manual = weight.source === 'MANUAL';

  const row = (
    <Pressable
      onPress={() => onOpen(weight)}
      accessibilityRole="button"
      accessibilityLabel={`Pesée du ${formatReadingDay(weight.measuredAt, true)}, ${formatKg(weight.kg)} kilos, ${manual ? 'modifiable' : 'venue de Santé'}`}
      accessibilityActions={manual ? ROW_ACTIONS : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'correct') onCorrect(weight);
        else if (event.nativeEvent.actionName === 'delete') onRemove(weight);
      }}
      style={({ pressed }) => ({ paddingLeft: theme.space.lg, backgroundColor: pressed ? theme.color.surface : theme.color.card })}
    >
      <View
        style={{
          minHeight: 46,
          paddingRight: theme.space.lg,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.sm,
          borderBottomWidth: divider ? StyleSheet.hairlineWidth : 0,
          borderBottomColor: theme.color.line,
        }}
      >
        <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>{formatReadingDay(weight.measuredAt)}</Text>
        {!manual && (
          <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface }}>
            <Text style={{ ...theme.font.bodyHeavy, fontSize: 11, lineHeight: 14, color: theme.color.inkSecondary }}>Santé</Text>
          </View>
        )}
        <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>{`${formatKg(weight.kg)}\u00a0kg`}</Text>
      </View>
    </Pressable>
  );
  if (!manual) return row;

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(_progress, _translation, swipeable) => (
        <View style={{ flexDirection: 'row' }}>
          <Pressable
            onPress={() => {
              swipeable.close();
              onCorrect(weight);
            }}
            accessibilityRole="button"
            accessibilityLabel="Corriger"
            style={{ minWidth: 84, paddingHorizontal: theme.space.md, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.inkSecondary }}
          >
            <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>Corriger</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              swipeable.close();
              onRemove(weight);
            }}
            accessibilityRole="button"
            accessibilityLabel="Supprimer"
            style={{ minWidth: 88, paddingHorizontal: theme.space.md, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.danger }}
          >
            <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>Supprimer</Text>
          </Pressable>
        </View>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  );
});

/** What can be done with one weigh-in: its actions, the correction field, or why Santé keeps it. */
function WeighInSheet({
  weight,
  correcting,
  onCorrect,
  onRemove,
  onSave,
}: {
  weight: WeightEntry;
  correcting: boolean;
  onCorrect: (weight: WeightEntry) => void;
  onRemove: (weight: WeightEntry) => void;
  onSave: (weight: WeightEntry, kg: number) => void;
}) {
  const theme = useTheme();
  const [kg, setKg] = useState(weight.kg);
  const ready = kg >= KG_RANGE.min && kg <= KG_RANGE.max && kg !== weight.kg;

  if (weight.source === 'HEALTH') {
    return (
      <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
        Cette pesée vient de Santé&nbsp;: modifie-la ou supprime-la dans l&apos;app Santé.
      </Text>
    );
  }

  if (correcting) {
    return (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
          <NumberField
            value={kg}
            onChange={setKg}
            accessibilityLabel="Poids en kilos"
            style={{
              flex: 1,
              minHeight: 46,
              borderRadius: theme.radius.tile,
              paddingHorizontal: 14,
              backgroundColor: theme.color.surface,
              ...theme.font.display,
              fontSize: 17,
              color: theme.color.ink,
            }}
          />
          <Text style={[theme.text.meta, { color: theme.color.inkTertiary }]}>kg</Text>
        </View>
        <Button label="Enregistrer" disabled={!ready} onPress={() => onSave(weight, kg)} />
      </>
    );
  }

  return (
    <>
      <Button label="Corriger" variant="secondary" onPress={() => onCorrect(weight)} />
      <Button label="Supprimer" variant="danger" icon="trash" onPress={() => onRemove(weight)} />
    </>
  );
}
