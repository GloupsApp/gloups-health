import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import type { FavoriteLine } from '@gloups/contracts';
import { Tap } from '@/components/Tap';
import { useTheme } from '@/theme/useTheme';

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
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${line.name} retiré. Annuler possible.`);
    const timer = setTimeout(() => expire.current(), 6000);
    return () => clearTimeout(timer);
  }, [line]);

  return (
    <View
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.sm,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.pill,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.xs,
        shadowColor: '#000000',
        shadowOpacity: 0.12,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <Text numberOfLines={2} style={[theme.text.label, { flex: 1, fontWeight: '400', color: theme.color.ink }]}>
        {`${line.name} retiré`}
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
        accessibilityLabel={`Annuler, remettre ${line.name}`}
        style={{ minHeight: 44, minWidth: 44, paddingHorizontal: theme.space.md, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text maxFontSizeMultiplier={1.3} style={[theme.text.label, { color: theme.color.accentText }]}>
          Annuler
        </Text>
      </Tap>
    </View>
  );
}
