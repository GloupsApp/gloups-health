import { Tap } from '@/components/Tap';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { router } from 'expo-router';
import { formatQuantity, type Favorite } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatKcal } from '@/lib/format';
import { MACROS } from '@/lib/macros';
import { useFavoritesStore } from '@/store/favorites';
import { useHabitsStore } from '@/store/habits';
import { announceLogged } from '@/lib/logged';
import { Button } from '@/components/Button';
import { DishArt } from '@/components/DishArt';
import { Eyebrow } from '@/components/Eyebrow';
import { FavoriteEditor } from '@/components/FavoriteEditor';
import { GloupMark } from '@/components/GloupMark';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';

const ROW_ACTIONS = [
  { name: 'edit', label: 'Retoucher' },
  { name: 'remove', label: 'Retirer' },
];

/**
 * A grouped row that opens in place, as a meal folds its figures away: four
 * figures on every row is four figures nobody reads. Swiping left offers
 * Retoucher and Retirer, as the open row does.
 */
const FavoriteRow = memo(function FavoriteRow({
  favorite,
  detail,
  first,
  onEdit,
  onRemove,
  onLog,
}: {
  favorite: Favorite;
  detail: string;
  first: boolean;
  onEdit: (favorite: Favorite) => void;
  onRemove: (favorite: Favorite) => void;
  onLog: (favorite: Favorite) => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const meal = favorite.kind === 'meal';

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(_progress, _translation, swipeable) => (
        <View style={{ flexDirection: 'row' }}>
          <Tap
            onPress={() => {
              swipeable.close();
              onEdit(favorite);
            }}
            accessibilityLabel={`Retoucher ${favorite.title}`}
            style={{ minWidth: 92, paddingHorizontal: theme.space.md, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface }}
          >
            <Text style={[theme.text.meta, { color: theme.color.inkOnSurface }]}>Retoucher</Text>
          </Tap>
          <Tap
            onPress={() => {
              swipeable.close();
              onRemove(favorite);
            }}
            accessibilityLabel={`Retirer ${favorite.title} des favoris`}
            style={{ minWidth: 92, paddingHorizontal: theme.space.md, flexDirection: 'row', gap: theme.space.xs, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.danger }}
          >
            <Icon name="trash" size={15} color={theme.color.onPrimary} />
            <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>Retirer</Text>
          </Tap>
        </View>
      )}
    >
      <View style={{ backgroundColor: theme.color.card, paddingLeft: theme.space.md }}>
        <View
          style={{
            paddingRight: theme.space.md,
            paddingVertical: 10,
            borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
            <Tap
              onPress={() => setOpen((shown) => !shown)}
              accessibilityLabel={`${favorite.title}, ${formatKcal(favorite.totalKcal)} calories. ${open ? 'Masquer' : 'Voir'} le détail`}
              accessibilityState={{ expanded: open }}
              accessibilityActions={ROW_ACTIONS}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'edit') onEdit(favorite);
                else if (event.nativeEvent.actionName === 'remove') onRemove(favorite);
              }}
              style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              {meal && <DishArt title={favorite.title} size={44} radius={theme.radius.tile} />}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
                  {favorite.title}
                </Text>
                <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                  {detail === '' ? `${formatKcal(favorite.totalKcal)}\u00a0cal` : `${formatKcal(favorite.totalKcal)}\u00a0cal · ${detail}`}
                </Text>
              </View>
              <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
                <Icon name="chevronDown" size={13} weight="bold" color={theme.color.inkSecondary} />
              </View>
            </Tap>
            {!open && (
              <Tap
                onPress={() => onLog(favorite)}
                accessibilityLabel={`Noter ${favorite.title} aujourd'hui`}
                hitSlop={6}
                style={{ minHeight: 44, paddingHorizontal: theme.space.xs, justifyContent: 'center' }}
              >
                <Text style={[theme.text.label, { color: theme.color.accentText }]}>Noter</Text>
              </Tap>
            )}
          </View>

          {open && (
            <View style={{ marginTop: theme.space.sm, gap: theme.space.sm }}>
              {meal && (
                <View style={{ gap: 3 }}>
                  {favorite.items
                    .filter((line) => !line.hidden)
                    .map((line, index) => (
                      <View key={`${line.name}-${index}`} style={{ flexDirection: 'row', gap: theme.space.sm }}>
                        <Text numberOfLines={1} style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>
                          {line.name}
                        </Text>
                        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{`${formatKcal(line.kcal)}\u00a0cal`}</Text>
                      </View>
                    ))}
                </View>
              )}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.space.md, rowGap: theme.space.xs }}>
                {MACROS.map((macro) => (
                  <View key={macro.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View style={{ width: 6, height: 12, borderRadius: 3, backgroundColor: theme.color[macro.key] }} />
                    <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                      {`${macro.label} `}
                      <Text style={{ color: theme.color.ink, fontWeight: '600' }}>
                        {`${Math.round(favorite.items.reduce((total, line) => total + line[`${macro.key}G`], 0))}\u00a0g`}
                      </Text>
                    </Text>
                  </View>
                ))}
              </View>
              <Button label="Noter aujourd'hui" size="compact" onPress={() => onLog(favorite)} accessibilityLabel={`Noter ${favorite.title} aujourd'hui`} style={{ marginTop: theme.space.xs }} />
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Button
                  label="Retoucher"
                  variant="secondary"
                  size="compact"
                  onPress={() => onEdit(favorite)}
                  accessibilityLabel={`Retoucher ${favorite.title}`}
                  style={{ flex: 1 }}
                />
                <Button
                  label="Retirer"
                  variant="danger"
                  size="compact"
                  onPress={() => onRemove(favorite)}
                  accessibilityLabel={`Retirer ${favorite.title} des favoris`}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          )}
        </View>
      </View>
    </ReanimatedSwipeable>
  );
});

/**
 * Where a favourite can be found again. Pinning happens on a meal, but the
 * meal can be deleted afterwards, and the favourite would have nowhere left
 * to be reached from.
 */
export default function FavoritesScreen() {
  const theme = useTheme();
  const favorites = useFavoritesStore((state) => state.favorites);
  const [editing, setEditing] = useState<Favorite | null>(null);

  useEffect(() => {
    void useFavoritesStore.getState().load();
  }, []);

  const meals = useMemo(() => favorites.filter((favorite) => favorite.kind === 'meal'), [favorites]);
  const foods = useMemo(() => favorites.filter((favorite) => favorite.kind === 'food'), [favorites]);

  const confirmRemove = useCallback((favorite: Favorite) => {
    Alert.alert(`Retirer ${favorite.title}\u202f?`, 'Tes repas déjà notés ne bougent pas.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: () => void useFavoritesStore.getState().unpin(favorite.id) },
    ]);
  }, []);

  // As from the camera: the toast shows once this modal is gone.
  const logToday = useCallback(async (favorite: Favorite) => {
    if (useHabitsStore.getState().logging !== null) return;
    if (!useHabitsStore.getState().habits.some((habit) => habit.id === favorite.id)) await useHabitsStore.getState().load();
    const result = await useHabitsStore.getState().log(favorite.id);
    if (result.status === 'error') {
      Alert.alert("Pas noté", `${favorite.title} n'a pas pu être noté. Réessaie dans un instant.`);
      return;
    }
    router.back();
    announceLogged(result);
  }, []);

  const group = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader done onClose={() => router.back()} />

      <GestureHandlerRootView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.xs, paddingBottom: 24, gap: theme.space.xl }}>
          <Text accessibilityRole="header" style={[theme.text.title, { paddingHorizontal: theme.space.xs, color: theme.color.ink }]}>
            Favoris
          </Text>

          {favorites.length === 0 ? (
            <View style={{ alignItems: 'center', paddingTop: theme.space.xxl, paddingHorizontal: theme.space.xl, gap: theme.space.sm }}>
              <GloupMark size={64} enter />
              <Text style={[theme.text.heading, { textAlign: 'center', color: theme.color.ink }]}>Pas encore de favori</Text>
              <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary }]}>
                Touche l&apos;étoile d&apos;un repas ou d&apos;un aliment pour le garder ici.
              </Text>
            </View>
          ) : (
            <>
              {meals.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>Repas</Eyebrow>
                  <View style={group}>
                    {meals.map((favorite, index) => (
                      <FavoriteRow
                        key={favorite.id}
                        favorite={favorite}
                        first={index === 0}
                        detail={`${favorite.items.length} ${favorite.items.length === 1 ? 'aliment' : 'aliments'}`}
                        onEdit={setEditing}
                        onRemove={confirmRemove}
                        onLog={logToday}
                      />
                    ))}
                  </View>
                </View>
              )}
              {foods.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>Aliments</Eyebrow>
                  <View style={group}>
                    {foods.map((favorite, index) => (
                      <FavoriteRow
                        key={favorite.id}
                        favorite={favorite}
                        first={index === 0}
                        detail={favorite.items[0] === undefined ? '' : formatQuantity(favorite.items[0].quantity, favorite.items[0].unit)}
                        onEdit={setEditing}
                        onRemove={confirmRemove}
                        onLog={logToday}
                      />
                    ))}
                  </View>
                </View>
              )}
              <Text style={[theme.text.caption, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
                Balaie une ligne vers la gauche pour la retoucher ou la retirer.
              </Text>
            </>
          )}
        </ScrollView>
      </GestureHandlerRootView>

      {editing !== null && (
        <FavoriteEditor
          favorite={editing}
          onClose={() => setEditing(null)}
          onSave={(patch) => {
            setEditing(null);
            void useFavoritesStore.getState().retouch(editing.id, patch);
          }}
        />
      )}
    </View>
  );
}
