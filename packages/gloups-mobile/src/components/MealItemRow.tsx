import { Tap } from '@/components/Tap';
import Animated, { FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { arrive, STAGGER_MS } from '@/theme/motion';
import { memo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COUNTED_CONFIDENCE, formatPortion, type MealItem } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { MACROS } from '@/lib/macros';
import { formatCalories } from '@/lib/format';
import { Icon, type IconName } from '@/components/Icon';
import { ItemAlternatives } from './ItemAlternatives';
import { QuantityEditor } from './QuantityEditor';

const SETTLE = LinearTransition.springify().duration(520).dampingRatio(0.8).reduceMotion(ReduceMotion.System);
const LEAVE = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

function formatGrams(value: number): string {
  return (Math.round(value * 10) / 10).toString().replace('.', ',');
}

/**
 * One food of a meal, a row of a grouped list: the card around the rows is
 * the caller's. The macros stay folded away: four figures on every line turn
 * a three-food meal into a wall of numbers, and most of the time the calories
 * are the whole question. Unfolding it is also where the line is fixed, so a
 * wrong portion never costs a second analysis.
 *
 * A line nobody can name carries the tint dot of "à vérifier", the same one
 * the headline uses for the calories still waiting to be claimed.
 */
export const MealItemRow = memo(function MealItemRow({
  item,
  divider = false,
  fresh,
  onSwap,
  onConfirm,
  onResize,
  onRemove,
  onDetach,
  onPin,
  pinned,
}: {
  item: MealItem;
  /** Draws the hairline above, inset like every grouped list. */
  divider?: boolean;
  /** Just joined a meal that was already there, so it can be recognised. */
  fresh?: boolean;
  onSwap?: (itemId: string, name: string) => void;
  /** Vouches for a line the model could not name, so its calories count. */
  onConfirm?: (itemId: string) => void;
  onResize?: (itemId: string, quantity: number, unit?: string) => void;
  onRemove?: (itemId: string) => void;
  /** Moves this food out into a meal of its own. */
  onDetach?: (itemId: string) => void;
  onPin?: (itemId: string) => void;
  pinned?: boolean;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const settled = item.confidence >= COUNTED_CONFIDENCE;

  const action = (icon: IconName, label: string, accessibilityLabel: string, onPress: () => void, colour: string, fill = 'none') => (
    <Tap
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={{ flex: 1, minHeight: 44, borderRadius: theme.radius.tile, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: theme.color.surface }}
    >
      <Icon name={icon} size={15} weight="light" color={colour} fill={fill} />
      <Text style={[theme.text.meta, { color: colour }]}>{label}</Text>
    </Tap>
  );

  return (
    <Animated.View
      layout={SETTLE}
      style={{
        paddingRight: theme.space.lg,
        paddingVertical: 11,
        gap: 10,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        borderTopColor: theme.color.line,
      }}
    >
      <Tap
        onPress={() => setOpen(!open)}
        accessibilityLabel={`${open ? 'Masquer' : 'Voir'} le détail de ${item.name}`}
        accessibilityState={{ expanded: open }}
        style={{ minHeight: 26, flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}
      >
        {!settled && <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: theme.color.accent }} />}
        {/* The name owns its line: sharing it with the portion, the badges and
            the figure left it four characters wide and six lines tall. */}
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text numberOfLines={2} style={[theme.text.body, { color: theme.color.ink }]}>
            {item.name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
              {formatPortion(item.quantity, item.unit, item.grams)}
            </Text>
            {fresh === true && (
              <Text style={[theme.text.meta, { color: theme.color.positiveText }]}>à l&apos;instant</Text>
            )}
            {!settled && <Text style={[theme.text.meta, { color: theme.color.accentText }]}>À vérifier</Text>}
          </View>
        </View>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{formatCalories(item.kcal)}</Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="chevronDown" size={13} weight="bold" color={theme.color.inkTertiary} />
        </View>
      </Tap>

      {open && onResize !== undefined && (
        <Animated.View entering={arrive()} exiting={LEAVE}>
          <QuantityEditor
            quantity={item.quantity}
            unit={item.unit}
            grams={item.grams}
            onChange={(quantity, unit) => onResize(item.id, quantity, unit)}
          />
        </Animated.View>
      )}

      {open && (
        <Animated.View
          entering={arrive(STAGGER_MS)}
          exiting={LEAVE}
          style={{ flexDirection: 'row', gap: theme.space.sm, backgroundColor: theme.color.background, borderRadius: theme.radius.tile, borderCurve: 'continuous', paddingHorizontal: theme.space.md, paddingVertical: 9 }}
        >
          {[
            ...MACROS.map((macro) => ({
              key: macro.key as string,
              label: macro.label,
              colour: theme.color[`${macro.key}Text`],
              grams: item[`${macro.key}G`],
            })),
            ...(item.alcoholG > 0
              ? [{ key: 'alcohol', label: 'Alcool', colour: theme.color.accentText, grams: item.alcoholG }]
              : []),
          ].map((macro) => (
            <View key={macro.key} style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.caption, { fontSize: 12, color: macro.colour }]}>
                {macro.label}
              </Text>
              <Text style={[theme.text.meta, { color: theme.color.ink }]}>{`${formatGrams(macro.grams)}\u00a0g`}</Text>
            </View>
          ))}
        </Animated.View>
      )}

      {open && (onPin !== undefined || onRemove !== undefined || onDetach !== undefined) && (
        <Animated.View entering={arrive(2 * STAGGER_MS)} exiting={LEAVE} style={{ flexDirection: 'row', gap: theme.space.sm }}>
          {onPin !== undefined &&
            action(
              'star',
              pinned === true ? 'En favori' : 'Favori',
              pinned === true ? `Retirer ${item.name} des favoris` : `Garder ${item.name} en favori`,
              () => onPin(item.id),
              pinned === true ? theme.color.accentText : theme.color.inkOnSurface,
              pinned === true ? theme.color.accent : 'none',
            )}
          {onDetach !== undefined &&
            action('external', 'Séparer', `Séparer, faire de ${item.name} un repas séparé`, () => onDetach(item.id), theme.color.inkOnSurface)}
          {onRemove !== undefined &&
            action('trash', 'Retirer', `Retirer ${item.name} du repas`, () => onRemove(item.id), theme.color.danger)}
        </Animated.View>
      )}

      {onSwap !== undefined && (item.alternatives.length > 0 || !settled) && (
        <ItemAlternatives
          item={item}
          onPick={(name) => onSwap(item.id, name)}
          onConfirm={!settled && onConfirm !== undefined ? () => onConfirm(item.id) : undefined}
          onRemove={!settled && onRemove !== undefined ? () => onRemove(item.id) : undefined}
        />
      )}
    </Animated.View>
  );
});
