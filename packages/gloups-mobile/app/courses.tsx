import { Tap } from '@/components/Tap';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputInstance } from 'react-native';
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { AISLES, aisleFor, type Aisle, type ShoppingItem } from '@gloups/contracts';
import { mergeLines, type ShoppingLine } from '@/lib/shopping-merge';
import { useMeStore } from '@/store/me';
import { GloupMark } from '@/components/GloupMark';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { useTheme } from '@/theme/useTheme';
import { useShoppingStore } from '@/store/shopping';
import { todayKey } from '@/store/day';

const AISLE_LABEL: Record<Aisle, string> = {
  produce: 'Fruits et légumes',
  bakery: 'Boulangerie',
  meat: 'Boucherie, volaille',
  deli: 'Charcuterie, traiteur',
  fish: 'Poissonnerie',
  dairy: 'Crèmerie, œufs',
  grocery: 'Épicerie salée',
  sweet: 'Épicerie sucrée',
  frozen: 'Surgelés',
  drinks: 'Boissons',
  household: 'Maison',
  other: 'Le reste',
};

const Row = memo(function Row({
  item,
  onCheck,
  onHold,
  first,
}: {
  item: ShoppingLine;
  onCheck: (line: ShoppingLine) => void;
  onHold: (line: ShoppingLine) => void;
  first: boolean;
}) {
  const theme = useTheme();
  const detail = [item.usedFor === null ? null : `pour ${item.usedFor}`, item.alternative === null ? null : `sinon\u00a0: ${item.alternative}`]
    .filter((part) => part !== null)
    .join(' · ');

  return (
    <Tap
      onPress={() => onCheck(item)}
      onLongPress={() => onHold(item)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.checked }}
      accessibilityLabel={item.tonight && !item.checked ? `${item.name}, pour ce soir` : item.name}
      accessibilityHint="Garde le doigt dessus pour la retirer ou la ranger au placard"
      accessibilityActions={[{ name: 'longpress', label: 'Retirer ou ranger au placard' }]}
      onAccessibilityAction={() => onHold(item)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          borderWidth: item.checked ? 0 : 1.5,
          borderColor: theme.color.line,
          backgroundColor: item.checked ? theme.color.primaryFill : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {item.checked && <Icon name="check" size={13} weight="bold" color={theme.color.onPrimary} />}
      </View>

      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.sm,
          minHeight: 50,
          paddingVertical: theme.space.sm,
          paddingRight: theme.space.lg,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[
              theme.text.body,
              { color: item.checked ? theme.color.inkSecondary : theme.color.ink, textDecorationLine: item.checked ? 'line-through' : 'none' },
            ]}
          >
            {item.quantity === null ? item.name : `${item.name}, ${item.quantity}`}
          </Text>
          {!item.checked && detail !== '' && (
            <Text numberOfLines={2} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
              {detail}
            </Text>
          )}
        </View>
        {item.tonight && !item.checked && <Text style={[theme.text.meta, { color: theme.color.accentText }]}>ce soir</Text>}
      </View>
    </Tap>
  );
});

/** Keeps its own letters, so typing redraws this bar and not the list. */
const AddField = memo(function AddField({ onAdd, shop }: { onAdd: (name: string) => void; shop: boolean }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState('');
  // A sheet starts below the top of the screen, which throws KeyboardAvoidingView's
  // arithmetic off; the bar rides the keyboard's own height instead, frame by frame.
  const keyboard = useAnimatedKeyboard();
  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(keyboard.height.value + theme.space.sm, insets.bottom, theme.space.md),
  }));
  const submit = () => {
    if (text.trim().length === 0) {
      input.current?.focus();
      return;
    }
    onAdd(text.trim());
    setText('');
  };

  return (
    <Animated.View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.sm,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
          backgroundColor: theme.color.background,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
        },
        lift,
      ]}
    >
      <View style={{ flex: 1, minHeight: 44, borderRadius: theme.radius.pill, flexDirection: 'row', alignItems: 'center', paddingRight: theme.space.lg, backgroundColor: theme.color.card }}>
        <Tap onPress={submit} accessibilityLabel="Ajouter à la liste" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" size={18} weight="bold" color={theme.color.accentText} />
        </Tap>
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          placeholder="Ajouter un article"
          placeholderTextColor={theme.color.inkSecondary}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={submit}
          accessibilityLabel="Article à ajouter"
          // No line height: on iOS it pushes a single-line field's text off its centre.
          style={{ ...theme.font.body, fontSize: 17, flex: 1, minHeight: 44, paddingVertical: 0, color: theme.color.ink }}
        />
      </View>
      {shop && (
        <Button
          label="Magasin"
          icon="barcode"
          variant="secondary"
          onPress={() => router.push({ pathname: '/scanner', params: { mode: 'shop' } })}
          accessibilityLabel="Mode magasin"
          accessibilityHint="Scanne un produit en rayon pour voir sa note et le cocher sur ta liste"
          style={{ minHeight: 44 }}
        />
      )}
    </Animated.View>
  );
});

/**
 * The list, aisle by aisle in the order a shop is walked, what tonight needs
 * tagged. Nothing empties itself: clearing is the person's own gesture.
 */
export default function CoursesScreen() {
  const theme = useTheme();
  const items = useShoppingStore((state) => state.items);

  useEffect(() => {
    void useShoppingStore.getState().load();
  }, []);

  const today = todayKey();
  // Aisle by aisle, in the order the shop is walked; ticked lines sink to the
  // bottom of their aisle rather than disappearing.
  const aisles = useMemo(() => {
    const groups = new Map<Aisle, ShoppingItem[]>();
    for (const item of items) {
      const aisle = aisleFor(item.name);
      const list = groups.get(aisle) ?? [];
      list.push(item);
      groups.set(aisle, list);
    }
    return AISLES.filter((aisle) => groups.has(aisle)).map((aisle) => {
      // The same thing bought for several dishes is one line, quantities added.
      const lines = mergeLines(groups.get(aisle) ?? [], today);
      return { aisle, items: [...lines.filter((line) => !line.checked), ...lines.filter((line) => line.checked)] };
    });
  }, [items, today]);
  const pantry = useMeStore((state) => state.kitchen.pantry);
  useEffect(() => {
    void useMeStore.getState().load();
  }, []);

  const onCheck = useCallback((line: ShoppingLine) => {
    const { check } = useShoppingStore.getState();
    for (const id of line.ids) void check(id, !line.checked);
  }, []);
  const onHold = useCallback((line: ShoppingLine) => {
    const { remove } = useShoppingStore.getState();
    Alert.alert(line.name, undefined, [
      {
        // Kept at home for good: off the list now, and never put back on.
        text: 'Toujours au placard',
        onPress: () => {
          const { kitchen, saveKitchen } = useMeStore.getState();
          void saveKitchen({ pantry: [...kitchen.pantry, line.name.toLowerCase()] });
          for (const id of line.ids) void remove(id);
        },
      },
      { text: 'Retirer de la liste', style: 'destructive', onPress: () => line.ids.forEach((id) => void remove(id)) },
      { text: 'Annuler', style: 'cancel' },
    ]);
  }, []);
  const onAdd = useCallback((name: string) => void useShoppingStore.getState().add(name, null), []);
  const left = items.filter((item) => !item.checked).length;

  const share = () => {
    const text = aisles
      .map(({ aisle, items: lines }) => {
        const open = lines.filter((line) => !line.checked);
        return open.length === 0
          ? null
          : `${AISLE_LABEL[aisle]}\n${open.map((line) => `- ${line.name}${line.quantity === null ? '' : ` (${line.quantity})`}`).join('\n')}`;
      })
      .filter((block) => block !== null)
      .join('\n\n');
    void Share.share({ title: 'Mes courses', message: `Mes courses\n\n${text}` });
  };

  const askClear = () => {
    Alert.alert(
      'Vider la liste\u202f?',
      'Les lignes cochées et les autres. Rien ne peut être récupéré.',
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Vider', style: 'destructive', onPress: () => void useShoppingStore.getState().clear(false) },
      ],
    );
  };

  const pill = { minHeight: 44, borderRadius: theme.radius.pill, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 } as const;
  // Under the cards the notes line up with the rows; with no card, with the text above.
  const footnote = [theme.text.caption, { color: theme.color.inkSecondary, paddingHorizontal: items.length > 0 ? theme.space.lg : 0 }];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
        <SheetHeader
          onClose={() => router.back()}
          right={
            items.length > 0 && (
              <View style={{ flexDirection: 'row', gap: theme.space.sm }}>
                {left > 0 && (
                  <Tap onPress={share} accessibilityLabel="Partager la liste">
                    <Glass interactive style={pill}>
                      <Icon name="share" size={16} color={theme.color.ink} />
                      <Text maxFontSizeMultiplier={1.3} style={[theme.text.label, { color: theme.color.ink }]}>
                        Partager
                      </Text>
                    </Glass>
                  </Tap>
                )}
                <Tap onPress={askClear} accessibilityLabel="Vider la liste">
                  <Glass interactive style={pill}>
                    <Text maxFontSizeMultiplier={1.3} style={[theme.text.label, { color: theme.color.ink }]}>
                      Vider
                    </Text>
                  </Glass>
                </Tap>
              </View>
            )
          }
        />

        <ScrollView
          contentContainerStyle={{ paddingTop: theme.space.xs, paddingHorizontal: theme.space.screen, paddingBottom: 32, gap: theme.space.xl }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: theme.space.xxs }}>
            <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
              Tes courses
            </Text>
            <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
              {items.length === 0 ? 'Rien pour le moment' : `${left} ${left === 1 ? 'article à prendre' : 'articles à prendre'} sur ${items.length}`}
            </Text>
          </View>

          {aisles.map(({ aisle, items: lines }) => (
            <View key={aisle} style={{ gap: 6 }}>
              <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>{AISLE_LABEL[aisle]}</Eyebrow>
              <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
                {lines.map((item, index) => (
                  <Row key={item.key} item={item} first={index === 0} onCheck={onCheck} onHold={onHold} />
                ))}
              </View>
            </View>
          ))}

          {items.length === 0 && (
            <View style={{ alignItems: 'center', gap: theme.space.sm, paddingHorizontal: theme.space.xl }}>
              <GloupMark size={64} enter />
              <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary }]}>
                Les ingrédients de tes repas prévus arrivent ici.
              </Text>
            </View>
          )}

          <View style={{ gap: theme.space.sm }}>
            {items.length > 0 && (
              <>
                <Text style={footnote}>Garde le doigt sur une ligne pour la retirer.</Text>
              </>
            )}
            {pantry.length > 0 && (
              <Tap onPress={() => router.push('/settings/kitchen')} accessibilityLabel="Ton placard" style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={footnote}>{`Toujours au placard, jamais ajouté\u00a0: ${pantry.join(', ')}.`}</Text>
              </Tap>
            )}
          </View>
        </ScrollView>

        <AddField onAdd={onAdd} shop={items.length > 0} />
    </View>
  );
}
